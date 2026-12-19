CREATE TABLE orders (
  id uuid PRIMARY KEY,
  owner uuid NOT NULL,
  idempotency_key text NOT NULL,
  payload_hash text NOT NULL,
  status text NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','RESERVED','PAYMENT_REVIEW','COMPENSATING','COMPLETED','CANCELLED')),
  total bigint NOT NULL CHECK (total BETWEEN 1 AND 10000000000),
  reason text,
  notification text NOT NULL DEFAULT 'PENDING',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(owner,idempotency_key)
);
CREATE INDEX orders_owner_recent ON orders (owner, created_at DESC, id DESC);
CREATE TABLE order_lines (
  order_id uuid NOT NULL REFERENCES orders,
  sku text NOT NULL,
  name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  unit_price bigint NOT NULL CHECK (unit_price BETWEEN 1 AND 10000000000),
  PRIMARY KEY (order_id, sku)
);
CREATE TABLE order_facts (
  order_id uuid NOT NULL REFERENCES orders,
  event_type text NOT NULL,
  event_id uuid NOT NULL,
  source text NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (order_id, event_type)
);
CREATE TABLE order_conflicts (
  order_id uuid NOT NULL REFERENCES orders,
  event_id uuid PRIMARY KEY,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
