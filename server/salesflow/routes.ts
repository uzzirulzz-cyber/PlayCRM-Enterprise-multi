// server/salesflow/routes.ts — tenant-scoped operator API for the lead-to-revenue
// workflow. Mounted under /api/flow/* (not /api/sales/*, which is exempt from operator
// auth because it carries its own Bearer check).
//
// Every route resolves an authenticated principal, derives the organization from that
// principal's membership (never from client input alone), checks one RBAC permission,
// loads only that organization's state document, and records authorization-relevant
// actions in the audit trail.

import type { Express } from 'express';
import { buildCrmPipeline } from '../../src/lib/crmPipeline.ts';
import { buildReport } from '../salesagent/report.ts';
import type { RouteContext } from '../routes/context.ts';
import { requirePermission } from '../tenant/context.ts';
import { dashboardMetrics } from './dashboardMetrics.ts';
import { recordAudit } from '../tenant/audit.ts';
import { recordFunnelEvent, sanitizeFunnelPayload } from './analytics.ts';
import { registerAdRevenueRoutes } from './adRoutes.ts';
import { createSalesFlowRunner, flowBody as bodyOf } from './routeExecution.ts';
import { autoAssign, describeAssignmentRules } from './assignment.ts';
import { seedDemoPipeline } from './demo.ts';
import { captureLead, importLeads, recordOptOut } from './intake.ts';
import { findDeal, findLead } from './lookup.ts';
import { buildLegacyRecovery, mayReadLegacyRecovery } from './legacyRecovery.ts';
import { reconcileLegacySalesLeads } from './legacyImport.ts';
import { dealNetCollected } from './payments.ts';
import { revenueSummary } from './revenue.ts';
import { scoreLeadRules, stageForScore } from './scoring.ts';
import { dayOf, flow } from './state.ts';
import {
  assignDeal,
  buildRepQueue,
  changeDealStage,
  changeDealTerms,
  setNextAction,
  upsertRep,
} from './workflow.ts';
import { actorOf, errorStatus, idOf } from './routeHelpers.ts';
import { registerPaymentRoutes } from './paymentRoutes.ts';
import { registerOpportunityRoutes } from './opportunityRoutes.ts';
import { registerApprovalRoutes } from './approvalRoutes.ts';
export { errorStatus } from './routeHelpers.ts';
export { recordProviderEvent, markProviderEvent, type LedgerResult } from './providerLedger.ts';
export function registerSalesFlowRoutes(app: Express, ctx: RouteContext): void {
  const run = createSalesFlowRunner(ctx);
  registerOpportunityRoutes(app, ctx);

  // ---- Rep queue dashboard ---------------------------------------------------
  app.get('/api/flow/queue', async (req, res) =>
    run(req, res, 'leads.read', async (state, { principal }) => {
      const repId = typeof req.query.repId === 'string' && req.query.repId ? req.query.repId : undefined;
      const horizon = Number(req.query.horizonDays);
      // The global legacy source has no tenant attribution. Only the default PIN workspace owner may reconcile it.
      const legacyRecovery = mayReadLegacyRecovery(principal)
        ? buildLegacyRecovery(await ctx.fetchEcosystemCached().catch(() => null))
        : undefined;
      return {
        body: {
          queue: buildRepQueue(state, {
            repId,
            horizonDays: Number.isFinite(horizon) && horizon > 0 ? Math.min(90, horizon) : undefined,
          }),
          reps: flow(state).reps,
          legacyRecovery,
        },
      };
    }),
  );

  app.post('/api/flow/legacy-reconcile', async (req, res) =>
    run(
      req,
      res,
      'leads.import',
      async (state, { principal }) => {
        if (!mayReadLegacyRecovery(principal)) {
          return {
            status: 403,
            body: { error: 'Legacy reconciliation is restricted to the default workspace owner.' },
          };
        }
        if (bodyOf(req).confirmation !== 'RECONCILE_HISTORICAL_LEADS') {
          return { status: 400, body: { error: 'Explicit reconciliation confirmation required.' } };
        }
        const result = reconcileLegacySalesLeads(
          state,
          await ctx.fetchEcosystemCached(true).catch(() => null),
        );
        if (result.status === 'unavailable') {
          return {
            status: 503,
            body: { error: 'Complete source snapshot unavailable; no records changed.' },
          };
        }
        return { body: result };
      },
      {
        write: true,
        optimisticWrite: true,
        audit: { action: 'legacy.leads_reconciled', targetType: 'tenant_state' },
      },
    ),
  );

  app.get('/api/flow/reps', async (req, res) =>
    run(req, res, 'leads.read', (state) => ({ body: { reps: flow(state).reps } })),
  );

  app.post('/api/flow/reps', async (req, res) =>
    run(
      req,
      res,
      'leads.assign',
      (state) => {
        const result = upsertRep(state, req.body, actorOf(req.body));
        if (!result.ok) return { status: 400, body: { error: result.error } };
        return { status: 201, body: { rep: result.value } };
      },
      { write: true, audit: { action: 'rep.updated', targetType: 'rep' } },
    ),
  );

  // ---- Lead intake ------------------------------------------------------------
  app.post('/api/flow/leads/capture', async (req, res) =>
    run(
      req,
      res,
      'leads.create',
      async (state, helpers) => {
        const result = captureLead(state, req.body, actorOf(req.body));
        if (!result.ok) return { status: 400, body: { error: result.error } };
        await recordAudit(helpers.db, {
          orgId: helpers.principal.orgId,
          actorId: helpers.principal.userId,
          actorRole: helpers.principal.role,
          action: result.outcome === 'created' ? 'lead.captured' : 'lead.deduplicated',
          targetType: 'lead',
          targetId: result.lead.id,
          outcome: 'success',
          detail: { record: result.outcome },
        });
        return {
          status: result.outcome === 'created' ? 201 : 200,
          body: {
            outcome: result.outcome,
            leadId: result.lead.id,
            dealId: result.deal.id,
            firstTouchPreserved: result.firstTouchPreserved,
            score: { total: result.score.total, tier: result.score.tier, method: result.score.method },
            signals: result.score.signals,
            warnings: result.warnings,
          },
        };
      },
      { write: true },
    ),
  );

  app.post('/api/flow/leads/import', async (req, res) =>
    run(
      req,
      res,
      'leads.import',
      (state) => {
        const body = bodyOf(req);
        if (!Array.isArray(body.items) || !body.items.length) {
          return { status: 400, body: { error: 'items must be a non-empty array.' } };
        }
        if (body.items.length > 500)
          return { status: 400, body: { error: 'Imports are capped at 500 rows per request.' } };
        return {
          body: importLeads(
            state,
            body.items,
            {
              requireConsent: Boolean(body.requireConsent),
              source: typeof body.source === 'string' ? body.source.slice(0, 60) : undefined,
              demo: Boolean(body.demo),
            },
            actorOf(body),
          ),
        };
      },
      { write: true, audit: { action: 'lead.imported', targetType: 'lead' } },
    ),
  );

  app.post('/api/flow/leads/:id/score', async (req, res) =>
    run(
      req,
      res,
      'leads.score',
      (state) => {
        const lead = findLead(state, idOf(req.params.id));
        if (!lead) return { status: 404, body: { error: 'Lead not found.' } };
        const score = scoreLeadRules(lead);
        lead.score = score.total;
        lead.scoreSignals = score.signals;
        lead.scoreTier = score.tier;
        lead.scoreMethod = score.method;
        if (req.query.applyStage === 'true') lead.stage = stageForScore(score.total);
        return { body: score };
      },
      { write: true },
    ),
  );

  app.post('/api/flow/leads/:id/opt-out', async (req, res) =>
    run(
      req,
      res,
      'leads.optout',
      (state) => {
        const body = bodyOf(req);
        const result = recordOptOut(state, idOf(req.params.id), String(body.reason || ''), actorOf(body));
        if (!result.ok) return { status: 404, body: { error: result.error } };
        return { body: { ok: true, leadId: idOf(req.params.id), optOut: true } };
      },
      { write: true, audit: { action: 'lead.opt_out', targetType: 'lead', targetId: String(req.params.id) } },
    ),
  );

  // ---- Deals -------------------------------------------------------------------
  // The legacy /api/state document is not the tenant workflow store. Read the board
  // through the same organization-scoped RBAC runner as Revenue Flow.
  app.get('/api/flow/crm-pipeline', async (req, res) =>
    run(req, res, 'deals.read', (state) => ({ body: { cards: buildCrmPipeline(state) } })),
  );

  app.get('/api/flow/deals/:id', async (req, res) =>
    run(req, res, 'deals.read', (state) => {
      const deal = findDeal(state, idOf(req.params.id));
      if (!deal) return { status: 404, body: { error: 'Deal not found.' } };
      const store = flow(state);
      return {
        body: {
          deal,
          lead: findLead(state, deal.leadId),
          quotes: store.flowQuotes.filter((quote) => quote.dealId === deal.id),
          payments: store.flowPayments.filter((payment) => payment.dealId === deal.id),
          refunds: store.flowRefunds.filter((refund) => refund.dealId === deal.id),
          netCollected: dealNetCollected(state, deal.id),
          drafts: store.outreachDrafts.filter(
            (draft) => draft.dealId === deal.id || draft.leadId === deal.leadId,
          ),
        },
      };
    }),
  );

  app.post('/api/flow/deals/:id/assign', async (req, res) =>
    run(
      req,
      res,
      'leads.assign',
      (state) => {
        const body = bodyOf(req);
        const repId = typeof body.repId === 'string' ? body.repId.trim() : '';
        if (body.auto === true) {
          const auto = autoAssign(state, idOf(req.params.id), actorOf(body));
          if (!auto.ok) return { status: errorStatus(auto.error), body: { error: auto.error } };
          return {
            body: { deal: auto.deal, mode: 'auto', rep: auto.rep, load: auto.load, reason: auto.reason },
          };
        }
        if (!repId) return { status: 400, body: { error: 'repId is required (or send auto:true).' } };
        const result = assignDeal(state, idOf(req.params.id), repId, actorOf(body));
        if (!result.ok) return { status: errorStatus(result.error), body: { error: result.error } };
        return { body: { deal: result.value, mode: 'manual' } };
      },
      {
        write: true,
        audit: { action: 'deal.assigned', targetType: 'deal', targetId: String(req.params.id) },
      },
    ),
  );

  app.post('/api/flow/deals/:id/next-action', async (req, res) =>
    run(
      req,
      res,
      'deals.update',
      (state) => {
        const result = setNextAction(state, idOf(req.params.id), req.body, actorOf(req.body));
        if (!result.ok) return { status: 400, body: { error: result.error } };
        return { body: { deal: result.value } };
      },
      { write: true },
    ),
  );

  app.post('/api/flow/deals/:id/stage', async (req, res) =>
    run(
      req,
      res,
      'deals.update',
      (state) => {
        const result = changeDealStage(state, idOf(req.params.id), req.body, actorOf(req.body));
        if (!result.ok) return { status: errorStatus(result.error), body: { error: result.error } };
        return { body: { deal: result.value } };
      },
      {
        write: true,
        audit: { action: 'deal.stage_changed', targetType: 'deal', targetId: String(req.params.id) },
      },
    ),
  );

  app.patch('/api/flow/deals/:id/terms', async (req, res) =>
    run(
      req,
      res,
      'deals.terms.approve',
      (state) => {
        const result = changeDealTerms(state, idOf(req.params.id), req.body, actorOf(req.body));
        if (!result.ok) return { status: errorStatus(result.error), body: { error: result.error } };
        return { body: { deal: result.value } };
      },
      {
        write: true,
        audit: { action: 'deal.terms_approved', targetType: 'deal', targetId: String(req.params.id) },
      },
    ),
  );

  registerApprovalRoutes(app, ctx);
  registerPaymentRoutes(app, ctx);
  app.get('/api/flow/assignment/rules', async (req, res) =>
    run(req, res, 'leads.read', (state) => ({ body: describeAssignmentRules(state) })),
  );

  app.get('/api/flow/dashboard-metrics', async (req, res) =>
    run(req, res, 'revenue.read', async (state, { db, principal }) => {
      for (const permission of ['deals.read', 'leads.read'] as const) {
        const guard = await requirePermission(db, principal, permission);
        if (!guard.ok) return { status: guard.status, body: { error: guard.error, code: guard.code } };
      }
      return { body: { metrics: dashboardMetrics(state) } };
    }),
  );

  // ---- Revenue reporting -----------------------------------------------------------
  app.get('/api/flow/revenue', async (req, res) =>
    run(req, res, 'revenue.read', (state) => {
      const text = (key: string) =>
        typeof req.query[key] === 'string' && req.query[key] ? String(req.query[key]) : undefined;
      return {
        body: revenueSummary(state, {
          from: text('from'),
          to: text('to'),
          source: text('source'),
          repId: text('repId'),
          // Production metrics exclude synthetic activity unless it is explicitly requested.
          includeDemo: text('includeDemo') === 'true',
        }),
      };
    }),
  );

  // ---- Aggregate funnel analytics -------------------------------------------------
  app.post('/api/flow/analytics/events', async (req, res) =>
    run(
      req,
      res,
      null,
      (state) => {
        const sanitized = sanitizeFunnelPayload(req.body);
        if (!sanitized.ok)
          return { status: 400, body: { error: sanitized.error, droppedKeys: sanitized.dropped } };
        const stored = recordFunnelEvent(state, sanitized.data);
        return {
          status: 201,
          body: { eventId: stored.id, event: stored.event, droppedKeys: sanitized.dropped },
        };
      },
      { write: true },
    ),
  );

  registerAdRevenueRoutes(app, run);

  // ---- Existing sales-agent reuse --------------------------------------------------
  app.get('/api/flow/agent-report', async (req, res) =>
    run(req, res, 'revenue.read', async () => {
      const env = ctx.salesEnv;
      if (!env?.DB) {
        return {
          body: {
            status: 'unavailable',
            reason: 'The AI sales-agent rail runs on D1 bindings; this runtime has no D1 attached.',
            fallback: 'Use GET /api/flow/revenue for CRM-side reporting.',
          },
        };
      }
      const date = typeof req.query.date === 'string' ? req.query.date : undefined;
      const report = await buildReport(env, date || dayOf());
      return { body: { status: 'ok', markdown: report.markdown, data: report.data } };
    }),
  );

  // ---- Synthetic demo data ----------------------------------------------------------
  app.post('/api/flow/demo/seed', async (req, res) =>
    run(
      req,
      res,
      'demo.seed',
      (state) => {
        const body = bodyOf(req);
        const seeded = seedDemoPipeline(state, {
          reps: Number(body.reps) || 2,
          leadsPerRep: Number(body.leadsPerRep) || 3,
          includePayment: body.includePayment !== false,
        });
        return {
          body: {
            ...seeded,
            note: 'Seeded rows are labelled demo:true and are excluded from production metrics unless includeDemo=true.',
          },
        };
      },
      { write: true, audit: { action: 'demo.seeded', targetType: 'tenant_state' } },
    ),
  );
}
