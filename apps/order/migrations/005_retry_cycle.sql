ALTER TABLE retry_handoff ADD COLUMN cycle uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE retry_handoff DROP CONSTRAINT retry_handoff_pkey;
ALTER TABLE retry_handoff ADD PRIMARY KEY (consumer,source,event_id,cycle,attempt);
