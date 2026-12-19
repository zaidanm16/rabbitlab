CREATE TABLE delivery_jobs (
  order_id uuid NOT NULL,
  channel text NOT NULL DEFAULT 'inbox',
  kind text NOT NULL,
  event jsonb NOT NULL,
  status text NOT NULL DEFAULT 'PENDING',
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(order_id,channel,kind)
);
CREATE INDEX delivery_jobs_pending ON delivery_jobs (due_at) WHERE status <> 'DELIVERED';
CREATE TABLE test_inbox (
  order_id uuid NOT NULL,
  channel text NOT NULL,
  kind text NOT NULL,
  message text NOT NULL,
  delivered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(order_id,channel,kind)
);
