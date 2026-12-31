import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { RelationalDb } from './db/relational.ts';

export type BankEnv = Record<string, unknown>;
type BankMethod = 'local_transfer' | 'ach' | 'wire';
type Rail = {
  id: string;
  version: string;
  orgId: string;
  currency: 'USD' | 'PKR';
  method: BankMethod;
  enabled: boolean;
  verifiedUntil: string;
  approvalRef: string;
  maxMinor: number;
  beneficiary: string;
  bankName: string;
  account: string;
  routing?: string;
};
export type BankInvoice = {
  id: string;
  org_id: string;
  quote_id: number;
  quote_ref: string;
  deal_id: number;
  amount_minor: number;
  currency: string;
  rail_id: string;
  rail_version: string;
  method: BankMethod;
  approved_payer: string;
  buyer_acceptance_ref: string;
  rail_approval_ref: string;
  issued_by: string;
  issued_signer_email: string;
  issued_at: string;
  expires_at: string;
};
export const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const refPattern = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,119}$/;
export const validRef = (v: unknown): v is string => typeof v === 'string' && refPattern.test(v);
export const validAmount = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
export const enabled = (env: BankEnv) => env.MANUAL_BANK_MODE === 'staging';
const validLabel = (v: unknown, max = 120): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= max &&
  Array.from(v).every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127);
