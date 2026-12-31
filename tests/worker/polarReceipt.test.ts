import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
vi.mock('cloudflare:node', () => ({
  httpServerHandler: () => ({ fetch: async () => new Response('wrong route') }),
}));
vi.mock('../../server.ts', () => ({
  getExpressApp: async () => ({ stubApp: true }),
  startLocalServer: async () => ({}),
  PORT: 3000,
  isProd: false,
}));
import worker from '../../worker.ts';
import { applyMigrations, openSqliteDatabase } from '../../server/db/relational.ts';
import { bootstrapTenantFoundation } from '../../server/tenant/identity.ts';
import { ctx, makeEnv, ORIGIN } from './helpers.ts';
it('both exact worker paths verify signed fixture before ack; no legacy fallback', async () => {
  const db = openSqliteDatabase(
    path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'polar-stage-')), 'stage.sqlite'),
  );
  await applyMigrations(db);
  const boot = await bootstrapTenantFoundation(db, { ownerEmail: 'fixture@example.test' });
  const merchant = randomUUID(),
    order = randomUUID(),
    checkout = randomUUID(),
    key = randomBytes(32);
  const env = makeEnv({
    DB: db,
    POLAR_RECEIPT_MODE: 'staging',
    POLAR_WEBHOOK_SECRET: 'whsec_' + key.toString('base64'),
    POLAR_ORGANIZATION_ID: merchant,
    POLAR_WEBHOOK_API_VERSION: '2026-10',
    POLAR_WEBHOOK_SIGNING_SCHEME: 'standard',
  });
  const stamp = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify({
    api_version: '2026-10',
    type: 'order.paid',
    timestamp: new Date().toISOString(),
    data: {
      id: order,
      checkout_id: checkout,
      organization_id: merchant,
      currency: 'usd',
      total_amount: 1000,
      status: 'paid',
    },
  });
  const req = (p: string, id = 'evt_1', body = raw, sig?: string) =>
    new Request(ORIGIN + p, {
      method: 'POST',
      body,
      headers: {
        'webhook-id': id,
        'webhook-timestamp': stamp,
        'webhook-api-version': '2026-10',
        'webhook-signature':
          sig ??
          'v1,' +
            createHmac('sha256', key)
              .update(id + '.' + stamp + '.' + body)
              .digest('base64'),
      },
    });
  expect((await worker.fetch(req('/api/polar/webhook'), env, ctx)).status).toBe(409);
  await db
    .prepare('INSERT INTO polar_verified_order_bindings VALUES (?,?,?,?,?,?,?,?)')
    .bind('staging', merchant, order, checkout, boot.orgId, 'fixture-quote', 'USD', 1000)
    .run();
  expect((await worker.fetch(req('/api/polar/webhook'), env, ctx)).status).toBe(202);
  expect((await worker.fetch(req('/api/flow/webhooks/polar'), env, ctx)).status).toBe(202);
  expect((await worker.fetch(req('/api/flow/webhooks/polar', 'evt_2', raw, 'bad'), env, ctx)).status).toBe(
    403,
  );
  expect((await worker.fetch(req('/api/flow/webhooks/polar/extra'), env, ctx)).status).toBe(401);
  expect(
    (await worker.fetch(req('/api/polar/webhook'), { ...env, POLAR_RECEIPT_MODE: 'live' }, ctx)).status,
  ).toBe(503);
  expect(
    (await db.prepare('SELECT COUNT(*) AS n FROM polar_inbound_receipts').first<{ n: number }>())?.n,
  ).toBe(1);
});
