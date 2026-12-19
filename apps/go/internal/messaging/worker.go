package messaging

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net"
	"net/url"
	"os"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/santhosh-tekuri/jsonschema/v5"
)

type Worker struct {
	DB     *pgxpool.Pool
	Schema *jsonschema.Schema
	Name   string
	Types  []string
}
type Handler func(context.Context, pgx.Tx, Event) error

func wait(ctx context.Context, period time.Duration) bool {
	timer := time.NewTimer(period)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}

func connect(publisher bool) (*amqp.Connection, error) {
	raw := os.Getenv("AMQP_URL")
	if uri := os.Getenv("AMQP_PUBLISH_URL"); publisher && uri != "" {
		raw = uri
	}
	uri, err := url.Parse(raw)
	if err != nil || (uri.Scheme != "amqps" && !(uri.Scheme == "amqp" && os.Getenv("LAB_LOCAL") == "1")) {
		return nil, errors.New("AMQPS required")
	}
	config := amqp.Config{Heartbeat: 15 * time.Second, Dial: func(network, address string) (net.Conn, error) {
		socket, err := net.DialTimeout(network, address, 5*time.Second)
		if err == nil {
			_ = socket.SetDeadline(time.Now().Add(5 * time.Second))
		}
		return socket, err
	}}
	if path := os.Getenv("AMQP_CA_FILE"); path != "" {
		pem, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		roots := x509.NewCertPool()
		if !roots.AppendCertsFromPEM(pem) {
			return nil, errors.New("invalid AMQP CA")
		}
		config.TLSClientConfig = &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}
	}
	return amqp.DialConfig(raw, config)
}

func (w Worker) Consume(ctx context.Context, handler Handler) {
	for ctx.Err() == nil {
		err := w.consume(ctx, handler)
		if ctx.Err() != nil {
			break
		}
		slog.Warn("consumer reconnecting", "service", w.Name, "error_class", fmt.Sprintf("%T", err))
		wait(ctx, 2*time.Second+time.Duration(rand.IntN(500))*time.Millisecond)
	}
}

func (w Worker) consume(ctx context.Context, handler Handler) error {
	conn, err := connect(false)
	if err != nil {
		return err
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	if err = ch.Qos(1, 0, false); err != nil {
		return err
	}
	messages, err := ch.Consume("commerce."+w.Name+".v1", "", false, false, false, false, nil)
	if err != nil {
		return err
	}
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case message, ok := <-messages:
			if !ok {
				return errors.New("delivery closed")
			}
			if err := w.handle(ctx, message, handler); err != nil {
				return err
			}
		}
	}
}

func (w Worker) handle(parent context.Context, message amqp.Delivery, handler Handler) error {
	event, err := Decode(w.Schema, message.Body)
	if err != nil || (!slices.Contains(w.Types, "#") && !slices.Contains(w.Types, event.Type)) ||
		message.MessageId != event.ID || message.CorrelationId != event.Subject ||
		(message.Exchange == "commerce.events" && message.RoutingKey != event.Type) {
		return message.Nack(false, false)
	}
	attempt := 0
	if value, exists := message.Headers["attempt"]; exists {
		switch value := value.(type) {
		case int8:
			attempt = int(value)
		case int16:
			attempt = int(value)
		case int32:
			attempt = int(value)
		case int64:
			attempt = int(value)
		default:
			return message.Nack(false, false)
		}
		if attempt < 0 || attempt > 3 {
			return message.Nack(false, false)
		}
	}
	cycle := uuid.Nil
	if raw, exists := message.Headers["cycle"]; exists {
		value, ok := raw.(string)
		if !ok {
			return message.Nack(false, false)
		}
		cycle, err = uuid.Parse(value)
		if err != nil {
			return message.Nack(false, false)
		}
	}
	ctx, cancel := context.WithTimeout(parent, 8*time.Second)
	defer cancel()
	processedEvent, endSpan := traceDelivery(w.Name, event)
	err = pgx.BeginFunc(ctx, w.DB, func(tx pgx.Tx) error {
		result, err := tx.Exec(ctx, "INSERT INTO inbox(consumer,source,event_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", w.Name, event.Source, event.ID)
		if err != nil || result.RowsAffected() == 0 {
			return err
		}
		return handler(ctx, tx, processedEvent)
	})
	endSpan(err != nil)
	if err != nil {
		retry, cancel := context.WithTimeout(parent, 5*time.Second)
		defer cancel()
		err = pgx.BeginFunc(retry, w.DB, func(tx pgx.Tx) error {
			inserted, err := tx.Exec(retry, "INSERT INTO retry_handoff(consumer,source,event_id,attempt,cycle) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", w.Name, event.Source, event.ID, attempt, cycle)
			if err != nil || inserted.RowsAffected() == 0 {
				return err
			}
			route := []string{"retry.5", "retry.30", "retry.120", "dead"}[attempt]
			headers := map[string]any{"attempt": min(attempt+1, 3), "cycle": cycle.String()}
			_, err = tx.Exec(retry, "INSERT INTO outbox(id,exchange,routing,body,headers) VALUES($1,$2,$3,$4::jsonb,$5)",
				uuid.NewString(), "commerce."+w.Name+".control", route, string(message.Body), headers)
			return err
		})
		if err != nil {
			return err
		}
	} else {
		slog.Info("event committed", "order_id", event.Subject, "event_id", event.ID, "type", event.Type, "traceparent", event.Traceparent)
		if os.Getenv("LAB_EXIT_AFTER_COMMIT") == w.Name {
			os.Exit(73)
		}
	}
	return message.Ack(false)
}

