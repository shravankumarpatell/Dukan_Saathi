-- Purchase bills can name a line without a catalog product.
-- Cash and online paid on a purchase leave the drawer (v_daily net cash / online).
-- v_return_events is created here because some databases never applied 0002.
-- Re-run this whole file. A failed run does not keep the earlier statements.

ALTER TABLE invoice_items
    ALTER COLUMN product_id DROP NOT NULL;

CREATE OR REPLACE VIEW v_return_events AS
SELECT
    r.shop_id,
    r.id AS return_id,
    r.invoice_no,
    r.customer_id,
    r.customer_name,
    (r.date AT TIME ZONE 'Asia/Kolkata')::date AS event_date,
    'create'::text AS event_kind,
    CASE
        WHEN r.settlement_converted_at IS NOT NULL
             AND (r.settlement_converted_at AT TIME ZONE 'Asia/Kolkata')::date
                 IS DISTINCT FROM (r.date AT TIME ZONE 'Asia/Kolkata')::date
             AND COALESCE(r.settlement, '') <> 'store_credit'
            THEN 'store_credit'
        WHEN r.settlement IN ('cash', 'adjust_udhari', 'store_credit') THEN r.settlement
        WHEN COALESCE(r.settlement_store_credit, 0) > 0.01 THEN 'store_credit'
        WHEN COALESCE(r.settlement_udhari, 0) > 0.01 THEN 'adjust_udhari'
        ELSE 'cash'
    END AS mode,
    ROUND(COALESCE(r.refund_total, r.grand_total, 0)::numeric, 2) AS refund_amount,
    ROUND(
        CASE
            WHEN r.settlement = 'cash' OR (
                r.settlement IS NULL
                AND COALESCE(r.settlement_store_credit, 0) <= 0.01
                AND COALESCE(r.settlement_udhari, 0) <= 0.01
            ) THEN COALESCE(NULLIF(r.settlement_cash, 0), r.refund_total, r.grand_total, 0)
            ELSE COALESCE(r.settlement_cash, 0)
        END::numeric,
        2
    ) AS cash_out
FROM invoices r
WHERE r.type = 'return'

UNION ALL

SELECT
    r.shop_id,
    r.id,
    r.invoice_no,
    r.customer_id,
    r.customer_name,
    (r.settlement_converted_at AT TIME ZONE 'Asia/Kolkata')::date,
    'conversion'::text,
    CASE
        WHEN r.settlement IN ('cash', 'adjust_udhari', 'store_credit') THEN r.settlement
        WHEN COALESCE(r.settlement_store_credit, 0) > 0.01 THEN 'store_credit'
        WHEN COALESCE(r.settlement_udhari, 0) > 0.01 THEN 'adjust_udhari'
        ELSE 'cash'
    END,
    ROUND(COALESCE(r.refund_total, r.grand_total, 0)::numeric, 2),
    ROUND(
        CASE
            WHEN r.settlement = 'cash' THEN COALESCE(NULLIF(r.settlement_cash, 0), r.refund_total, r.grand_total, 0)
            ELSE COALESCE(r.settlement_cash, 0)
        END::numeric,
        2
    )
FROM invoices r
WHERE r.type = 'return'
  AND r.settlement_converted_at IS NOT NULL
  AND (r.settlement_converted_at AT TIME ZONE 'Asia/Kolkata')::date
      IS DISTINCT FROM (r.date AT TIME ZONE 'Asia/Kolkata')::date;

