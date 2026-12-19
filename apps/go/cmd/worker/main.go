package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"sync"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"rabbitlab/workers/internal/commerce"
	"rabbitlab/workers/internal/messaging"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("worker stopped", "reason", err.Error())
		os.Exit(1)
	}
}
func pool(ctx context.Context, url string) (*pgxpool.Pool, error) {
	config, err := pgxpool.ParseConfig(url)
	if err != nil || url == "" {
		return nil, errors.New("invalid PostgreSQL configuration")
	}
	config.MaxConns = 5
	config.ConnConfig.ConnectTimeout = 3 * time.Second
	config.ConnConfig.RuntimeParams["statement_timeout"] = "5000"
	config.ConnConfig.RuntimeParams["lock_timeout"] = "2000"
	config.ConnConfig.RuntimeParams["idle_in_transaction_session_timeout"] = "8000"
	return pgxpool.NewWithConfig(ctx, config)
}
func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	name := os.Getenv("ROLE")
	db, err := pool(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer db.Close()
	schema, err := messaging.LoadSchema(os.Getenv("EVENT_SCHEMA"))
	if err != nil {
		return errors.New("cannot load event schema")
	}
	domain := messaging.Worker{DB: db, Schema: schema}
	var group sync.WaitGroup
	var handle messaging.Handler
	var readDB *pgxpool.Pool
	r := chi.NewRouter()
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) { write(w, map[string]bool{"ok": true}) })
	var table string
	switch name {
	case "inventory":
		table = "stock"
		domain.Name = "inventory"
		domain.Types = []string{"order.created.v1", "payment.captured.v1", "payment.declined.v1"}
		handle = commerce.Inventory
		r.Get("/internal/stock", stock(db))
	case "audit":
		table = "outbox" // audit_runtime hanya punya INSERT pada audit_events
		domain.Name = "audit"
		domain.Types = []string{"#"}
		handle = commerce.Audit
		if uri := os.Getenv("AUDIT_READ_DATABASE_URL"); uri != "" {
			readDB, err = pool(ctx, uri)
			if err != nil {
				return err
			}
			defer readDB.Close()
			r.Get("/internal/audit", audit(readDB, os.Getenv("OPERATOR_TOKEN")))
		}
	default:
		return errors.New("invalid worker role")
	}
	r.Get("/readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if _, err := db.Exec(ctx, "SELECT 1 FROM "+table+" LIMIT 0"); err != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		write(w, map[string]bool{"ok": true})
	})
	if value := os.Getenv("METRICS_PORT"); value != "" {
		routes := chi.NewRouter()
		routes.Get("/metrics", metrics(db))
		collector := &http.Server{Addr: ":" + value, Handler: routes, ReadHeaderTimeout: 2 * time.Second, WriteTimeout: 5 * time.Second}
		go func() {
			if err := collector.ListenAndServe(); err != nil && err != http.ErrServerClosed {
				slog.Warn("metrics endpoint failed")
			}
		}()
		defer collector.Close()
	}
	server := &http.Server{Addr: os.Getenv("HTTP_HOST") + ":" + port(), Handler: r, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 7 * time.Second, IdleTimeout: 30 * time.Second}
	group.Go(func() { domain.Consume(ctx, handle) })
	group.Go(func() { domain.Relay(ctx) })
	result := make(chan error, 1)
	go func() { result <- server.ListenAndServe() }()
	select {
	case <-ctx.Done():
	case err = <-result:
		stop()
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = server.Shutdown(shutdown)
	group.Wait()
	return err
}
func write(w http.ResponseWriter, data any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(data); err != nil {
		slog.Warn("response interrupted")
	}
}
func stock(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		rows, err := db.Query(ctx, "SELECT sku,on_hand-reserved FROM stock")
		if err != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		defer rows.Close()
		counts := make(map[string]int)
		for rows.Next() {
			var sku string
			var count int
			if err := rows.Scan(&sku, &count); err != nil {
				http.Error(w, "database unavailable", 503)
				return
			}
			counts[sku] = count
		}
		if rows.Err() != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		write(w, counts)
	}
}
func audit(db *pgxpool.Pool, token string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if len(token) < 32 || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "forbidden", 403)
			return
		}
		id, err := uuid.Parse(r.URL.Query().Get("order"))
		after := int64(0)
		if raw := r.URL.Query().Get("after"); raw != "" {
			var parseErr error
			after, parseErr = strconv.ParseInt(raw, 10, 64)
			if parseErr != nil || after < 0 {
				http.Error(w, "invalid cursor", 400)
				return
			}
		}
		if err != nil {
			http.Error(w, "order required", 400)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		defer cancel()
		rows, err := db.Query(ctx, `SELECT sequence,row_to_json(e) FROM audit_events e WHERE order_id=$1 AND sequence>$2 ORDER BY sequence LIMIT 101`, id, after)
		if err != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		defer rows.Close()
		result := make([]json.RawMessage, 0, 100)
		var last int64
		more := false
		for rows.Next() {
			var item json.RawMessage
			var seq int64
			if rows.Scan(&seq, &item) != nil {
				http.Error(w, "database unavailable", 503)
				return
			}
			if len(result) == 100 {
				more = true
				break
			}
			last = seq
			result = append(result, item)
		}
		if rows.Err() != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		response := map[string]any{"items": result}
		if more {
			response["next"] = last
		}
		write(w, response)
	}
}

func port() string {
	if value := os.Getenv("PORT"); value != "" {
		return value
	}
	return "8080"
}
