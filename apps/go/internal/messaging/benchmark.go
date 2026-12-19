package messaging

import (
	"encoding/json"
	"os"
	"sort"
	"time"
)

func Benchmark(total int) error {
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
	schema, err := LoadSchema(os.Getenv("EVENT_SCHEMA"))
	if err != nil {
		return err
	}
	messages, err := ch.Consume(os.Getenv("LAB_BENCH_QUEUE"), "benchmark", false, false, false, false, nil)
	if err != nil {
		return err
	}
	const warmup = 100
	var started time.Time
	samples := make([]float64, 0, total-warmup)
	seen := make(map[string]bool, total)
	duplicates := 0
	for n := 0; n < total; n++ {
		msg := <-messages
		now := time.Now()
		if n == warmup {
			started = now
		}
		event, err := Decode(schema, msg.Body)
		if err != nil {
			return err
		}
		if seen[event.ID] {
			duplicates++
		}
		seen[event.ID] = true
		if err := msg.Ack(false); err != nil {
			return err
		}
		if n >= warmup {
			samples = append(samples, float64(time.Since(now).Nanoseconds())/1000)
		}
	}
	elapsed := time.Since(started).Seconds()
	if err := ch.Cancel("benchmark", false); err != nil {
		return err
	}
	sort.Float64s(samples)
	at := func(p float64) float64 { return samples[int(float64(len(samples))*p)] }
	return json.NewEncoder(os.Stdout).Encode(map[string]any{
		"language": "go", "duplicates": duplicates, "count": len(samples), "seconds": elapsed, "p50": at(.50), "p95": at(.95), "p99": at(.99),
	})
}
