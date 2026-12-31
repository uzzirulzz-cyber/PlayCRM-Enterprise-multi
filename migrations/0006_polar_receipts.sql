CREATE TABLE IF NOT EXISTS polar_verified_order_bindings (
 environment TEXT NOT NULL CHECK(environment IN ('staging','live')),
 merchant_id TEXT NOT NULL, order_id TEXT NOT NULL, checkout_id TEXT NOT NULL,
 tenant_id TEXT NOT NULL REFERENCES orgs(id), approved_quote_ref TEXT NOT NULL,
 currency TEXT NOT NULL, total_minor INTEGER NOT NULL CHECK(total_minor>0),
 PRIMARY KEY(environment,merchant_id,order_id), UNIQUE(environment,merchant_id,checkout_id)
);
CREATE TABLE IF NOT EXISTS polar_inbound_receipts (
 environment TEXT NOT NULL, merchant_id TEXT NOT NULL, event_id TEXT NOT NULL,
 order_id TEXT NOT NULL, checkout_id TEXT NOT NULL, tenant_id TEXT NOT NULL REFERENCES orgs(id),
 approved_quote_ref TEXT NOT NULL, currency TEXT NOT NULL, total_minor INTEGER NOT NULL,
 event_type TEXT NOT NULL, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 payload_sha256 TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'awaiting_reconciliation' CHECK(state='awaiting_reconciliation'),
 PRIMARY KEY(environment,merchant_id,event_id)
);
