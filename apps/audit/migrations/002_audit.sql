CREATE TABLE audit_events (
  sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  event_id uuid NOT NULL,
  order_id uuid NOT NULL,
  event_type text NOT NULL,
  causation_id uuid,
  traceparent text,
  occurred_at timestamptz NOT NULL,
  consumed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (source,event_id)
);
CREATE INDEX audit_events_order ON audit_events (order_id,sequence);
