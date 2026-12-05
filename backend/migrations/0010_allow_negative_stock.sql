-- Shop setting: sales may take stock below zero.
-- Apply on the direct Postgres connection (port 5432), after 0009.

ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS allow_negative_stock boolean NOT NULL DEFAULT false;
