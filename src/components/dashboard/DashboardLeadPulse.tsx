import React from 'react';
import { Search, CheckCircle2, Star } from 'lucide-react';
import type { DashboardMetrics, EcosystemState, CloudflareEcosystemData, NavPage } from '../../types';
import { MiniSparkline } from '../Charts';

interface DashboardLeadPulseProps {
  state: EcosystemState;
  metrics: DashboardMetrics | null;
  cfEcosystem: CloudflareEcosystemData | null;
  onNavigate: (page: NavPage) => void;
  onOpenCampaignModal: () => void;
}

export const DashboardLeadPulse: React.FC<DashboardLeadPulseProps> = ({
  metrics,
  cfEcosystem,
  onNavigate,
  onOpenCampaignModal,
}) => {
  const totalLeads = metrics?.leadCount;
  const verifiedLeads = metrics?.enrichedCount;
  const qualifiedLeads = metrics?.qualifiedCount;
  const cfConnected = Boolean(cfEcosystem?.configured);
  const cfQuotesCount = cfEcosystem?.crm.quotes.length || 0;
  const cfOutreachCount = cfEcosystem?.crm.outreach.length || 0;
  const leadSpark = metrics?.evidencedScores.slice(0, 14).reverse() || [];
  const avgLeadScore = metrics?.averageScore;

  return (
    <section className="pb-card card rounded-2xl p-4 xl:col-span-4 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
              <Search className="h-4 w-4" />
            </div>
            <h2 className="font-heading text-[14.5px] font-bold text-white truncate">
              LeadPulse21 – CRM Intelligence
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('leadpulse')}
            className="rounded-lg border border-sky-400/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition whitespace-nowrap cursor-pointer"
          >
            View All →
          </button>
        </div>

        {/* 3 Lead KPIs */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="pb-subtile card st rounded-xl p-2.5">
            <div className="flex items-center gap-1 text-[11px] text-sky-400 font-semibold">
              <Search className="h-3.5 w-3.5" />
              <span>Workflow</span>
            </div>
            <div className="font-mono-num mt-1 text-lg font-bold text-white">
              {totalLeads?.toLocaleString() ?? '—'}
            </div>
            <div className="text-[10.5px] text-slate-400">Linked leads</div>
          </div>
          <div className="pb-subtile card st rounded-xl p-2.5">
            <div className="flex items-center gap-1 text-[11px] text-emerald-400 font-semibold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Verified</span>
            </div>
            <div className="font-mono-num mt-1 text-lg font-bold text-white">
              {verifiedLeads?.toLocaleString() ?? '—'}
            </div>
            <div className="text-[10.5px] text-slate-400">Enriched</div>
          </div>
          <div className="pb-subtile card st rounded-xl p-2.5">
            <div className="flex items-center gap-1 text-[11px] text-violet-400 font-semibold">
              <Star className="h-3.5 w-3.5" />
              <span>Active</span>
            </div>
            <div className="font-mono-num mt-1 text-lg font-bold text-white">
              {qualifiedLeads?.toLocaleString() ?? '—'}
            </div>
            <div className="text-[10.5px] text-slate-400">Qualified+ deals</div>
          </div>
        </div>

        {/* Real Lead Score Distribution Sparkline */}
        <div className="mt-3 relative rounded-xl border border-sky-400/10 bg-[#071127]/75 p-2.5">
          {leadSpark.length > 0 && (
            <span className="font-mono-num absolute right-2.5 top-2 rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[10.5px] font-bold text-sky-300 ring-1 ring-sky-400/30">
              Avg evidenced {avgLeadScore}/100
            </span>
          )}
          {leadSpark.length ? (
            <MiniSparkline data={leadSpark} color="#38bdf8" height={58} showDots />
          ) : (
            <p className="text-xs text-slate-400">No evidenced lead scores available</p>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2
            className={`h-5 w-5 shrink-0 ${cfConnected ? 'text-emerald-400' : 'text-amber-400'}`}
          />
          <div className="leading-tight min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {cfConnected ? 'Cloudflare D1 Synced' : 'Cloudflare Secrets Required'}
            </div>
            <div className="font-mono-num text-[11px] text-sky-300 truncate">
              {cfConnected
                ? `${cfQuotesCount} Quotes · ${cfOutreachCount} Outreach`
                : 'Add CLOUDFLARE_API_TOKEN in Secrets'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenCampaignModal}
          className="rounded-xl bg-gradient-to-r from-emerald-500 to-green-500 px-3.5 py-2 text-xs font-bold text-[#031a0d] shadow-[0_4px_16px_rgba(16,185,129,0.3)] hover:brightness-110 transition whitespace-nowrap cursor-pointer"
        >
          Launch Campaign →
        </button>
      </div>
    </section>
  );
};
