import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { setupTenantHttp, leadPayload } from './httpFixture';
import { saveSessionEntry, SESSION_COOKIE_NAME } from '../../server/oauthHelpers.ts';
let f: Awaited<ReturnType<typeof setupTenantHttp>>;
let cookie: string, email: string;
beforeAll(async () => {
  f = await setupTenantHttp();
  const owner = await f.db
    .prepare(
      "SELECT u.email FROM users u JOIN org_members m ON m.user_id=u.id WHERE m.org_id=? AND m.role='owner'",
    )
    .bind(f.alphaOrgId)
    .first<{ email: string }>();
  email = owner!.email;
  const sid = randomUUID();
  saveSessionEntry(sid, 'synthetic-session', { email, name: 'Synthetic Owner' }, []);
  cookie = SESSION_COOKIE_NAME + '=' + sid;
}, 120000);
afterEach(() => vi.unstubAllEnvs());
const configure = () => {
  vi.stubEnv('MANUAL_BANK_MODE', 'staging');
  vi.stubEnv(
    'MANUAL_BANK_RAILS_JSON',
    JSON.stringify([
      {
        id: 'rail-pkr',
        version: 'v001',
        orgId: f.alphaOrgId,
        currency: 'PKR',
        method: 'local_transfer',
        enabled: true,
        verifiedUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
        approvalRef: 'RAIL-TEST-1',
        maxMinor: 5000000,
        beneficiary: 'Synthetic Business',
        bankName: 'Synthetic Bank',
        account: 'SYNTHETIC-000',
      },
    ]),
  );
};
async function quote(suffix: string, currency = 'PKR') {
  const l = await f
    .bearer(f.tokens.alphaAdmin)
    .post('/api/flow/leads/capture')
    .send(leadPayload(suffix + '@example.test', { currency, source: 'bank-fixture' }));
  expect(l.status).toBe(201);
  const q = await f
    .bearer(f.tokens.alphaManager)
    .post('/api/flow/quotes')
    .send({ dealId: l.body.dealId, items: [{ label: 'Fixture service', qty: 1, unitPrice: 1000 }] });
  expect(q.status).toBe(201);
  const id = q.body.quote.id;
  expect(
    (
      await f
        .bearer(f.tokens.alphaManager)
        .post('/api/flow/quotes/' + id + '/approve')
        .send({ approvalRef: 'PRICE-TEST' })
    ).status,
  ).toBe(200);
  expect(
    (
      await f
        .bearer(f.tokens.alphaRep)
        .post('/api/flow/quotes/' + id + '/send')
        .send({})
    ).status,
  ).toBe(200);
  return id;
}
const owner = (path: string) =>
  request(f.app)
    .post('/api/flow/manual-bank' + path)
    .set('Cookie', cookie);
const issueBody = (quoteId: number) => ({
  quoteId,
  railId: 'rail-pkr',
  method: 'local_transfer',
  approvedPayer: 'Synthetic Payer Ltd',
  buyerAcceptanceRef: 'ACCEPT-FIXTURE',
  signedBy: email,
  buyerAccepted: true,
  payerEligible: true,
});
const customer = (token: string, body: object) =>
  request(f.app)
    .post('/api/bank-pay/customer')
    .set('Authorization', 'BankTransfer ' + token)
    .send(body);
