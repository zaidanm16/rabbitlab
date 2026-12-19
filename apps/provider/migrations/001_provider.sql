CREATE TABLE provider_results (
  reference uuid PRIMARY KEY,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 10000000000),
  status text NOT NULL CHECK (status IN ('captured','declined')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
