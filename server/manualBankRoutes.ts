import { randomBytes } from 'node:crypto';
import express, {
  type Express,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from 'express';
import type { BankEnv, BankInvoice } from './manualBank.ts';
import {
  claimBankTransfer,
  enabled,
  exactRail,
  findCustomerInvoice,
  invoiceStatus,
  issueBankInvoice,
  railOptions,
  validRef,
  verifyBankTransfer,
} from './manualBank.ts';
import { getRelationalDb } from './db/relational.ts';
import { resolvePrincipal } from './tenant/context.ts';
import { loadTenantState } from './tenant/store.ts';
import { findQuote, findDeal } from './salesflow/lookup.ts';

const json = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: {
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    },
  });
export function isBankCustomerRoute(method: string, path: string) {
  return (
    (method === 'GET' && path === '/bank-pay') || (method === 'POST' && path === '/api/bank-pay/customer')
  );
}
function page(): Response {
  const nonce = randomBytes(18).toString('base64');
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PlayBeat • Secure bank invoice</title><style nonce="${nonce}">body{background:#0b1221;color:#e8eefc;font:16px system-ui;max-width:640px;margin:48px auto;padding:0 20px}main{background:#18253b;border:1px solid #354965;padding:22px;border-radius:14px}label{display:block;margin:12px 0}input{max-width:100%;padding:9px}button{padding:10px 15px;background:#79d8ef;color:#102235;border:0;border-radius:6px;cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;background:#0b1221}#message{color:#ffd08a}small{color:#b9c9df}</style><main><h1>Secure bank transfer invoice</h1><p>Only use an invoice link issued to an approved buyer. A submitted transfer reference is not confirmation of payment or delivery.</p><label for="cap">Invoice link or access code</label><input type="password" id="cap" autocomplete="off"><button id="open">Open invoice</button><p id="message" role="status"></p><section id="details" hidden><pre id="info"></pre><form id="claim" hidden><label>Bank transfer reference <input id="ref" required maxlength="120" autocomplete="off"></label><label><input id="confirm" type="checkbox" required> I sent exactly the invoice amount in its stated currency from the approved payer.</label><button>Submit reference for review</button></form></section><small>Never share your password, full bank statements, ID documents, or card details here. Transfers and account limits depend on the bank/provider; settlement is not instant or guaranteed.</small></main><script nonce="${nonce}">
const by=id=>document.getElementById(id);let code='',invoice=null;
const initial=location.hash.slice(1);if(initial){code=initial;history.replaceState(null,'',location.pathname);by('cap').value=code}
function message(t){by('message').textContent=t}
async function call(action,extra={}){const r=await fetch('/api/bank-pay/customer',{method:'POST',cache:'no-store',credentials:'omit',headers:{'Content-Type':'application/json','Authorization':'BankTransfer '+code},body:JSON.stringify({action,...extra})});const d=await r.json();if(!r.ok)throw Error(d.code||'Invoice unavailable');return d}
async function open(){by('details').hidden=true;invoice=null;try{const value=by('cap').value.trim();code=value.includes('#')?value.split('#').pop():value;by('cap').value='';invoice=await call('view');by('details').hidden=false;let i=invoice.instructions;by('info').textContent='Invoice: '+invoice.id+'\\nQuote reference: '+invoice.quoteRef+'\\nAmount: '+invoice.currency+' '+(invoice.amountMinor/100).toFixed(2)+'\\nStatus: '+invoice.status+(i?'\\nApproved payer: '+i.approvedPayer+'\\nMethod: '+i.method+'\\nBeneficiary: '+i.beneficiary+'\\nBank: '+i.bankName+'\\nAccount: '+i.account+(i.routing?'\\nRouting: '+i.routing:'')+'\\nPayment reference: '+invoice.id:'');by('claim').hidden=invoice.status!=='awaiting_transfer';message('Invoice loaded.')}catch(e){message(e.message);}}
by('open').addEventListener('click',open);by('claim').addEventListener('submit',async e=>{e.preventDefault();if(!invoice||!by('confirm').checked)return;try{await call('claim',{amountMinor:invoice.amountMinor,currency:invoice.currency,payerRef:by('ref').value.trim()});by('cap').value=code;await open();message('Reference recorded for owner review; no payment or delivery confirmed.')}catch(e){message(e.message)}});if(initial)open();
</script></html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'x-robots-tag': 'noindex,nofollow',
      'referrer-policy': 'no-referrer',
      'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}
export async function handleBankCustomer(req: Request, env: BankEnv): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === '/bank-pay') return page();
  if (req.method !== 'POST' || url.pathname !== '/api/bank-pay/customer')
    return json(404, { code: 'not_found' });
  if (!enabled(env)) return json(503, { code: 'bank_transfer_not_available' });
  const header = req.headers.get('authorization') || '';
  if (!/^BankTransfer [A-Za-z0-9_-]{43}$/.test(header)) return json(401, { code: 'invalid_invoice_access' });
  if (req.headers.get('origin') && req.headers.get('origin') !== url.origin)
    return json(403, { code: 'invalid_origin' });
  if (Number(req.headers.get('content-length') || 0) > 4096) return json(413, { code: 'body_too_large' });
  let b: Record<string, unknown>;
  try {
    const reader = req.body?.getReader();
    if (!reader) return json(400, { code: 'invalid_request' });
    const chunks: Uint8Array[] = [];
    let n = 0;
    try {
      while (true) {
        const c = await reader.read();
        if (c.done) break;
        n += c.value.byteLength;
        if (n > 4096) {
          await reader.cancel();
          return json(413, { code: 'body_too_large' });
        }
        chunks.push(c.value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(n);
    let offset = 0;
    for (const c of chunks) {
      bytes.set(c, offset);
      offset += c.length;
    }
    b = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!b || typeof b !== 'object') return json(400, { code: 'invalid_request' });
  } catch {
    return json(400, { code: 'invalid_request' });
  }
  try {
    const db = getRelationalDb(env),
      invoice = await findCustomerInvoice(db, header.slice(13));
    if (!invoice || Date.parse(invoice.expires_at) <= Date.now())
      return json(401, { code: 'invalid_invoice_access' });
    const status = await invoiceStatus(db, invoice.id);
    const rail = exactRail(env, invoice);
    if (b.action === 'view') {
      if (status === 'awaiting_transfer' && !rail) return json(503, { code: 'rail_no_longer_verified' });
      return json(200, {
        id: invoice.id,
        quoteRef: invoice.quote_ref,
        amountMinor: invoice.amount_minor,
        currency: invoice.currency,
        status,
        ...(status === 'awaiting_transfer' && rail
          ? {
              instructions: {
                method: rail.method,
                beneficiary: rail.beneficiary,
                bankName: rail.bankName,
                account: rail.account,
                routing: rail.routing,
                approvedPayer: invoice.approved_payer,
              },
            }
          : {}),
      });
    }
    if (b.action === 'claim') {
      if (status === 'settled') return json(409, { code: 'invoice_already_settled' });
      if (!rail) return json(503, { code: 'rail_no_longer_verified' });
      const result = await claimBankTransfer(db, invoice, b.amountMinor, b.currency, b.payerRef);
      return json(result.status, { code: result.code, counted: false });
    }
    return json(400, { code: 'invalid_request' });
  } catch {
    return json(503, { code: 'bank_transfer_unavailable' });
  }
}
export function registerManualBankOwnerRoutes(app: Express, env: BankEnv) {
  const run =
    (
      fn: (
        req: ExpressRequest,
        res: ExpressResponse,
        db: ReturnType<typeof getRelationalDb>,
        principal: any,
      ) => Promise<unknown>,
    ) =>
    async (req: ExpressRequest, res: ExpressResponse) => {
      res.setHeader('cache-control', 'no-store');
      if (!enabled(env)) return res.status(503).json({ code: 'bank_transfer_not_available' });
      try {
        const db = getRelationalDb(env);
        const auth = await resolvePrincipal(db, req, { env });
        if (!auth.ok || auth.principal.role !== 'owner' || auth.principal.via !== 'oauth-session')
          return res.status(403).json({ code: 'individual_owner_sign_in_required' });
        return await fn(req, res, db, auth.principal);
      } catch {
        return res.status(503).json({ code: 'bank_transfer_unavailable' });
      }
    };
  app.get(
    '/api/flow/manual-bank',
    run(async (_req, res, db, p) => {
      const { results } = await db
        .prepare(
          `SELECT i.id,i.quote_ref,i.amount_minor,i.currency,i.method,i.approved_payer,i.buyer_acceptance_ref,i.issued_at,i.expires_at,c.payer_ref,c.submitted_at,s.bank_receipt_ref,s.evidence_ref,s.evidence_sha256,s.bank_posted_at,s.signed_at,s.signer_email,CASE WHEN s.invoice_id IS NOT NULL THEN 'settled' WHEN c.invoice_id IS NOT NULL THEN 'pending_review' ELSE 'awaiting_transfer' END AS status FROM bank_transfer_invoices i LEFT JOIN bank_transfer_claims c ON c.invoice_id=i.id LEFT JOIN bank_transfer_settlements s ON s.invoice_id=i.id WHERE i.org_id=? ORDER BY i.issued_at DESC LIMIT 100`,
        )
        .bind(p.orgId)
        .all();
      return res.json({ rails: railOptions(env, p.orgId), invoices: results, signer: p.email });
    }),
  );
  app.post(
    '/api/flow/manual-bank/invoices',
    run(async (req, res, db, p) => {
      const b = req.body || {};
      if (
        b.buyerAccepted !== true ||
        b.payerEligible !== true ||
        b.signedBy !== p.email ||
        !validRef(b.buyerAcceptanceRef) ||
        !Number.isSafeInteger(b.quoteId) ||
        typeof b.railId !== 'string' ||
        typeof b.approvedPayer !== 'string'
      )
        return res.status(400).json({ code: 'buyer_acceptance_and_owner_signature_required' });
      const state = await loadTenantState(db, p.orgId),
        q = findQuote(state, b.quoteId),
        d = q && findDeal(state, q.dealId);
      if (
        !q ||
        !d ||
        q.demo ||
        d.demo ||
        q.status !== 'sent' ||
        !q.approvedAt ||
        !q.approvalRef ||
        ['closed_lost', 'closed_won'].includes(d.stage)
      )
        return res.status(409).json({ code: 'approved_sent_non_demo_quote_required' });
      if (
        (state.flowPayments || []).some(
          (payment) =>
            payment.dealId === d.id &&
            !payment.demo &&
            ['pending', 'confirmed', 'partially_refunded', 'refunded'].includes(payment.status),
        )
      )
        return res.status(409).json({ code: 'cross_provider_reconciliation_required' });
      // Existing quote currency and exact total are authoritative; no client price or FX.
      const minor = Math.round(q.total * 100);
      if (!Number.isFinite(q.total) || !Number.isSafeInteger(minor) || Math.abs(q.total - minor / 100) > 1e-8)
        return res.status(409).json({ code: 'invalid_quote_amount' });
      const result = await issueBankInvoice(db, env, {
        orgId: p.orgId,
        quoteId: q.id,
        quoteRef: q.reference,
        dealId: q.dealId,
        amountMinor: minor,
        currency: q.currency,
        railId: b.railId,
        method: b.method,
        approvedPayer: b.approvedPayer,
        buyerAcceptanceRef: b.buyerAcceptanceRef,
        ownerId: p.userId,
        ownerEmail: p.email,
        quoteExpiry: q.validUntil,
      });
      return res.status(result.status).json(result);
    }),
  );
  app.post(
    '/api/flow/manual-bank/invoices/:id/verify',
    run(async (req, res, db, p) => {
      const id = String(req.params.id || '');
      const invoice = await db
        .prepare('SELECT * FROM bank_transfer_invoices WHERE id=? AND org_id=?')
        .bind(id, p.orgId)
        .first<BankInvoice>();
      if (!invoice) return res.status(404).json({ code: 'invoice_not_found' });
      if (!exactRail(env, invoice)) return res.status(503).json({ code: 'rail_no_longer_verified' });
      const state = await loadTenantState(db, p.orgId);
      if (
        (state.flowPayments || []).some(
          (payment) =>
            payment.dealId === invoice.deal_id &&
            !payment.demo &&
            ['pending', 'confirmed', 'partially_refunded', 'refunded'].includes(payment.status),
        )
      )
        return res.status(409).json({ code: 'cross_provider_reconciliation_required' });
      const result = await verifyBankTransfer(
        db,
        p.orgId,
        id,
        { id: p.userId, email: p.email },
        req.body || {},
      );
      return res.status(result.status).json({ ...result, counted: false });
    }),
  );
}

export function installManualBankCustomerRoutes(app: Express, env: BankEnv) {
  const raw = express.raw({ type: () => true, limit: '4kb', inflate: false });
  app.use((req, res, next) => {
    if (!isBankCustomerRoute(req.method, req.path)) return next();
    const dispatch = async () => {
      try {
        const headers = new Headers();
        for (const name of ['authorization', 'origin', 'content-type']) {
          const value = req.headers[name];
          if (typeof value === 'string') headers.set(name, value);
        }
        const url = new URL(req.path, req.protocol + '://' + req.get('host'));
        const response = await handleBankCustomer(
          new Request(url, {
            method: req.method,
            headers,
            ...(req.method === 'POST' ? { body: new Uint8Array(req.body) } : {}),
          }),
          env,
        );
        response.headers.forEach((value, key) => res.setHeader(key, value));
        return res.status(response.status).send(await response.text());
      } catch {
        return res.status(503).json({ code: 'bank_transfer_unavailable' });
      }
    };
    if (req.method === 'GET') return void dispatch();
    raw(req, res, (error?: unknown) => {
      if (error || !Buffer.isBuffer(req.body)) return res.status(400).json({ code: 'invalid_request' });
      void dispatch();
    });
  });
}
