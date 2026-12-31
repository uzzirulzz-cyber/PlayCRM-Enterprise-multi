-- Append-only invoice, customer claims and separately signed bank-credit reconciliation.
CREATE TABLE IF NOT EXISTS bank_transfer_invoices (
 id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES orgs(id), quote_id INTEGER NOT NULL,
 quote_ref TEXT NOT NULL, deal_id INTEGER NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 currency TEXT NOT NULL CHECK(currency IN ('PKR','USD')), rail_id TEXT NOT NULL,
 rail_version TEXT NOT NULL, method TEXT NOT NULL CHECK(method IN ('local_transfer','ach','wire')),
 approved_payer TEXT NOT NULL, buyer_acceptance_ref TEXT NOT NULL, rail_approval_ref TEXT NOT NULL,
 token_hash TEXT NOT NULL UNIQUE, issued_by TEXT NOT NULL REFERENCES users(id), issued_signer_email TEXT NOT NULL,
 issued_at TEXT NOT NULL, expires_at TEXT NOT NULL,
 UNIQUE(org_id,quote_id), UNIQUE(org_id,deal_id)
);
CREATE TABLE IF NOT EXISTS bank_transfer_claims (
 invoice_id TEXT PRIMARY KEY REFERENCES bank_transfer_invoices(id),
 org_id TEXT NOT NULL REFERENCES orgs(id), rail_id TEXT NOT NULL, payer_ref TEXT NOT NULL,
 amount_minor INTEGER NOT NULL, currency TEXT NOT NULL, submitted_at TEXT NOT NULL,
 UNIQUE(org_id,payer_ref)
);
CREATE TABLE IF NOT EXISTS bank_transfer_settlements (
 invoice_id TEXT PRIMARY KEY REFERENCES bank_transfer_invoices(id),
 org_id TEXT NOT NULL REFERENCES orgs(id), rail_id TEXT NOT NULL, bank_receipt_ref TEXT NOT NULL,
 evidence_ref TEXT NOT NULL, evidence_sha256 TEXT NOT NULL CHECK(length(evidence_sha256)=64), amount_minor INTEGER NOT NULL, currency TEXT NOT NULL,
 bank_posted_at TEXT NOT NULL, signer_user_id TEXT NOT NULL REFERENCES users(id),
 signer_email TEXT NOT NULL, signed_at TEXT NOT NULL,
 UNIQUE(org_id,bank_receipt_ref)
);
CREATE TRIGGER IF NOT EXISTS bank_invoices_no_update BEFORE UPDATE ON bank_transfer_invoices BEGIN SELECT RAISE(ABORT,'immutable bank invoices'); END;
CREATE TRIGGER IF NOT EXISTS bank_invoices_no_delete BEFORE DELETE ON bank_transfer_invoices BEGIN SELECT RAISE(ABORT,'immutable bank invoices'); END;
CREATE TRIGGER IF NOT EXISTS bank_claims_no_update BEFORE UPDATE ON bank_transfer_claims BEGIN SELECT RAISE(ABORT,'immutable bank claims'); END;
CREATE TRIGGER IF NOT EXISTS bank_claims_no_delete BEFORE DELETE ON bank_transfer_claims BEGIN SELECT RAISE(ABORT,'immutable bank claims'); END;
CREATE TRIGGER IF NOT EXISTS bank_settlements_no_update BEFORE UPDATE ON bank_transfer_settlements BEGIN SELECT RAISE(ABORT,'immutable bank settlements'); END;
CREATE TRIGGER IF NOT EXISTS bank_settlements_no_delete BEFORE DELETE ON bank_transfer_settlements BEGIN SELECT RAISE(ABORT,'immutable bank settlements'); END;
