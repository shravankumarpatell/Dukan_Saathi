-- Supplier bill image or PDF, stored beside the purchase so invoice
-- lists do not carry the file. Apply after 0011.

CREATE TABLE IF NOT EXISTS purchase_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id uuid NOT NULL REFERENCES shops (id) ON DELETE CASCADE,
    invoice_id uuid NOT NULL UNIQUE REFERENCES invoices (id) ON DELETE CASCADE,
    filename text NOT NULL DEFAULT 'bill',
    mime_type text NOT NULL DEFAULT 'application/pdf',
    byte_size integer NOT NULL DEFAULT 0,
    content bytea NOT NULL
);