type publishRow struct {
	ID, Exchange, Routing string
	Body                  []byte
	Headers               []byte
}

func (w Worker) Relay(ctx context.Context) {
	for ctx.Err() == nil {
		err := w.relay(ctx)
		if ctx.Err() != nil {
			break
		}
		slog.Warn("relay reconnecting", "service", w.Name, "error_class", fmt.Sprintf("%T", err))
		wait(ctx, 2*time.Second+time.Duration(rand.IntN(500))*time.Millisecond)
	}
}
func (w Worker) relay(ctx context.Context) error {
	conn, err := connect(true)
	if err != nil {
		return err
	}
	defer conn.Close()
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	defer ch.Close()
	if err = ch.Confirm(false); err != nil {
		return err
	}
	returned := ch.NotifyReturn(make(chan amqp.Return, 1))
	confirms := ch.NotifyPublish(make(chan amqp.Confirmation, 1))
	closed := ch.NotifyClose(make(chan *amqp.Error, 1))
	for ctx.Err() == nil {
		var item publishRow
		lease := uuid.NewString()
		err = w.DB.QueryRow(ctx, `WITH next AS (SELECT id FROM outbox WHERE sent_at IS NULL AND available_at<=now()
      AND (lease_until IS NULL OR lease_until<now()) ORDER BY available_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    UPDATE outbox SET lease_until=now()+interval '20 seconds',lease_token=$1,attempts=attempts+1 FROM next
    WHERE outbox.id=next.id RETURNING outbox.id,exchange,routing,body,headers`, lease).
			Scan(&item.ID, &item.Exchange, &item.Routing, &item.Body, &item.Headers)
		if errors.Is(err, pgx.ErrNoRows) {
			select {
			case <-closed:
				return errors.New("publish channel closed")
			default:
			}
			wait(ctx, 250*time.Millisecond)
			continue
		}
		if err != nil {
			return err
		}
		err = send(ctx, ch, item, returned, confirms, closed)
		if err != nil {
			_, _ = w.DB.Exec(ctx, `UPDATE outbox SET lease_until=NULL,lease_token=NULL,
     available_at=now()+(LEAST(60,power(2,LEAST(attempts,6)))+random())*interval '1 second' WHERE id=$1 AND lease_token=$2`, item.ID, lease)
			return err
		}
		if os.Getenv("LAB_EXIT_AFTER_PUBLISH") == w.Name {
			os.Exit(74)
		}
		_, err = w.DB.Exec(ctx, "UPDATE outbox SET sent_at=clock_timestamp() WHERE id=$1 AND lease_token=$2", item.ID, lease)
		if err != nil {
			return err
		}
	}
	return ctx.Err()
}

func send(ctx context.Context, ch *amqp.Channel, row publishRow, returns <-chan amqp.Return, confirms <-chan amqp.Confirmation, closed <-chan *amqp.Error) error {
	var event Event
	if err := json.Unmarshal(row.Body, &event); err != nil {
		return err
	}
	var header struct {
		Attempt int32  `json:"attempt"`
		Cycle   string `json:"cycle"`
	}
	if err := json.Unmarshal(row.Headers, &header); err != nil {
		return err
	}
	props := amqp.Table{"outboxId": row.ID, "attempt": header.Attempt}
	if header.Cycle != "" {
		props["cycle"] = header.Cycle
	}
	for key, value := range map[string]string{"traceparent": event.Traceparent, "tracestate": event.Tracestate, "causationid": event.Causation} {
		if value != "" {
			props[key] = value
		}
	}
	attempt, done := context.WithTimeout(ctx, 5*time.Second)
	defer done()
	if err := ch.PublishWithContext(attempt, row.Exchange, row.Routing, true, false, amqp.Publishing{
		Body: row.Body, Headers: props, ContentType: "application/cloudevents+json", DeliveryMode: amqp.Persistent,
		MessageId: event.ID, CorrelationId: event.Subject, Type: event.Type,
	}); err != nil {
		return err
	}
	select {
	case <-attempt.Done():
		return attempt.Err()
	case <-closed:
		return errors.New("publish channel closed")
	case <-returns:
		return errors.New("unroutable")
	case confirm, ok := <-confirms:
		if !ok || !confirm.Ack {
			return errors.New("publish nack")
		}
		select {
		case <-returns:
			return errors.New("unroutable")
		default:
			return nil
		}
	}
}
