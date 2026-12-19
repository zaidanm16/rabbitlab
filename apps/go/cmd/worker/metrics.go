package main

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func metrics(db *pgxpool.Pool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, done := context.WithTimeout(r.Context(), 3*time.Second)
		defer done()
		var oldest float64
		var pending int64
		err := db.QueryRow(ctx, `SELECT count(*),COALESCE(extract(epoch FROM now()-min(created_at)),0)::float8
      FROM outbox WHERE sent_at IS NULL`).Scan(&pending, &oldest)
		if err != nil {
			http.Error(w, "metrics unavailable", 503)
			return
		}
		stats := db.Stat()
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		fmt.Fprintf(w, "rabbitlab_outbox_pending %d\nrabbitlab_outbox_oldest_seconds %f\nrabbitlab_db_pool_connections %d\n",
			pending, oldest, stats.TotalConns())
	}
}
