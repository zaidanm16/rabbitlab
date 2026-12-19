ALTER TABLE order_facts ADD COLUMN delivery_attempt integer NOT NULL DEFAULT 1 CHECK (delivery_attempt BETWEEN 1 AND 4);
