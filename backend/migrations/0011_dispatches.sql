-- Each Add Stock batch is a dispatch. A purchase bill points at those
-- dispatches and does not move stock.
-- Apply on the direct Postgres connection (port 5432), after 0010.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS dispatches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
    supplier_name text NOT NULL DEFAULT '',
    challan_no text NOT NULL DEFAULT '',
    vehicle_no text NOT NULL DEFAULT '',
    date timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dispatches_shop_date_idx
    ON dispatches (shop_id, date);

CREATE TABLE IF NOT EXISTS dispatch_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
    dispatch_id uuid NOT NULL REFERENCES dispatches (id) ON DELETE CASCADE,
    product_id uuid REFERENCES products (id) ON DELETE SET NULL,
    line_no integer NOT NULL DEFAULT 0,
    name text NOT NULL DEFAULT '',
    size text NOT NULL DEFAULT '',
    unit text NOT NULL DEFAULT 'box',
    qty numeric(12, 4) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchase_dispatches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
    invoice_id uuid NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
    dispatch_id uuid NOT NULL REFERENCES dispatches (id) ON DELETE CASCADE,
    UNIQUE (invoice_id, dispatch_id)
);
