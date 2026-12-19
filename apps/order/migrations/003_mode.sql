ALTER TABLE orders ADD COLUMN mode text NOT NULL DEFAULT 'success'
  CHECK (mode IN ('success','decline','slow','unavailable','drop','notification-delay'));
