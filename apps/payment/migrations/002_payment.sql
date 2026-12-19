CREATE TABLE intents (
  order_id uuid PRIMARY KEY,
  reference uuid NOT NULL UNIQUE,
  input jsonb NOT NULL,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 10000000000),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','REVIEW','CAPTURED','DECLINED','ESCALATED')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz,
  lease_token uuid,
  attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX intents_due ON intents (due_at) WHERE status IN ('PENDING','REVIEW','ESCALATED');
