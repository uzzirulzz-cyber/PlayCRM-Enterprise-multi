import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTenantHttp } from './httpFixture';
import { OPPORTUNITY_GATES } from '../../src/types/opportunities.ts';
import { assessOpportunity, laneFor, parseOpportunity } from '../../server/salesflow/opportunityRules.ts';
import { runOpportunityCycle, opportunityBoard } from '../../server/salesflow/opportunityStore.ts';
import { loadTenantState, saveTenantState, tenantStateMeta } from '../../server/tenant/store.ts';
import { captureLead } from '../../server/salesflow/intake.ts';
import { recordPayment } from '../../server/salesflow/payments.ts';
import { sign } from '../../server/worker/auth.ts';

const endpoint = '/api/flow/opportunities';
let fixture: Awaited<ReturnType<typeof setupTenantHttp>>;
beforeAll(async () => {
  vi.setSystemTime(new Date('2026-12-25T10:05:00Z'));
  fixture = await setupTenantHttp();
}, 120000);
afterAll(() => {
  vi.useRealTimers();
});
function candidate(id: string, pass = true) {
  const now = new Date();
  return {
    platform: 'test-marketplace',
    listingId: id,
    url: 'https://buyer.example/listing/' + id,
    title: 'Buyer fixture ' + id,
    kind: 'marketplace',
    account: 'Test authorized account',
    listingOpen: true,
    fee: 0,
    feeUnit: 'Connects',
    personnel: 'Named fixture member',
    channel: 'platform',
    deadline: new Date(+now + 2 * 86400000).toISOString().slice(0, 10),
    owner: 'Named fixture owner',
    gates: OPPORTUNITY_GATES.map((_, i) => ({
      status: pass ? 'pass' : 'unknown',
      pass,
      evidence: pass ? 'Test evidence ' + i : '',
      checkedAt: now.toISOString(),
    })),
    scope: 'Test scope',
    milestones: 'Test milestones',
    proposedPrice: 'USD 100 fixed draft only',
    nextAction: 'Owner reviews',
    nextActionDate: new Date(+now + 86400000).toISOString().slice(0, 10),
  };
}
function twenty() {
  const counts = Array(10).fill(0),
    items = [];
  for (let i = 0; counts.some((n) => n < 2); i++) {
    const id = 'posting-' + i,
      lane = laneFor('test-marketplace:' + id);
    if (counts[lane] === 2) continue;
    items.push(candidate(id, counts[lane] === 0));
    counts[lane]++;
  }
  return items;
}
describe('10-lane opportunity workflow through tenant HTTP API', () => {
  it('checks all nine gates, including unknown fee, freshness, channels, named proof and legal eligibility', () => {
    const good = parseOpportunity(candidate('rule'));
    expect(assessOpportunity(good).ready).toBe(true);
    for (const [i, field] of OPPORTUNITY_GATES.entries()) {
      const row = structuredClone(good);
      row.gates[i] = {
        status: 'fail',
        pass: false,
        evidence: 'failed fixture',
        checkedAt: new Date().toISOString(),
      };
      expect(assessOpportunity(row).gates[i]).toMatchObject({ gate: field, pass: false });
      expect(assessOpportunity(row).ready).toBe(false);
    }
    expect(assessOpportunity({ ...good, account: '' }).gates[0].pass).toBe(false);
    expect(assessOpportunity({ ...good, fee: null }).gates[1].pass).toBe(false);
    expect(assessOpportunity({ ...good, personnel: '' }).gates[3].pass).toBe(false);
    expect(assessOpportunity({ ...good, channel: 'official-rfp' }).gates[4].pass).toBe(false);
    expect(assessOpportunity({ ...good, kind: 'rfp', channel: 'platform' }).gates[4].pass).toBe(false);
    expect(assessOpportunity(good, new Date(Date.now() + 2 * 86400000)).ready).toBe(false);
    expect(assessOpportunity({ ...good, scope: '' }).ready).toBe(false);
    expect(() => parseOpportunity({ ...good, url: 'http://buyer.example' })).toThrow();
    expect(() => parseOpportunity({ ...good, url: 'https://user:secret@buyer.example' })).toThrow();
    expect(() => parseOpportunity({ ...good, kind: 'invalid' })).toThrow();
  });
  it('dry-runs 20 actual-source-shaped test fixtures, dedupes, screens 10 bounded lanes concurrently and never changes leads/deals/cash', async () => {
    const { db, tokens, bearer, alphaOrgId, betaOrgId } = fixture;
    const before = await tenantStateMeta(db, alphaOrgId),
      betaBefore = await tenantStateMeta(db, betaOrgId);
    const items = twenty(),
      admin = bearer(tokens.alphaAdmin);
    const dry = await admin.post(endpoint + '/import').send({ items, dryRun: true });
    expect(dry.body).toEqual({ provided: 20, newCandidates: 20, duplicates: 0, dryRun: true });
    expect((await admin.get(endpoint)).body.board.items).toHaveLength(0);
    expect((await admin.post(endpoint + '/import').send({ items })).status).toBe(400);
    expect(
      (
        await admin.post(endpoint + '/import').send({
          items: [...items, { url: 'invalid' }],
          dryRun: false,
          confirmation: 'IMPORT_VERIFIED_SOURCE_LISTINGS',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await bearer(tokens.alphaViewer)
          .post(endpoint + '/import')
          .send({ items, dryRun: true })
      ).status,
    ).toBe(403);
    const result = await admin
      .post(endpoint + '/import')
      .send({ items, confirmation: 'IMPORT_VERIFIED_SOURCE_LISTINGS' });
    expect(result.body).toMatchObject({ inserted: 20, duplicates: 0 });
    const dup = await admin.post(endpoint + '/import').send({
      items: [
        ...items,
        { ...items[0], listingId: 'duplicate-alias', url: items[0].url + '?utm_source=tracker#details' },
      ],
      confirmation: 'IMPORT_VERIFIED_SOURCE_LISTINGS',
    });
    expect(dup.body).toMatchObject({ inserted: 0, duplicates: 21 });
    const invalid = await admin.post(endpoint + '/screen').send({ concurrency: 11, perLane: 10 });
    expect(invalid.status).toBe(400);
    expect(
      (
        await bearer(tokens.alphaViewer)
          .post(endpoint + '/screen')
          .send({ concurrency: 10, perLane: 2 })
      ).status,
    ).toBe(403);
    const runs = await Promise.all([
      admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 2 }),
      admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 2 }),
    ]);
    expect(runs.every((x: request.Response) => x.status === 200)).toBe(true);
    expect(
      runs
        .flatMap((x: request.Response) => x.body.lanes)
        .reduce((a: number, l: { screened: number }) => a + l.screened, 0),
    ).toBe(20);
    const board = (await admin.get(endpoint)).body.board;
    expect(board.lanes).toHaveLength(10);
    expect(board.lanes.map((l: { screened: number }) => l.screened)).toEqual(Array(10).fill(2));
    expect(board.items.every((i: { stage: string }) => i.stage === 'screened')).toBe(true);
    expect(board.items.filter((i: { assessment: { ready: boolean } }) => i.assessment.ready)).toHaveLength(
      10,
    );
    expect(board.report).toMatchObject({ screened: 20, submitted: [], won: [], settled: [] });
    expect(board.report.deadlines).toHaveLength(20);
    expect(
      board.items.every((i: { assessment: { gates: unknown[] } }) => i.assessment.gates.length === 9),
    ).toBe(true);
    expect((await bearer(tokens.betaAdmin).get(endpoint)).body.board.items).toHaveLength(0);
    expect((await bearer(tokens.alphaAdmin, 'beta').get(endpoint)).status).toBe(403);
    const item = board.items[0];
    expect(
      (
        await bearer(tokens.betaAdmin)
          .patch(endpoint + '/' + item.id + '/evidence')
          .send({ version: item.version, item: item.input })
      ).status,
    ).toBe(409);
    expect(await tenantStateMeta(db, alphaOrgId)).toEqual(before);
    expect(await tenantStateMeta(db, betaOrgId)).toEqual(betaBefore);
    const retry = await admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 2 });
    expect(retry.body.lanes.reduce((a: number, l: { screened: number }) => a + l.screened, 0)).toBe(0);
  });
  it('records only an interactive human owner action with evidence; excludes unsent, pending, demo and unreceipted money', async () => {
    const { app, db, tokens, bearer, alphaOrgId } = fixture;
    const admin = bearer(tokens.alphaAdmin),
      board = (await admin.get(endpoint)).body.board;
    let item = board.items.find((i: { assessment: { ready: boolean } }) => i.assessment.ready);
    const route = endpoint + '/' + item.id + '/owner-record';
    const statusBody = (stage: string, extra: Record<string, unknown> = {}) => ({
      version: item.version,
      stage,
      evidence: 'Human evidence fixture',
      confirmation: 'OWNER_RECORDED_EVIDENCE',
      gateAttestation: 'ALL_NINE_GATES_RECHECKED_NOW',
      ...extra,
    });
    expect((await admin.post(route).send(statusBody('ready'))).status).toBe(403);
    expect((await bearer(tokens.alphaRep).post(route).send(statusBody('ready'))).status).toBe(403);
    const pin = '123456';
    vi.stubEnv('SITE_PIN', pin);
    const expiry = String(Math.floor(Date.now() / 1000) + 3600),
      cookie = 'playbeat_access=' + expiry + '.' + (await sign(expiry, pin));
    const human = (body: Record<string, unknown>) =>
      request(app).post(route).set('Cookie', cookie).send(body);
    try {
      expect((await human(statusBody('sent', { proposalId: 'fixture-proposal' }))).status).toBe(400);
      expect((await human(statusBody('ready', { evidence: '' }))).status).toBe(400);
      expect((await human(statusBody('ready', { gateAttestation: '' }))).status).toBe(400);
      vi.setSystemTime(new Date('2026-12-25T10:21:00Z'));
      expect((await human(statusBody('ready'))).status).toBe(400);
      vi.setSystemTime(new Date('2026-12-25T10:05:00Z'));
      const ready = await human(statusBody('ready'));
      expect(ready.status).toBe(200);
      item = ready.body.item;
      expect((await human(statusBody('sent'))).status).toBe(400);
      const sent = await human(statusBody('sent', { proposalId: 'fixture-proposal' }));
      expect(sent.status).toBe(200);
      item = sent.body.item;
      expect(
        (
          await admin
            .patch(endpoint + '/' + item.id + '/evidence')
            .send({ version: item.version, item: item.input })
        ).status,
      ).toBe(409);
      expect((await human(statusBody('won'))).status).toBe(400);
      expect((await admin.get(endpoint)).body.board.report.settled).toEqual([]);
      const state = await loadTenantState(db, alphaOrgId);
      const lead = captureLead(state, {
        company: 'Test buyer only',
        name: 'Test fixture',
        dealValue: 100,
        currency: 'USD',
        notes: 'opportunity:' + item.input.url + '\naward:fixture-accepted-contract',
      });
      const unrelated = captureLead(state, {
        company: 'Unrelated buyer',
        name: 'Unrelated fixture',
        dealValue: 100,
        currency: 'USD',
      });
      if (!lead.ok) throw new Error(lead.error);
      if (!unrelated.ok) throw new Error(unrelated.error);
      await saveTenantState(db, alphaOrgId, state);
      expect(
        (await human(statusBody('won', { wonRef: 'fixture-accepted-contract', dealId: unrelated.deal.id })))
          .status,
      ).toBe(400);
      const won = await human(
        statusBody('won', { wonRef: 'fixture-accepted-contract', dealId: lead.deal.id }),
      );
      expect(won.status).toBe(200);
      item = won.body.item;
      expect(item.linkedDealId).toBe(lead.deal.id);
      const pending = recordPayment(
        state,
        {
          dealId: lead.deal.id,
          amount: 100,
          currency: 'USD',
          provider: 'manual',
          status: 'pending',
          externalId: 'fixture-escrow',
          note: 'receipt:fixture-prefund',
        },
        'test',
      );
      const unrelatedPayment = recordPayment(
        state,
        {
          dealId: unrelated.deal.id,
          amount: 100,
          currency: 'USD',
          provider: 'manual',
          status: 'confirmed',
          externalId: 'fixture-unrelated',
          note: 'receipt:fixture-unrelated',
        },
        'test',
      );
      if (!pending.ok) throw new Error(pending.error);
      if (!unrelatedPayment.ok) throw new Error(unrelatedPayment.error);
      await saveTenantState(db, alphaOrgId, state);
      expect(
        (
          await human(
            statusBody('settled', {
              paymentId: pending.payment.id,
              dealId: lead.deal.id,
              receipt: 'fixture-prefund',
              ledgerReference: 'fixture-escrow',
            }),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await human(
            statusBody('settled', {
              paymentId: unrelatedPayment.payment.id,
              dealId: unrelated.deal.id,
              receipt: 'fixture-unrelated',
              ledgerReference: 'fixture-unrelated',
            }),
          )
        ).status,
      ).toBe(400);
      expect((await admin.get(endpoint)).body.board.report.settled).toEqual([]);
      const payment = recordPayment(
        state,
        {
          dealId: lead.deal.id,
          amount: 100,
          currency: 'USD',
          provider: 'manual',
          status: 'confirmed',
          externalId: 'fixture-cleared',
          note: 'receipt:fixture-attached-receipt',
        },
        'test',
      );
      if (!payment.ok) throw new Error(payment.error);
      await saveTenantState(db, alphaOrgId, state);
      const before = await tenantStateMeta(db, alphaOrgId);
      expect(
        (
          await human(
            statusBody('settled', {
              paymentId: payment.payment.id,
              receipt: '',
              ledgerReference: 'fixture-cleared',
            }),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await human(
            statusBody('settled', {
              paymentId: payment.payment.id,
              receipt: 'fixture-receipt',
              ledgerReference: 'wrong',
            }),
          )
        ).status,
      ).toBe(400);
      const settled = await human(
        statusBody('settled', {
          paymentId: payment.payment.id,
          dealId: lead.deal.id,
          receipt: 'fixture-attached-receipt',
          ledgerReference: 'fixture-cleared',
        }),
      );
      expect(settled.status).toBe(200);
      const report = (await admin.get(endpoint)).body.board.report;
      expect(report.submitted).toEqual([{ id: item.id, proposalId: 'fixture-proposal' }]);
      expect(report.won).toEqual([{ id: item.id, wonRef: 'fixture-accepted-contract' }]);
      expect(report.settled).toEqual([
        {
          id: item.id,
          settlement: expect.objectContaining({
            paymentId: payment.payment.id,
            currency: 'USD',
            amount: 100,
            receipt: 'fixture-attached-receipt',
          }),
        },
      ]);
      expect(await tenantStateMeta(db, alphaOrgId)).toEqual(before);
    } finally {
      vi.unstubAllEnvs();
    }
  });
  it('does not repeat unchanged blocked screening in later cycles; reports actual blocker immediately', async () => {
    const { db, alphaOrgId } = fixture;
    const before = await opportunityBoard(db, alphaOrgId, await loadTenantState(db, alphaOrgId));
    const blocked = before.items.filter((i) => i.stage === 'screened' && i.assessment && !i.assessment.ready);
    const later = new Date(Date.now() + 2 * 3600000);
    await runOpportunityCycle(db, alphaOrgId, 10, 10, later);
    const board = await opportunityBoard(db, alphaOrgId, await loadTenantState(db, alphaOrgId), later);
    for (const row of blocked) {
      const after = board.items.find((i) => i.id === row.id)!;
      expect(after.version).toBe(row.version);
      expect(after.stalledCycles).toBe(row.stalledCycles);
    }
    expect(board.report.stalled.length).toBeGreaterThan(0);
    expect(board.report.stalled.every((i) => i.owner && i.blocker && i.cycles >= 1)).toBe(true);
  });
  it('ingests only fresh source-observed listings; dedupes unchanged, refreshes observed facts without overwriting human draft, and queues gate-cleared preparation', async () => {
    const { tokens, bearer, db, betaOrgId } = fixture;
    const admin = bearer(tokens.betaAdmin),
      now = new Date();
    const before = await tenantStateMeta(db, betaOrgId);
    const raw = {
      ...candidate('fresh-current'),
      scope: '',
      milestones: '',
      proposedPrice: '',
      sourceObservation: {
        sourceKind: 'authorized-platform-feed',
        authorizationRef: 'owner-authorized test feed',
        evidenceRef: 'official public posting snapshot fixture',
        observedAt: now.toISOString(),
        expiresAt: new Date(+now + 3600000).toISOString(),
      },
    };
    const intake = async (items: unknown[], dryRun = false) =>
      admin
        .post(endpoint + '/source-intake')
        .send({ items, dryRun, confirmation: 'IMPORT_VERIFIED_SOURCE_LISTINGS' });
    expect((await intake([candidate('unproven')])).status).toBe(400);
    expect(
      (
        await intake([
          { ...raw, sourceObservation: { ...raw.sourceObservation, sourceKind: 'official-rfp' } },
        ])
      ).status,
    ).toBe(400);
    expect(
      (
        await intake([
          {
            ...raw,
            sourceObservation: {
              ...raw.sourceObservation,
              observedAt: new Date(+now - 86400001).toISOString(),
            },
          },
        ])
      ).status,
    ).toBe(400);
    expect((await intake([raw], true)).body.newCandidates).toBe(1);
    expect((await admin.get(endpoint)).body.board.items).toHaveLength(0);
    expect((await intake([raw])).body).toMatchObject({ inserted: 1, refreshed: 0 });
    expect((await intake([raw])).body).toMatchObject({ inserted: 0, refreshed: 0, duplicates: 1 });
    await admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 5 });
    let board = (await admin.get(endpoint)).body.board;
    expect(board.report.draftQueue).toHaveLength(1);
    expect(board.report.draftQueue[0].action).toBe('prepare_draft');
    let row = board.items[0];
    await admin.patch(endpoint + '/' + row.id + '/evidence').send({ version: row.version, item: row.input });
    expect((await admin.get(endpoint)).body.board.items[0].version).toBe(row.version);
    expect(
      (
        await admin.patch(endpoint + '/' + row.id + '/evidence').send({
          version: row.version,
          item: {
            ...row.input,
            sourceObservation: { ...row.input.sourceObservation, evidenceRef: 'untrusted overwrite' },
          },
        })
      ).status,
    ).toBe(409);
    const revised = {
      ...row.input,
      scope: 'Verified draft scope',
      milestones: 'Verified milestone draft',
      proposedPrice: 'USD 100 draft',
    };
    expect(
      (await admin.patch(endpoint + '/' + row.id + '/evidence').send({ version: row.version, item: revised }))
        .status,
    ).toBe(200);
    await admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 5 });
    board = (await admin.get(endpoint)).body.board;
    row = board.items[0];
    expect(board.report.draftQueue[0].action).toBe('owner_review');
    expect(row.stage).toBe('screened');
    expect(board.report.submitted).toEqual([]);
    vi.setSystemTime(new Date(+now + 60000));
    try {
      const r = {
        ...raw,
        title: 'Updated legitimate buyer request',
        sourceObservation: {
          ...raw.sourceObservation,
          evidenceRef: 'changed listing evidence',
          observedAt: new Date().toISOString(),
        },
      };
      expect((await intake([r])).body).toMatchObject({ inserted: 0, refreshed: 1 });
      board = (await admin.get(endpoint)).body.board;
      expect(board.items[0].input.scope).toBe('Verified draft scope');
      expect(board.items[0].assessment).toBeNull();
      await admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 5 });
      expect((await admin.get(endpoint)).body.board.report.draftQueue).toHaveLength(1);
      vi.setSystemTime(new Date(+now + 120000));
      const closing = {
        ...r,
        listingOpen: false,
        sourceObservation: {
          ...r.sourceObservation,
          observedAt: new Date().toISOString(),
          evidenceRef: 'official closed posting snapshot',
        },
      };
      expect(
        (
          await intake([
            { ...closing, listingId: 'never-existing', url: 'https://buyer.example/listing/never-existing' },
          ])
        ).status,
      ).toBe(400);
      expect((await intake([closing])).body).toMatchObject({ refreshed: 1 });
      await admin.post(endpoint + '/screen').send({ concurrency: 10, perLane: 5 });
      const closed = (await admin.get(endpoint)).body.board;
      expect(closed.report.draftQueue).toHaveLength(0);
      expect(closed.items[0].assessment.blocker).toContain('closed');
    } finally {
      vi.setSystemTime(now);
    }
    const expired = new Date(+now + 7200000);
    const expiredBoard = await opportunityBoard(db, betaOrgId, await loadTenantState(db, betaOrgId), expired);
    expect(expiredBoard.report.draftQueue).toHaveLength(0);
    expect(await tenantStateMeta(db, betaOrgId)).toEqual(before);
  });
});
