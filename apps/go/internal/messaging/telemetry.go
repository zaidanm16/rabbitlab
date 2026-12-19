package messaging

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strconv"
	"sync"
	"time"
)

var tracePattern = regexp.MustCompile("^00-[a-f0-9]{32}-[a-f0-9]{16}-[a-f0-9]{2}$")
var traceQueue = make(chan map[string]any, 128)
var startExporter sync.Once

func traceDelivery(service string, item Event) (Event, func(bool)) {
	endpoint := os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT")
	if endpoint == "" {
		return item, func(bool) {}
	}
	startExporter.Do(func() { go exportSpans(endpoint, service) })
	traceID, spanID, parent := randomID(16), randomID(8), ""
	if tracePattern.MatchString(item.Traceparent) {
		traceID = item.Traceparent[3:35]
		parent = item.Traceparent[36:52]
	}
	item.Traceparent = fmt.Sprintf("00-%s-%s-01", traceID, spanID)
	started := time.Now()
	return item, func(failed bool) {
		attributes := []map[string]any{
			{"key": "order_id", "value": map[string]string{"stringValue": item.Subject}},
			{"key": "event_id", "value": map[string]string{"stringValue": item.ID}},
		}
		status := 1
		if failed {
			status = 2
		}
		span := map[string]any{"traceId": traceID, "spanId": spanID, "name": item.Type, "kind": 5,
			"startTimeUnixNano": strconv.FormatInt(started.UnixNano(), 10), "endTimeUnixNano": strconv.FormatInt(time.Now().UnixNano(), 10),
			"attributes": attributes, "status": map[string]int{"code": status}}
		if parent != "" {
			span["parentSpanId"] = parent
		}
		select {
		case traceQueue <- span:
		default:
		}
	}
}

func randomID(size int) string {
	data := make([]byte, size)
	if _, err := rand.Read(data); err != nil {
		panic("system random unavailable")
	}
	return hex.EncodeToString(data)
}

func exportSpans(endpoint, service string) {
	client := &http.Client{Timeout: 2 * time.Second}
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for range ticker.C {
		spans := make([]map[string]any, 0, 32)
	drain:
		for len(spans) < 32 {
			select {
			case span := <-traceQueue:
				spans = append(spans, span)
			default:
				break drain
			}
		}
		if len(spans) == 0 {
			continue
		}
		payload := map[string]any{"resourceSpans": []any{map[string]any{
			"resource":   map[string]any{"attributes": []any{map[string]any{"key": "service.name", "value": map[string]string{"stringValue": service}}}},
			"scopeSpans": []any{map[string]any{"scope": map[string]string{"name": "rabbitlab.go"}, "spans": spans}},
		}}}
		data, err := json.Marshal(payload)
		if err != nil {
			continue
		}
		req, err := http.NewRequestWithContext(context.Background(), http.MethodPost, endpoint+"/v1/traces", bytes.NewReader(data))
		if err != nil {
			continue
		}
		req.Header.Set("Content-Type", "application/json")
		res, err := client.Do(req)
		if err == nil {
			res.Body.Close()
		}
	}
}
