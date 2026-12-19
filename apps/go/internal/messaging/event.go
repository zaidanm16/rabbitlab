package messaging

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"

	"context"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/santhosh-tekuri/jsonschema/v5"
)

type Item struct {
	SKU      string `json:"sku"`
	Quantity int    `json:"quantity"`
}

type Data struct {
	Items     []Item `json:"items,omitempty"`
	Total     int64  `json:"total,omitempty"`
	Mode      string `json:"mode,omitempty"`
	Reference string `json:"reference,omitempty"`
}

type Event struct {
	SpecVersion string    `json:"specversion"`
	ID          string    `json:"id"`
	Source      string    `json:"source"`
	Type        string    `json:"type"`
	Subject     string    `json:"subject"`
	Time        time.Time `json:"time"`
	ContentType string    `json:"datacontenttype"`
	Data        Data      `json:"data"`
	Causation   string    `json:"causationid,omitempty"`
	Traceparent string    `json:"traceparent,omitempty"`
	Tracestate  string    `json:"tracestate,omitempty"`
}

func LoadSchema(path string) (*jsonschema.Schema, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	compiler := jsonschema.NewCompiler()
	compiler.AssertFormat = true
	if err := compiler.AddResource("event.json", file); err != nil {
		return nil, err
	}
	return compiler.Compile("event.json")
}

func Decode(schema *jsonschema.Schema, body []byte) (Event, error) {
	var event Event
	if len(body) > 65536 {
		return event, fmt.Errorf("payload_too_large")
	}
	reader := json.NewDecoder(bytes.NewReader(body))
	reader.UseNumber()
	var value any
	if err := reader.Decode(&value); err != nil {
		return event, err
	}
	if reader.Decode(new(any)) != io.EOF {
		return event, fmt.Errorf("invalid json suffix")
	}
	if err := schema.Validate(value); err != nil {
		return event, err
	}
	return event, json.Unmarshal(body, &event)
}

func NewInventoryEvent(kind string, cause Event, data Data) Event {
	return Event{"1.0", uuid.NewString(), "/rabbitlab/inventory", kind, cause.Subject, time.Now().UTC(),
		"application/json", data, cause.ID, cause.Traceparent, cause.Tracestate}
}

func Enqueue(ctx context.Context, tx pgx.Tx, event Event) error {
	_, err := tx.Exec(ctx, `INSERT INTO outbox(id,exchange,routing,body) VALUES($1,'commerce.events',$2,$3)`, event.ID, event.Type, event)
	return err
}
