import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createOrg } from '../../server/tenant/identity.ts';
import { ensureTenantState, tenantStateMeta } from '../../server/tenant/store.ts';
import { listAudit } from '../../server/tenant/audit.ts';
import { setupTenantHttp, leadPayload } from './httpFixture';
let fixture: Awaited<ReturnType<typeof setupTenantHttp>>;
beforeAll(async () => {
  fixture = await setupTenantHttp();
}, 120_000);
describe('organization isolation', () => {
  it('initializes a tenant exactly once across simultaneous first requests', async () => {
    const { db } = fixture;
    const org = await createOrg(db, { name: 'Concurrent setup', slug: 'parallel-init' });
    const attempts = await Promise.all(Array.from({ length: 4 }, () => ensureTenantState(db, org.id)));
    expect(attempts.filter((result) => result.created)).toHaveLength(1);
    expect(attempts.map((result) => result.version)).toEqual([1, 1, 1, 1]);
  });

  it('audits a rejected approval as failed without advancing the workspace version', async () => {
    const { db, tokens, bearer, alphaOrgId, betaOrgId } = fixture;
    const before = await tenantStateMeta(db, alphaOrgId);
    expect(before).not.toBeNull();
    const response = await bearer(tokens.alphaManager)
      .post('/api/flow/quotes/999999/approve')
      .send({ approvalRef: 'review-999999' });
    expect(response.status).toBe(404);
    expect(await tenantStateMeta(db, alphaOrgId)).toEqual(before);
    const events = await listAudit(db, alphaOrgId, { action: 'quote.approved' });
    expect(events.filter((event) => event.target_id === '999999')).toEqual([
      expect.objectContaining({ actor_role: 'manager', outcome: 'failed' }),
    ]);
    expect(await listAudit(db, betaOrgId, { action: 'quote.approved' })).toEqual([]);
  });

  it('resolves the caller to exactly one organization and its role', async () => {
    const { tokens, bearer, alphaOrgId, betaOrgId } = fixture;
    const me = await bearer(tokens.alphaAdmin).get('/api/tenant/me');
    expect(me.status).toBe(200);
    expect(me.body.principal).toMatchObject({
      orgId: alphaOrgId,
      orgSlug: 'default',
      role: 'admin',
      via: 'bearer',
    });
    expect(me.body.principal.permissions).toContain('members.invite');

    const betaMe = await bearer(tokens.betaAdmin).get('/api/tenant/me');
    expect(betaMe.body.principal).toMatchObject({ orgId: betaOrgId, orgSlug: 'beta', role: 'admin' });

    const orgs = await bearer(tokens.betaAdmin).get('/api/tenant/orgs');
    expect(orgs.body.orgs.map((row: { slug: string }) => row.slug)).toEqual(['beta']);
  });

  it('reads the canonical CRM board only for the authorized tenant, preserving unpriced deals', async () => {
    const { db, tokens, bearer, alphaOrgId, betaOrgId } = fixture;
    const alpha = await bearer(tokens.alphaAdmin)
      .post('/api/flow/leads/capture')
      .send(
        leadPayload('unpriced-crm-board@alpha.example', {
          company: 'Unpriced Alpha buyer',
          dealValue: 0,
          source: 'public-rfp',
        }),
      );
    const beta = await bearer(tokens.betaAdmin)
      .post('/api/flow/leads/capture')
      .send(
        leadPayload('crm-board@beta.example', {
          company: 'Beta buyer',
          dealValue: 12345,
          source: 'other-tenant',
        }),
      );
    expect(alpha.status).toBe(201);
    expect(beta.status).toBe(201);
    const stateBefore = await tenantStateMeta(db, alphaOrgId);
    const betaBefore = await tenantStateMeta(db, betaOrgId);
    const alphaDashboard = await bearer(tokens.alphaAdmin).get('/api/flow/dashboard-metrics');
    const betaDashboard = await bearer(tokens.betaAdmin).get('/api/flow/dashboard-metrics');
    expect(alphaDashboard.status).toBe(200);
    expect(betaDashboard.status).toBe(200);
    expect(alphaDashboard.body.metrics.currencies).toContainEqual({
      currency: 'USD',
      pipelineEstimate: 0,
      confirmedGross: 0,
      confirmedNet: 0,
    });
    expect(betaDashboard.body.metrics.currencies).toContainEqual({
      currency: 'USD',
      pipelineEstimate: 12345,
      confirmedGross: 0,
      confirmedNet: 0,
    });
    vi.stubEnv('OPERATOR_AUTH_MODE', 'required');
    try {
      expect((await request(fixture.app).get('/api/flow/dashboard-metrics')).status).toBe(401);
    } finally {
      vi.unstubAllEnvs();
    }
    const alphaBoard = await bearer(tokens.alphaAdmin).get('/api/flow/crm-pipeline');
    const betaBoard = await bearer(tokens.betaAdmin).get('/api/flow/crm-pipeline');
    expect(alphaBoard.status).toBe(200);
    expect(betaBoard.status).toBe(200);
    expect(alphaBoard.body.cards).toContainEqual(
      expect.objectContaining({
        dealId: alpha.body.dealId,
        leadId: alpha.body.leadId,
        company: 'Unpriced Alpha buyer',
        pipelineValue: 0,
        stage: 'prospecting',
      }),
    );
    expect(alphaBoard.body.cards.some((row: { company: string }) => row.company === 'Beta buyer')).toBe(
      false,
    );
    expect(betaBoard.body.cards).toContainEqual(
      expect.objectContaining({ company: 'Beta buyer', pipelineValue: 12345 }),
    );
    expect(
      betaBoard.body.cards.some((row: { company: string }) => row.company === 'Unpriced Alpha buyer'),
    ).toBe(false);
    expect((await bearer(tokens.alphaAdmin, 'beta').get('/api/flow/crm-pipeline')).status).toBe(403);
    expect(await tenantStateMeta(db, alphaOrgId)).toEqual(stateBefore);
    expect(await tenantStateMeta(db, betaOrgId)).toEqual(betaBefore);
  });

  it('rejects a client-chosen organization the caller does not belong to', async () => {
    const { db, tokens, bearer, alphaOrgId, betaOrgId } = fixture;
    const denied = await bearer(tokens.alphaAdmin, 'beta').get('/api/tenant/members');
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('tenant_denied');

    const events = await listAudit(db, alphaOrgId, { action: 'tenant.denied' });
    expect(events.length).toBe(0); // recorded without an org context, not against the victim org
    const targetOrg = await listAudit(db, betaOrgId, { action: 'tenant.denied' });
    expect(targetOrg.length).toBe(0);
  });

  it('refuses unknown bearer credentials', async () => {
    const { app } = fixture;
    const bad = await request(app).get('/api/flow/revenue').set('Authorization', 'Bearer tok-does-not-exist');
    expect(bad.status).toBe(401);
  });
});
describe('tenant administration', () => {
  it('invites over HTTP and the accepted user can act inside that organization', async () => {
    const { app, tokens, bearer, alphaOrgId } = fixture;
    const invite = await bearer(tokens.alphaAdmin)
      .post('/api/tenant/invitations')
      .send({ email: 'hired@a.example', role: 'manager', ttlDays: 3 });
    expect(invite.status).toBe(201);
    expect(invite.body.token).toBeTruthy();

    const accepted = await request(app)
      .post('/api/tenant/invitations/accept')
      .send({ token: invite.body.token, email: 'hired@a.example', displayName: 'Hired Manager' });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ ok: true, orgId: alphaOrgId, role: 'manager' });

    const members = await bearer(tokens.alphaAdmin).get('/api/tenant/members');
    expect(members.body.members.some((row: { email: string }) => row.email === 'hired@a.example')).toBe(true);

    const list = await bearer(tokens.alphaAdmin).get('/api/tenant/invitations');
    expect(list.status).toBe(200);
    const revoke = await bearer(tokens.alphaAdmin).delete(
      `/api/tenant/invitations/${list.body.invitations[0].id}`,
    );
    expect(revoke.status).toBe(200);
  });

  it('lets admins manage membership and provision new organizations', async () => {
    const { db, tokens, bearer, alphaOrgId, betaOrgId } = fixture;
    const members = await bearer(tokens.alphaAdmin).get('/api/tenant/members');
    const viewer = members.body.members.find((row: { email: string }) => row.email === 'viewer@a.example');
    expect(viewer).toBeTruthy();

    const promoted = await bearer(tokens.alphaAdmin)
      .patch(`/api/tenant/members/${viewer.id}`)
      .send({ role: 'finance' });
    expect(promoted.status).toBe(200);

    // The promotion is real: the same identity now reads back as finance, and still
    // cannot approve a pricing commitment.
    const afterPromotion = await bearer(tokens.alphaAdmin).get('/api/tenant/members');
    expect(
      afterPromotion.body.members.find((row: { email: string }) => row.email === 'viewer@a.example').role,
    ).toBe('finance');
    const approveAttempt = await bearer(tokens.alphaViewer)
      .post('/api/flow/quotes/1/approve')
      .send({ approvalRef: 'NOT-ALLOWED' });
    expect(approveAttempt.status).toBe(403);

    const badRole = await bearer(tokens.alphaAdmin)
      .patch(`/api/tenant/members/${viewer.id}`)
      .send({ role: 'wizard' });
    expect(badRole.status).toBe(400);

    const removed = await bearer(tokens.alphaAdmin).delete(`/api/tenant/members/${viewer.id}`);
    expect(removed.status).toBe(200);
    const removals = await listAudit(db, alphaOrgId, { action: 'member.removed' });
    expect(removals).toContainEqual(
      expect.objectContaining({ actor_role: 'admin', target_id: String(viewer.id), outcome: 'success' }),
    );
    expect(await listAudit(db, betaOrgId, { action: 'member.removed' })).toEqual([]);
    // Once removed, the principal resolves but has no organization to act in.
    const afterRemoval = await bearer(tokens.alphaViewer).get('/api/flow/revenue');
    expect(afterRemoval.status).toBe(403);
    const selfRemove = await bearer(tokens.alphaAdmin).delete(`/api/tenant/members/${viewer.id}`);
    expect(selfRemove.status).toBe(404);

    const newOrg = await bearer(tokens.alphaAdmin)
      .post('/api/tenant/orgs')
      .send({ name: 'Gamma Works', baseCurrency: 'SGD' });
    expect(newOrg.status).toBe(201);
    expect(newOrg.body.role).toBe('owner');
    const dupOrg = await bearer(tokens.alphaAdmin).post('/api/tenant/orgs').send({});
    expect(dupOrg.status).toBe(400);

    const exports = ['deals', 'quotes', 'payments', 'revenue'];
    for (const kind of exports) {
      const res = await bearer(tokens.alphaAdmin)
        .post(`/api/tenant/exports/${kind}`)
        .send({ format: 'json' });
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.rows)).toBe(true);
    }
  });

  it('requires a real credential once operator auth is enforced', async () => {
    const { app, tokens, bearer } = fixture;
    vi.stubEnv('OPERATOR_AUTH_MODE', 'required');
    try {
      const anonymous = await request(app).get('/api/flow/revenue');
      expect(anonymous.status).toBe(401);

      const withToken = await bearer(tokens.alphaAdmin).get('/api/flow/revenue');
      expect(withToken.status).toBe(200);
      expect(withToken.body.principal).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