function rails(env: BankEnv): Rail[] {
  if (!enabled(env) || typeof env.MANUAL_BANK_RAILS_JSON !== 'string') return [];
  try {
    const rows = JSON.parse(env.MANUAL_BANK_RAILS_JSON);
    if (!Array.isArray(rows) || rows.length > 100) return [];
    const valid = rows.filter(
      (r: Rail) =>
        r &&
        r.enabled === true &&
        validRef(r.id) &&
        validRef(r.version) &&
        validRef(r.orgId) &&
        ((r.currency === 'PKR' && r.method === 'local_transfer') ||
          (r.currency === 'USD' && ['ach', 'wire'].includes(r.method))) &&
        validRef(r.approvalRef) &&
        validAmount(r.maxMinor) &&
        Number.isFinite(Date.parse(r.verifiedUntil)) &&
        Date.parse(r.verifiedUntil) > Date.now() &&
        validLabel(r.beneficiary) &&
        validLabel(r.bankName) &&
        validLabel(r.account, 100) &&
        (r.currency === 'PKR' || validLabel(r.routing, 100)),
    );
    // No ambiguous account/version mapping.
    if (new Set(valid.map((r: Rail) => r.orgId + '|' + r.id + '|' + r.method)).size !== valid.length)
      return [];
    return valid;
  } catch {
    return [];
  }
}
export function railOptions(env: BankEnv, orgId: string) {
  return rails(env)
    .filter((r) => r.orgId === orgId)
    .map(({ id, version, currency, method, maxMinor }) => ({ id, version, currency, method, maxMinor }));
}
export function exactRail(
  env: BankEnv,
  invoice: Pick<
    BankInvoice,
    'org_id' | 'rail_id' | 'rail_version' | 'currency' | 'method' | 'amount_minor' | 'rail_approval_ref'
  >,
): Rail | undefined {
  return rails(env).find(
    (r) =>
      r.orgId === invoice.org_id &&
      r.id === invoice.rail_id &&
      r.version === invoice.rail_version &&
      r.currency === invoice.currency &&
      r.method === invoice.method &&
      r.approvalRef === invoice.rail_approval_ref &&
      invoice.amount_minor <= r.maxMinor,
  );
}
export async function issueBankInvoice(
  db: RelationalDb,
  env: BankEnv,
  input: {
    orgId: string;
    quoteId: number;
    quoteRef: string;
    dealId: number;
    amountMinor: number;
    currency: string;
    railId: string;
    method: BankMethod;
    approvedPayer: string;
    buyerAcceptanceRef: string;
    ownerId: string;
    ownerEmail: string;
    quoteExpiry?: string;
  },
) {
  const rail = rails(env).find(
    (r) =>
      r.orgId === input.orgId &&
      r.id === input.railId &&
      r.method === input.method &&
      r.currency === input.currency &&
      validAmount(input.amountMinor) &&
      input.amountMinor <= r.maxMinor,
  );
  if (!rail || !validLabel(input.approvedPayer) || !validRef(input.buyerAcceptanceRef))
    return { status: 409, code: 'rail_or_eligibility_unverified' };
  const now = Date.now();
  const quoteExpiry = input.quoteExpiry ? Date.parse(input.quoteExpiry) : now + 7 * 86400000;
  if (!Number.isFinite(quoteExpiry) || quoteExpiry <= now) return { status: 409, code: 'quote_expired' };
  const expires = new Date(
    Math.min(now + 7 * 86400000, quoteExpiry, Date.parse(rail.verifiedUntil)),
  ).toISOString();
  const token = randomBytes(32).toString('base64url'),
    id = 'BT-' + randomUUID(),
    issuedAt = new Date(now).toISOString();
  const result = await db
    .prepare(
      `INSERT INTO bank_transfer_invoices(id,org_id,quote_id,quote_ref,deal_id,amount_minor,currency,rail_id,rail_version,method,approved_payer,buyer_acceptance_ref,rail_approval_ref,token_hash,issued_by,issued_signer_email,issued_at,expires_at)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
    )
    .bind(
      id,
      input.orgId,
      input.quoteId,
      input.quoteRef,
      input.dealId,
      input.amountMinor,
      input.currency,
      rail.id,
      rail.version,
      rail.method,
      input.approvedPayer,
      input.buyerAcceptanceRef,
      rail.approvalRef,
      digest(token),
      input.ownerId,
      input.ownerEmail,
      issuedAt,
      expires,
    )
    .run();
  if (!result.success) throw Error('bank invoice insert failed');
  if (result.meta.changes !== 1) return { status: 409, code: 'invoice_already_issued' };
  const saved = await db
    .prepare('SELECT id FROM bank_transfer_invoices WHERE id=? AND token_hash=?')
    .bind(id, digest(token))
    .first();
  if (!saved) throw Error('bank invoice durability check failed');
  return { status: 201, code: 'invoice_issued', id, expires, customerPath: '/bank-pay#' + token };
}
export async function findCustomerInvoice(db: RelationalDb, token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return db
    .prepare('SELECT * FROM bank_transfer_invoices WHERE token_hash=?')
    .bind(digest(token))
    .first<BankInvoice>();
}
export async function invoiceStatus(db: RelationalDb, id: string) {
  const settled = await db
    .prepare('SELECT invoice_id FROM bank_transfer_settlements WHERE invoice_id=?')
    .bind(id)
    .first();
  if (settled) return 'settled';
  const claim = await db
    .prepare('SELECT invoice_id FROM bank_transfer_claims WHERE invoice_id=?')
    .bind(id)
    .first();
  return claim ? 'pending_review' : 'awaiting_transfer';
}
export async function claimBankTransfer(
  db: RelationalDb,
  invoice: BankInvoice,
  amount: unknown,
  currency: unknown,
  payerRef: unknown,
) {
  if (
    !validAmount(amount) ||
    amount !== invoice.amount_minor ||
    currency !== invoice.currency ||
    !validRef(payerRef)
  )
    return { status: 400, code: 'receipt_details_mismatch' };
  const normalized = payerRef.toUpperCase();
  const old = await db
    .prepare('SELECT payer_ref FROM bank_transfer_claims WHERE invoice_id=?')
    .bind(invoice.id)
    .first<{ payer_ref: string }>();
  if (old)
    return {
      status: old.payer_ref === normalized ? 200 : 409,
      code: old.payer_ref === normalized ? 'already_pending' : 'conflicting_claim',
    };
  const result = await db
    .prepare(
      `INSERT INTO bank_transfer_claims(invoice_id,org_id,rail_id,payer_ref,amount_minor,currency,submitted_at)
 SELECT id,org_id,rail_id,?,amount_minor,currency,? FROM bank_transfer_invoices WHERE id=? AND expires_at>?
 ON CONFLICT DO NOTHING`,
    )
    .bind(normalized, new Date().toISOString(), invoice.id, new Date().toISOString())
    .run();
  if (!result.success) throw Error('claim insert failed');
  const saved = await db
    .prepare('SELECT payer_ref FROM bank_transfer_claims WHERE invoice_id=?')
    .bind(invoice.id)
    .first<{ payer_ref: string }>();
  if (!saved) return { status: 409, code: 'claim_reference_conflict_or_expired' };
  return {
    status: saved.payer_ref === normalized ? (result.meta.changes === 1 ? 201 : 200) : 409,
    code: saved.payer_ref === normalized ? 'pending_review' : 'conflicting_claim',
  };
}
export async function verifyBankTransfer(
  db: RelationalDb,
  orgId: string,
  invoiceId: string,
  owner: { id: string; email: string },
  body: Record<string, unknown>,
) {
  const invoice = await db
    .prepare('SELECT * FROM bank_transfer_invoices WHERE id=? AND org_id=?')
    .bind(invoiceId, orgId)
    .first<BankInvoice>();
  if (!invoice) return { status: 404, code: 'invoice_not_found' };
  if (
    body.verifiedBankCredit !== true ||
    body.approvedPayerMatched !== true ||
    body.signedBy !== owner.email ||
    !validRef(body.bankReceiptRef) ||
    !validRef(body.evidenceRef) ||
    typeof body.evidenceSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(body.evidenceSha256) ||
    body.amountMinor !== invoice.amount_minor ||
    body.currency !== invoice.currency ||
    typeof body.bankPostedAt !== 'string'
  )
    return { status: 400, code: 'owner_verification_required' };
  const posted = Date.parse(body.bankPostedAt);
  if (!Number.isFinite(posted) || posted > Date.now() || posted < Date.parse(invoice.issued_at) - 86400000)
    return { status: 400, code: 'invalid_bank_posted_date' };
  const bankRef = body.bankReceiptRef.toUpperCase();
  const old = await db
    .prepare(
      'SELECT bank_receipt_ref,evidence_ref,evidence_sha256 FROM bank_transfer_settlements WHERE invoice_id=?',
    )
    .bind(invoice.id)
    .first<{ bank_receipt_ref: string; evidence_ref: string; evidence_sha256: string }>();
  if (old)
    return {
      status:
        old.bank_receipt_ref === bankRef &&
        old.evidence_ref === body.evidenceRef &&
        old.evidence_sha256 === body.evidenceSha256
          ? 200
          : 409,
      code:
        old.bank_receipt_ref === bankRef &&
        old.evidence_ref === body.evidenceRef &&
        old.evidence_sha256 === body.evidenceSha256
          ? 'already_settled'
          : 'conflicting_settlement',
    };
  const result = await db
    .prepare(
      `INSERT INTO bank_transfer_settlements(invoice_id,org_id,rail_id,bank_receipt_ref,evidence_ref,evidence_sha256,amount_minor,currency,bank_posted_at,signer_user_id,signer_email,signed_at)
 SELECT i.id,i.org_id,i.rail_id,?,?,?,i.amount_minor,i.currency,?,?,?,? FROM bank_transfer_invoices i JOIN bank_transfer_claims c ON c.invoice_id=i.id WHERE i.id=? AND i.org_id=? AND c.amount_minor=i.amount_minor AND c.currency=i.currency
 ON CONFLICT DO NOTHING`,
    )
    .bind(
      bankRef,
      body.evidenceRef,
      body.evidenceSha256,
      new Date(posted).toISOString(),
      owner.id,
      owner.email,
      new Date().toISOString(),
      invoice.id,
      orgId,
    )
    .run();
  if (!result.success) throw Error('settlement insert failed');
  const saved = await db
    .prepare(
      'SELECT bank_receipt_ref,evidence_ref,evidence_sha256 FROM bank_transfer_settlements WHERE invoice_id=?',
    )
    .bind(invoice.id)
    .first<{ bank_receipt_ref: string; evidence_ref: string; evidence_sha256: string }>();
  if (
    !saved ||
    saved.bank_receipt_ref !== bankRef ||
    saved.evidence_ref !== body.evidenceRef ||
    saved.evidence_sha256 !== body.evidenceSha256
  )
    return { status: 409, code: 'pending_claim_or_unique_bank_receipt_required' };
  return {
    status: result.meta.changes === 1 ? 201 : 200,
    code: result.meta.changes === 1 ? 'owner_verified_settled' : 'already_settled',
  };
}