CREATE OR REPLACE VIEW v_daily AS
WITH calendar AS (
    SELECT shop_id, bill_date AS d FROM invoices
    UNION
    SELECT shop_id, (date AT TIME ZONE 'Asia/Kolkata')::date FROM expenses
    UNION
    SELECT shop_id, event_date FROM v_return_events
    UNION
    SELECT shop_id, (date AT TIME ZONE 'Asia/Kolkata')::date FROM payments
),
sales AS (
    SELECT
        shop_id,
        bill_date AS d,
        ROUND(SUM(grand_total)::numeric, 2) AS sales_gross,
        COUNT(*)::integer AS bills,
        ROUND(SUM(amount_pending)::numeric, 2) AS udhari_added
    FROM invoices
    WHERE type = 'sale'
    GROUP BY shop_id, bill_date
),
rets AS (
    SELECT
        shop_id,
        event_date AS d,
        ROUND(SUM(CASE WHEN mode = 'cash' THEN refund_amount ELSE 0 END)::numeric, 2) AS returns_cash,
        ROUND(SUM(CASE WHEN mode = 'cash' THEN cash_out ELSE 0 END)::numeric, 2) AS cash_refunds
    FROM v_return_events
    GROUP BY shop_id, event_date
),
pay AS (
    SELECT
        p.shop_id,
        (COALESCE(p.date, i.date) AT TIME ZONE 'Asia/Kolkata')::date AS d,
        ROUND(SUM(CASE WHEN p.mode = 'cash' THEN p.amount ELSE 0 END)::numeric, 2) AS cash_in,
        ROUND(SUM(CASE WHEN p.mode = 'online' THEN p.amount ELSE 0 END)::numeric, 2) AS online_in,
        ROUND(
            SUM(
                CASE
                    WHEN p.mode IN ('cash', 'online')
                         AND i.type = 'sale'
                         AND i.bill_date IS DISTINCT FROM (COALESCE(p.date, i.date) AT TIME ZONE 'Asia/Kolkata')::date
                        THEN p.amount
                    ELSE 0
                END
            )::numeric,
            2
        ) AS udhari_collected
    FROM payments p
    JOIN invoices i ON i.id = p.invoice_id
    WHERE p.mode IN ('cash', 'online') AND i.type = 'sale'
    GROUP BY p.shop_id, (COALESCE(p.date, i.date) AT TIME ZONE 'Asia/Kolkata')::date
),
bought AS (
    SELECT
        p.shop_id,
        (COALESCE(p.date, i.date) AT TIME ZONE 'Asia/Kolkata')::date AS d,
        ROUND(SUM(CASE WHEN p.mode = 'cash' THEN p.amount ELSE 0 END)::numeric, 2) AS cash_out,
        ROUND(SUM(CASE WHEN p.mode = 'online' THEN p.amount ELSE 0 END)::numeric, 2) AS online_out
    FROM payments p
    JOIN invoices i ON i.id = p.invoice_id
    WHERE p.mode IN ('cash', 'online') AND i.type = 'purchase'
    GROUP BY p.shop_id, (COALESCE(p.date, i.date) AT TIME ZONE 'Asia/Kolkata')::date
),
expn AS (
    SELECT
        shop_id,
        (date AT TIME ZONE 'Asia/Kolkata')::date AS d,
        ROUND(SUM(amount)::numeric, 2) AS karcha,
        ROUND(SUM(CASE WHEN mode = 'cash' THEN amount ELSE 0 END)::numeric, 2) AS cash_expenses,
        ROUND(SUM(CASE WHEN mode = 'online' THEN amount ELSE 0 END)::numeric, 2) AS online_expenses
    FROM expenses
    GROUP BY shop_id, (date AT TIME ZONE 'Asia/Kolkata')::date
)
SELECT
    c.shop_id,
    c.d AS bill_date,
    ROUND((COALESCE(s.sales_gross, 0) - COALESCE(r.returns_cash, 0))::numeric, 2) AS kamai,
    COALESCE(e.karcha, 0) AS karcha,
    ROUND((COALESCE(s.sales_gross, 0) - COALESCE(r.returns_cash, 0) - COALESCE(e.karcha, 0))::numeric, 2) AS bachat,
    COALESCE(s.bills, 0) AS bills,
    COALESCE(s.sales_gross, 0) AS sales_gross,
    COALESCE(r.returns_cash, 0) AS returns_total,
    ROUND((COALESCE(p.cash_in, 0) - COALESCE(r.cash_refunds, 0))::numeric, 2) AS cash_collected,
    COALESCE(p.online_in, 0) AS online_collected,
    COALESCE(s.udhari_added, 0) AS udhari_added,
    COALESCE(p.udhari_collected, 0) AS udhari_collected,
    COALESCE(e.cash_expenses, 0) AS cash_expenses,
    COALESCE(e.online_expenses, 0) AS online_expenses,
    ROUND(
        (COALESCE(p.cash_in, 0) - COALESCE(r.cash_refunds, 0) - COALESCE(e.cash_expenses, 0) - COALESCE(b.cash_out, 0))::numeric,
        2
    ) AS net_cash,
    ROUND((COALESCE(p.online_in, 0) - COALESCE(e.online_expenses, 0) - COALESCE(b.online_out, 0))::numeric, 2) AS net_online
FROM calendar c
LEFT JOIN sales s ON s.shop_id = c.shop_id AND s.d = c.d
LEFT JOIN rets r ON r.shop_id = c.shop_id AND r.d = c.d
LEFT JOIN pay p ON p.shop_id = c.shop_id AND p.d = c.d
LEFT JOIN expn e ON e.shop_id = c.shop_id AND e.d = c.d
LEFT JOIN bought b ON b.shop_id = c.shop_id AND b.d = c.d
WHERE c.d IS NOT NULL;

ALTER VIEW v_return_events SET (security_invoker = true);
ALTER VIEW v_daily SET (security_invoker = true);
