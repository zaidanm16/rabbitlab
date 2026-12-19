CREATE TABLE stock (
  sku text PRIMARY KEY,
  on_hand integer NOT NULL CHECK (on_hand >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND on_hand)
);
CREATE TABLE reservations (
  order_id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('RESERVED','REJECTED','COMMITTED','RELEASED')),
  items jsonb NOT NULL
);
CREATE TABLE stock_ledger (
  order_id uuid NOT NULL REFERENCES reservations,
  sku text NOT NULL REFERENCES stock,
  operation text NOT NULL,
  delta_on_hand integer NOT NULL,
  delta_reserved integer NOT NULL,
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (order_id, sku, operation)
);
CREATE TABLE payment_facts (
  order_id uuid PRIMARY KEY,
  outcome text NOT NULL CHECK (outcome IN ('captured','declined')),
  event jsonb NOT NULL
);
CREATE TABLE inventory_conflicts (
  order_id uuid NOT NULL,
  event_id uuid PRIMARY KEY,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
