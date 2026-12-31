import React from 'react';
import { Bot } from 'lucide-react';
import type { DashboardMetrics, NavPage } from '../../types';

interface DashboardAIProps {
  metrics: DashboardMetrics | null;
  unavailableReason: string;
  onNavigate: (page: NavPage) => void;
}
export const formatDashboardAmounts = (
  metrics: DashboardMetrics | null,
  field: 'pipelineEstimate' | 'confirmedNet',
) => {
  if (!metrics) return 'Unavailable';
  if (!metrics.currencies.length) return 'No recorded amounts';
  return metrics.currencies
    .map((b) => `${b.currency} ${b[field].toLocaleString('en-US', { maximumFractionDigits: 2 })}`)
    .join(' · ');
};
export const DashboardAI: React.FC<DashboardAIProps> = ({ metrics, unavailableReason, onNavigate }) => (
  <section className="pb-card card rounded-2xl p-4 xl:col-span-4 flex flex-col justify-between">
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-heading text-[15px] font-bold text-white">
        <Bot className="inline h-4 w-4 text-sky-300" /> Business Metrics &amp; Insights
      </h2>
      <span className="text-xs text-slate-300">Evidence only</span>
    </div>
    <dl className="mt-3 space-y-3 text-xs">
      <div>
        <dt className="text-slate-300">Avg evidenced lead score</dt>
        <dd className="font-bold text-white">
          {metrics?.averageScore != null
            ? `${metrics.averageScore}/100 · ${metrics.evidencedScores.length}/${metrics.leadCount} leads with score evidence`
            : 'Unavailable'}
        </dd>
      </div>
      <div>
        <dt className="text-slate-300">Open pipeline estimate (not revenue)</dt>
        <dd className="font-bold text-sky-300">{formatDashboardAmounts(metrics, 'pipelineEstimate')}</dd>
      </div>
      <div>
        <dt className="text-slate-300">Confirmed net collections (ledger only)</dt>
        <dd className="font-bold text-white">{formatDashboardAmounts(metrics, 'confirmedNet')}</dd>
      </div>
      <div>
        <dt className="text-slate-300">Campaign ROI</dt>
        <dd className="font-bold text-white">
          {!metrics
            ? 'Unavailable'
            : metrics.adRoiStatus === 'disconnected'
              ? 'Unavailable — ads disconnected'
              : 'Unavailable — no attributed campaign returns'}
        </dd>
      </div>
    </dl>
    <p className="text-[11px] text-slate-400">
      {metrics ? `Tenant workflow snapshot · ${metrics.asOf}` : unavailableReason}. No AI projection or
      guessed values.
    </p>
    <button
      type="button"
      onClick={() => onNavigate('revenueflow')}
      className="mt-3 rounded-lg border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-xs text-sky-200"
    >
      View Revenue Flow →
    </button>
  </section>
);