it('authoritative invoice, secured payer instructions, pending claim, signed bank receipt and dedup; no automatic revenue', async () => {
  const id1 = await quote('bank-one'),
    id2 = await quote('bank-two');
  expect((await owner('/invoices').send(issueBody(id1))).status).toBe(503);
  configure();
  const an = await request(f.app).get('/api/flow/manual-bank');
  expect(an.status).toBe(403);
  const machine = await f
    .bearer(f.tokens.alphaAdmin)
    .post('/api/flow/manual-bank/invoices')
    .send(issueBody(id1));
  expect(machine.status).toBe(403);
  expect((await owner('/invoices').send({ ...issueBody(id1), buyerAccepted: false })).status).toBe(400);
  const first = await owner('/invoices').send({ ...issueBody(id1), amountMinor: 1 });
  expect(first.status).toBe(201);
  expect(first.body.id).toMatch(/^BT-/);
  const token = first.body.customerPath.split('#')[1];
  expect(token).toHaveLength(43);
  expect((await owner('/invoices').send(issueBody(id1))).status).toBe(409);
  const missing = await customer('invalid', { action: 'view' });
  expect(missing.status).toBe(401);
  const view = await customer(token, { action: 'view' });
  expect(view.status).toBe(200);
  expect(view.body).toMatchObject({
    amountMinor: 100000,
    currency: 'PKR',
    status: 'awaiting_transfer',
    instructions: { account: 'SYNTHETIC-000' },
  });
  const verify = {
    bankReceiptRef: 'BANK-FIXTURE-1',
    evidenceRef: 'EVIDENCE-FIXTURE-1',
    evidenceSha256: 'a'.repeat(64),
    bankPostedAt: new Date().toISOString(),
    amountMinor: 100000,
    currency: 'PKR',
    signedBy: email,
    verifiedBankCredit: true,
    approvedPayerMatched: true,
  };
  const verifyPath = '/invoices/' + first.body.id + '/verify';
  expect((await owner(verifyPath).send(verify)).status).toBe(409);
  expect(
    (
      await customer(token, {
        action: 'claim',
        amountMinor: 1,
        currency: 'PKR',
        payerRef: 'TRANSFER-FIXTURE-1',
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await customer(token, {
        action: 'claim',
        amountMinor: 100000,
        currency: 'USD',
        payerRef: 'TRANSFER-FIXTURE-1',
      })
    ).status,
  ).toBe(400);
  const claim = await customer(token, {
    action: 'claim',
    amountMinor: 100000,
    currency: 'PKR',
    payerRef: 'TRANSFER-FIXTURE-1',
  });
  expect(claim.status).toBe(201);
  expect(claim.body.counted).toBe(false);
  expect(
    (
      await customer(token, {
        action: 'claim',
        amountMinor: 100000,
        currency: 'PKR',
        payerRef: 'TRANSFER-FIXTURE-1',
      })
    ).status,
  ).toBe(200);
  const pending = await customer(token, { action: 'view' });
  expect(pending.body.status).toBe('pending_review');
  expect(pending.body.instructions).toBeUndefined();
  const second = await owner('/invoices').send(issueBody(id2));
  expect(second.status).toBe(201);
  const token2 = second.body.customerPath.split('#')[1];
  expect(
    (
      await customer(token2, {
        action: 'claim',
        amountMinor: 100000,
        currency: 'PKR',
        payerRef: 'transfer-fixture-1',
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await customer(token2, {
        action: 'claim',
        amountMinor: 100000,
        currency: 'PKR',
        payerRef: 'TRANSFER-FIXTURE-2',
      })
    ).status,
  ).toBe(201);
  expect((await owner(verifyPath).send({ ...verify, signedBy: 'other@example.test' })).status).toBe(400);
  expect((await owner(verifyPath).send({ ...verify, evidenceSha256: 'not-a-digest' })).status).toBe(400);
  const reviewed = await owner(verifyPath).send(verify);
  expect(reviewed.status).toBe(201);
  expect(reviewed.body).toMatchObject({ code: 'owner_verified_settled', counted: false });
  expect((await owner(verifyPath).send(verify)).status).toBe(200);
  expect((await owner('/invoices/' + second.body.id + '/verify').send(verify)).status).toBe(409);
  expect((await customer(token, { action: 'view' })).body.status).toBe('settled');
  const results = await request(f.app).get('/api/flow/manual-bank').set('Cookie', cookie);
  expect(results.status).toBe(200);
  expect(results.body.invoices.find((r: any) => r.id === first.body.id)).toMatchObject({
    status: 'settled',
    bank_receipt_ref: 'BANK-FIXTURE-1',
    signer_email: email,
  });
  expect(JSON.stringify(results.body)).not.toContain(token);
  expect(JSON.stringify(results.body)).not.toContain('SYNTHETIC-000');
  const count = await f.db
    .prepare('SELECT COUNT(*) AS n FROM bank_transfer_settlements')
    .first<{ n: number }>();
  expect(count?.n).toBe(1);
  const revenue = await f.bearer(f.tokens.alphaManager).get('/api/flow/revenue?source=bank-fixture');
  expect(revenue.body.perCurrency.find((r: any) => r.currency === 'PKR')?.collectedRevenue ?? 0).toBe(0);
  expect(
    await f.db
      .prepare('UPDATE bank_transfer_settlements SET bank_receipt_ref=? WHERE invoice_id=?')
      .bind('tamper', first.body.id)
      .run()
      .then(
        () => false,
        () => true,
      ),
  ).toBe(true);
});
it('USD invoice-only approved payer rail is isolated by organization and method; rotated rail suppresses instructions', async () => {
  const id = await quote('usd-fixture', 'USD');
  configure();
  expect((await owner('/invoices').send(issueBody(id))).status).toBe(409); // no automatic FX conversion
  const rail = {
    id: 'rail-usd',
    version: 'v001',
    orgId: f.alphaOrgId,
    currency: 'USD',
    method: 'ach',
    enabled: true,
    verifiedUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
    approvalRef: 'USD-RAIL-TEST',
    maxMinor: 5000000,
    beneficiary: 'Synthetic USD Business',
    bankName: 'Synthetic USD Bank',
    account: 'SYNTHETIC-USD',
    routing: 'SYNTHETIC-ACH',
  };
  vi.stubEnv('MANUAL_BANK_RAILS_JSON', JSON.stringify([rail]));
  const usd = { ...issueBody(id), railId: 'rail-usd', method: 'ach' };
  expect((await owner('/invoices').send({ ...usd, payerEligible: false })).status).toBe(400);
  expect((await owner('/invoices').send({ ...usd, method: 'wire' })).status).toBe(409);
  const issued = await owner('/invoices').send(usd);
  expect(issued.status).toBe(201);
  const token = issued.body.customerPath.split('#')[1];
  const view = await customer(token, { action: 'view' });
  expect(view.body).toMatchObject({
    currency: 'USD',
    amountMinor: 100000,
    instructions: { method: 'ach', account: 'SYNTHETIC-USD' },
  });
  vi.stubEnv('MANUAL_BANK_RAILS_JSON', JSON.stringify([{ ...rail, version: 'v002' }]));
  expect((await customer(token, { action: 'view' })).status).toBe(503);
  expect(
    (
      await customer(token, {
        action: 'claim',
        amountMinor: 100000,
        currency: 'USD',
        payerRef: 'USD-CLAIM-1',
      })
    ).status,
  ).toBe(503);
  vi.stubEnv('MANUAL_BANK_RAILS_JSON', JSON.stringify([{ ...rail, orgId: f.betaOrgId }]));
  expect((await customer(token, { action: 'view' })).status).toBe(503);
});
