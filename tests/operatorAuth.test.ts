import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getExpressApp } from '../server.ts';
import { SESSION_COOKIE_NAME, saveSessionEntry } from '../server/oauthHelpers.ts';
import { operatorAuthEnabled } from '../server/operatorAuth.ts';
import {
  clearAdminCredentials,
  createAdminCredential,
  verifyAdminBearer,
} from '../server/auth/adminCredentials.ts';

/**
 * Operator authentication (B2): mutating /api routes on Node/Vercel/Docker
 * deployments require an OAuth session or a Bearer admin credential.
 * Webhooks, /api/sales/* (own auth) and /api/auth/* stay exempt.
 */

describe('operatorAuth — enforceOperatorAuth', () => {
  let app: Express;
  let adminToken: string;

  beforeAll(async () => {
    process.env['APP_URL'] = 'http://localhost:3000';
    delete process.env['NODE_ENV'];
    delete process.env['OPERATOR_AUTH_MODE'];
    clearAdminCredentials();
    ({ token: adminToken } = createAdminCredential('test-operator', 'test-runner'));
    app = await getExpressApp();
  }, 30_000);

  afterAll(() => {
    delete process.env['OPERATOR_AUTH_MODE'];
    clearAdminCredentials();
  });

  it('is disabled by default outside production', () => {
    expect(operatorAuthEnabled()).toBe(false);
  });

  it('enforces authentication when OPERATOR_AUTH_MODE=required', async () => {
    process.env['OPERATOR_AUTH_MODE'] = 'required';
    const anon = await request(app).post('/api/leads').send({});
    expect(anon.status).toBe(401);
    expect(anon.body.error).toContain('Authentication required');

    const withToken = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    // Authenticated: the request reaches route validation (400), not the 401 wall.
    expect(withToken.status).toBe(400);
    expect(withToken.body.error).not.toContain('Authentication required');

    const badToken = await request(app)
      .post('/api/leads')
      .set('Authorization', 'Bearer pbadm_invalidtoken')
      .send({});
    expect(badToken.status).toBe(401);

    const getPasses = await request(app).get('/api/health');
    expect(getPasses.status).toBe(200);
    delete process.env['OPERATOR_AUTH_MODE'];
  }, 10_000);

  it('accepts a durable OAuth session cookie as an operator credential', async () => {
    process.env['OPERATOR_AUTH_MODE'] = 'required';
    const sid = 'test-session-cookie-1';
    saveSessionEntry(sid, 'access-token', { email: 'ops@playbeat.digital', name: 'Ops' }, []);
    try {
      const response = await request(app)
        .post('/api/leads')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${sid}`)
        .send({});
      expect(response.status).toBe(400); // reached validation
      expect(response.body.error).not.toContain('Authentication required');
    } finally {
      delete process.env['OPERATOR_AUTH_MODE'];
    }
  }, 10_000);

  it('keeps the signature-verified Polar webhook exempt from operator auth', async () => {
    process.env['OPERATOR_AUTH_MODE'] = 'required';
    process.env['POLAR_WEBHOOK_SECRET'] = 'polar-test-secret';
    try {
      // Unsigned webhook: rejected by the disabled receipt receiver (503), NOT by
      // operator auth (401) — proving the exemption.
      const response = await request(app).post('/api/polar/webhook').send({ id: 'evt_1' });
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ status: 'receipt_receiver_disabled', counted: false });
    } finally {
      delete process.env['OPERATOR_AUTH_MODE'];
      delete process.env['POLAR_WEBHOOK_SECRET'];
    }
  }, 10_000);

  it('admin credential management routes fail closed even when auth mode is off', async () => {
    const anon = await request(app).get('/api/auth/admin-credentials');
    expect(anon.status).toBe(401);

    const create = await request(app).post('/api/auth/admin-credentials').send({ label: 'should-not-mint' });
    expect(create.status).toBe(401);

    const list = await request(app)
      .get('/api/auth/admin-credentials')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.credentials.length).toBeGreaterThan(0);
  }, 10_000);

  it('mints, lists and revokes credentials with a one-time token', async () => {
    const mint = await request(app)
      .post('/api/auth/admin-credentials')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ label: 'ci-runner', ttlDays: 7 });
    expect(mint.status).toBe(201);
    expect(mint.body.token).toMatch(/^pbadm_/);
    expect(mint.body.credential.label).toBe('ci-runner');
    expect(mint.body.credential.tokenHash).toBeUndefined();

    expect(verifyAdminBearer(mint.body.token)).toBe(mint.body.credential.id);

    const revoke = await request(app)
      .delete(`/api/auth/admin-credentials/${mint.body.credential.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revoke.status).toBe(200);
    expect(verifyAdminBearer(mint.body.token)).toBeNull();

    const gone = await request(app)
      .delete(`/api/auth/admin-credentials/${mint.body.credential.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(gone.status).toBe(404);
  }, 10_000);
});
