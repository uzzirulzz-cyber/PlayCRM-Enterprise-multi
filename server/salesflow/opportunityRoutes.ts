import type { Express } from 'express';
import type { RouteContext } from '../routes/context.ts';
import { createSalesFlowRunner, flowBody } from './routeExecution.ts';
import { parseOpportunity, validateFreshSource } from './opportunityRules.ts';
import {
  intakeOpportunity,
  interactiveOwner,
  opportunityBoard,
  ownerTransition,
  reviseOpportunity,
  refreshSourceObservation,
  runOpportunityCycle,
} from './opportunityStore.ts';

export function registerOpportunityRoutes(app: Express, ctx: RouteContext) {
  const run = createSalesFlowRunner(ctx);
  app.get('/api/flow/opportunities', async (req, res) =>
    run(req, res, 'leads.read', async (state, { db, principal }) => ({
      body: {
        board: await opportunityBoard(db, principal.orgId, state),
        ownerCanRecord: interactiveOwner(principal),
      },
    })),
  );
  app.post(['/api/flow/opportunities/import', '/api/flow/opportunities/source-intake'], async (req, res) =>
    run(
      req,
      res,
      'leads.create',
      async (_state, { db, principal }) => {
        const raw = flowBody(req),
          rows = raw.items;
        if (!Array.isArray(rows) || rows.length < 1 || rows.length > 50)
          return { status: 400, body: { error: 'Provide 1–50 real buyer listings.' } };
        if (raw.dryRun !== true && raw.confirmation !== 'IMPORT_VERIFIED_SOURCE_LISTINGS')
          return {
            status: 400,
            body: { error: 'Explicit import confirmation required; dry-run is available.' },
          };
        let items;
        try {
          items = rows.map(parseOpportunity);
          for (const item of items)
            if (req.path.endsWith('/source-intake') || item.sourceObservation)
              validateFreshSource(item, new Date(), req.path.endsWith('/source-intake'));
        } catch (err) {
          return { status: 400, body: { error: (err as Error).message } };
        }
        // Validate the entire request first; no partial writes due to malformed items.
        const existing = (
          await db
            .prepare('SELECT platform,listing_id,canonical_url FROM crm_opportunities WHERE org_id=?')
            .bind(principal.orgId)
            .all<{ platform: string; listing_id: string; canonical_url: string }>()
        ).results;
        if (
          req.path.endsWith('/source-intake') &&
          items.some(
            (i) =>
              i.listingOpen === false &&
              !existing.some(
                (e) => e.platform === i.platform && e.listing_id === i.listingId && e.canonical_url === i.url,
              ),
          )
        )
          return {
            status: 400,
            body: {
              error: 'A closed-source observation may update only an existing exact listing identity.',
            },
          };
        const keys = new Set(existing.map((r) => r.platform + '\u0000' + r.listing_id)),
          urls = new Set(existing.map((r) => r.canonical_url));
        const unique = items.filter((i) => {
          const key = i.platform + '\u0000' + i.listingId;
          if (keys.has(key) || urls.has(i.url)) return false;
          keys.add(key);
          urls.add(i.url);
          return true;
        });
        if (raw.dryRun === true)
          return {
            body: {
              provided: items.length,
              newCandidates: unique.length,
              duplicates: items.length - unique.length,
              dryRun: true,
            },
          };
        if (req.path.endsWith('/source-intake')) {
          // Repeated observations may refresh source metadata only, never the existing human gates.
          let inserted = 0,
            refreshed = 0;
          const batchKeys = new Set<string>(),
            batchUrls = new Set<string>();
          for (const item of items) {
            const key = item.platform + '\u0000' + item.listingId;
            if (batchKeys.has(key) || batchUrls.has(item.url)) continue;
            batchKeys.add(key);
            batchUrls.add(item.url);
            const result = await intakeOpportunity(db, principal.orgId, item);
            if (!result.duplicate) inserted++;
            else if (await refreshSourceObservation(db, principal.orgId, result.item, item)) refreshed++;
          }
          return {
            body: {
              provided: items.length,
              inserted,
              refreshed,
              duplicates: items.length - inserted - refreshed,
              dryRun: false,
            },
          };
        }
        let inserted = 0;
        for (const item of unique) {
          const result = await intakeOpportunity(db, principal.orgId, item);
          if (!result.duplicate) inserted++;
        }
        return {
          body: { provided: items.length, inserted, duplicates: items.length - inserted, dryRun: false },
        };
      },
      { audit: { action: 'opportunity.import_checked', targetType: 'crm_opportunities' } },
    ),
  );
  app.patch('/api/flow/opportunities/:id/evidence', async (req, res) =>
    run(
      req,
      res,
      'leads.score',
      async (_state, { db, principal }) => {
        const body = flowBody(req);
        try {
          const item = parseOpportunity(body.item);
          if (!Number.isInteger(body.version))
            return { status: 400, body: { error: 'Current version required.' } };
          const ok = await reviseOpportunity(
            db,
            principal.orgId,
            String(req.params.id),
            Number(body.version),
            item,
          );
          return ok
            ? { body: { ok: true } }
            : {
                status: 409,
                body: { error: 'Stale version, changed source identity or locked human evidence.' },
              };
        } catch (err) {
          return { status: 400, body: { error: (err as Error).message } };
        }
      },
      { audit: { action: 'opportunity.evidence_revised', targetType: 'crm_opportunity' } },
    ),
  );
  app.post('/api/flow/opportunities/screen', async (req, res) =>
    run(
      req,
      res,
      'leads.score',
      async (_state, { db, principal }) => {
        const raw = flowBody(req),
          concurrency = Number(raw.concurrency ?? 10),
          perLane = Number(raw.perLane ?? 5);
        if (
          !Number.isInteger(concurrency) ||
          concurrency < 1 ||
          concurrency > 10 ||
          !Number.isInteger(perLane) ||
          perLane < 1 ||
          perLane > 10
        )
          return { status: 400, body: { error: 'Concurrency and per-lane batch must each be 1–10.' } };
        return { body: { lanes: await runOpportunityCycle(db, principal.orgId, concurrency, perLane) } };
      },
      { audit: { action: 'opportunity.screen_cycle', targetType: 'crm_opportunities' } },
    ),
  );
  app.post('/api/flow/opportunities/:id/owner-record', async (req, res) =>
    run(
      req,
      res,
      'deals.terms.approve',
      async (state, { db, principal }) => {
        const result = await ownerTransition(
          db,
          principal.orgId,
          principal,
          state,
          String(req.params.id),
          flowBody(req),
        );
        return { status: result.status, body: result };
      },
      { audit: { action: 'opportunity.owner_record', targetType: 'crm_opportunity' } },
    ),
  );
}
