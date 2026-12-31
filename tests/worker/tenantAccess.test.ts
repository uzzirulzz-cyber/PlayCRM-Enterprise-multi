// tests/worker/tenantAccess.test.ts — the Worker PIN gate must let authenticated machine
// principals and signed provider webhooks reach the tenant API, while everything else stays
// behind the session. The Express layer is stubbed (as in the other worker suites) so only
// the gate decision is under test.
import { describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:node', () => ({
  httpServerHandler: (_server: unknown) => ({
    fetch: async (request: Request) =>
      new Response(`express-stub ${request.method} ${new URL(request.url).pathname}`, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }),
  }),
}));

vi.mock('../../server.ts', () => ({
  getExpressApp: async () => ({ stubApp: true }),
  startLocalServer: async () => ({ stubApp: true }),
  PORT: 3000,
  isProd: false,
}));

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker from '../../worker.ts';
import { applyMigrations, openSqliteDatabase } from '../../server/db/relational.ts';
import {
  addMember,
  bootstrapTenantFoundation,
  createPrincipal,
  ensureUser,
} from '../../server/tenant/identity.ts';
import { ORIGIN, ctx, makeEnv } from './helpers.ts';

const TOKEN = 'tok-worker-principal';

function tempDb() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'playbeat-gate-')), 'crm.sqlite');
  return openSqliteDatabase(file);
}

async function call(pathname: string, init: RequestInit, env: any) {
  return worker.fetch(new Request(`${ORIGIN}${pathname}`, init), env, ctx);
}

async function seededEnv() {
  const db = tempDb();
  await applyMigrations(db);
  const boot = await bootstrapTenantFoundation(db, { ownerEmail: 'owner@a.example' });
  const user = await ensureUser(db, { email: 'svc@a.example' });
  await addMember(db, boot.orgId, user.id, 'manager');
  await createPrincipal(db, { userId: user.id, label: 'worker test', token: TOKEN });
  return makeEnv({ DB: db });
}

describe('Worker gate against the tenant API', () => {
  it('keeps anonymous tenant calls behind the session', async () => {
    const env = await seededEnv();

    const response = await call('/api/flow/revenue', {}, env);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toBe('Authentication required.');
  });

  it('rejects an unknown bearer token rather than treating it as anonymous', async () => {
    const env = await seededEnv();

    const response = await call(
      '/api/flow/revenue',
      { headers: { Authorization: 'Bearer tok-not-issued' } },
      env,
    );
    expect(response.status).toBe(401);
  });

  it('forwards a valid machine principal on tenant prefixes to Express', async () => {
    const env = await seededEnv();

    const revenue = await call('/api/flow/revenue', { headers: { Authorization: `Bearer ${TOKEN}` } }, env);
    expect(revenue.status).toBe(200);
    expect(await revenue.text()).toBe('express-stub GET /api/flow/revenue');

    const controlPlane = await call('/api/tenant/me', { headers: { Authorization: `Bearer ${TOKEN}` } }, env);
    expect(await controlPlane.text()).toBe('express-stub GET /api/tenant/me');
  });

  it('does not widen the principal bypass to non-tenant routes', async () => {
    const env = await seededEnv();

    const response = await call('/api/state', { headers: { Authorization: `Bearer ${TOKEN}` } }, env);
    expect(response.status).toBe(401);
  });

  it('fails closed when the control plane is unreachable', async () => {
    const env = makeEnv({
      DB: {
        prepare: () => {
          throw new Error('no such table: auth_principals');
        },
      },
    });

    const response = await call('/api/flow/revenue', { headers: { Authorization: `Bearer ${TOKEN}` } }, env);
    expect(response.status).toBe(401);
  });

  it('lets provider webhooks and invitation acceptance reach their own verifiers', async () => {
    const env = await seededEnv();

    const webhook = await call(
      '/api/flow/webhooks/polar',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"id":"evt-1"}' },
      env,
    );
    expect(webhook.status).toBe(503);
    expect(await webhook.json()).toMatchObject({ status: 'receipt_receiver_disabled', counted: false });

    const accept = await call(
      '/api/tenant/invitations/accept',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"token":"abc"}' },
      env,
    );
    expect(await accept.text()).toBe('express-stub POST /api/tenant/invitations/accept');
  });

  it('still redirects unauthenticated browser routes to the PIN page', async () => {
    const env = await seededEnv();

    const response = await call('/', { redirect: 'manual' }, env);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toContain('/pin');
  });
});
