import type { DashboardMetrics, EcosystemState } from '../../src/types.ts';
import { buildCrmPipeline } from '../../src/lib/crmPipeline.ts';
import { revenueSummary } from './revenue.ts';

/** Read only from the tenant's persisted workflow state; not the global source snapshot or AI. */
export function dashboardMetrics(state: EcosystemState): DashboardMetrics {
  const cards = buildCrmPipeline(state);
  const ids = new Set(cards.map((c) => c.leadId));
  const leads = state.leads.filter((l) => ids.has(l.id) && !l.demo);
  const unique = [...new Map(leads.map((l) => [l.id, l])).values()];
  const scores = unique.flatMap((l) => {
    if (
      l.scoreMethod !== 'flow-rules-v1' ||
      !l.scoreSignals?.length ||
      !l.scoreSignals.every((s) => Number.isFinite(s.points) && Number.isFinite(s.max) && s.reason)
    )
      return [];
    const total = Math.max(
      0,
      Math.min(
        100,
        l.scoreSignals.reduce((sum, s) => sum + s.points, 0),
      ),
    );
    return Number.isFinite(l.score) && total === l.score ? [l.score] : [];
  });
  const revenue = revenueSummary(state, { includeDemo: false });
  return {
    asOf: revenue.asOf,
    dealCount: cards.length,
    leadCount: ids.size,
    enrichedCount: unique.filter((l) => l.enriched || l.whatsappVerified).length,
    qualifiedCount: cards.filter((c) =>
      ['qualified', 'quoted', 'awaiting_payment', 'closed_won'].includes(c.stage),
    ).length,
    evidencedScores: scores,
    averageScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    currencies: revenue.perCurrency.map((b) => ({
      currency: b.currency,
      pipelineEstimate: b.pipelineValue,
      confirmedGross: b.collectedRevenue,
      confirmedNet: b.netCollected,
    })),
    adRoiStatus:
      revenue.adsense.status === 'disconnected' || revenue.adSpend.status === 'disconnected'
        ? 'disconnected'
        : 'unattributed',
  };
}
