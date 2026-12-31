import React, { useCallback, useEffect, useState } from 'react';
import type {
  DashboardMetrics,
  CloudflareEcosystemData,
  EcosystemState,
  MarketAsset,
  NavPage,
  TradeAssetSymbol,
} from '../types';
import { DashboardKPIs } from './dashboard/DashboardKPIs';
import { DashboardExchange } from './dashboard/DashboardExchange';
import { DashboardOps } from './dashboard/DashboardOps';
import { DashboardLeadPulse } from './dashboard/DashboardLeadPulse';
import { DashboardWhatsApp } from './dashboard/DashboardWhatsApp';
import { DashboardWallet } from './dashboard/DashboardWallet';
import { DashboardAI } from './dashboard/DashboardAI';
import { flowApi } from '../lib/flowApi';
import { DashboardTrustFooter } from './dashboard/DashboardTrustFooter';

interface DashboardViewProps {
  state: EcosystemState;
  cfEcosystem: CloudflareEcosystemData | null;
  markets: Record<TradeAssetSymbol, MarketAsset>;
  selectedSymbol: TradeAssetSymbol;
  onSelectSymbol: (sym: TradeAssetSymbol) => void;
  onNavigate: (page: NavPage) => void;
  onOpenTrade: (side: 'buy' | 'sell', symbol: TradeAssetSymbol) => void;
  onOpenWalletModal: (kind: 'deposit' | 'withdraw' | 'transfer') => void;
  onOpenCampaignModal: () => void;
  onOpenEcosystemModal: () => void;
  onSelectChat: (chatId: number) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = (props) => {
  const { state } = props;
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{
    stateRef: EcosystemState;
    refresh: number;
    metrics: DashboardMetrics | null;
  } | null>(null);
  useEffect(() => {
    let active = true;
    void flowApi.getDashboardMetrics().then(
      ({ metrics }) => {
        if (active) setResult({ stateRef: state, refresh, metrics });
      },
      () => {
        if (active) setResult({ stateRef: state, refresh, metrics: null });
      },
    );
    return () => {
      active = false;
    };
  }, [state, refresh]);
  const current = result?.stateRef === state && result.refresh === refresh ? result : null;
  const metrics = current?.metrics ?? null;
  // Cursor glow on cards: sets --x/--y for the aurora radial highlight.
  // Re-attaches on every render so cards added after initial load are covered.
  const onCardPointerMove = useCallback((event: Event) => {
    const card = event.currentTarget as HTMLElement;
    const rect = card.getBoundingClientRect();
    const pointer = event as PointerEvent;
    card.style.setProperty('--x', `${pointer.clientX - rect.left}px`);
    card.style.setProperty('--y', `${pointer.clientY - rect.top}px`);
  }, []);

  useEffect(() => {
    document.querySelectorAll('.card:not([data-glow])').forEach((card) => {
      card.setAttribute('data-glow', 'true');
      card.addEventListener('pointermove', onCardPointerMove);
    });
  });

  return (
    <DashboardSurface
      {...props}
      metrics={metrics}
      unavailableReason={current ? 'Tenant metrics unavailable' : 'Loading tenant metrics'}
      onRefreshMetrics={() => setRefresh((x) => x + 1)}
    />
  );
};
export const DashboardSurface: React.FC<
  DashboardViewProps & {
    metrics: DashboardMetrics | null;
    unavailableReason: string;
    onRefreshMetrics: () => void;
  }
> = ({
  state,
  cfEcosystem,
  markets,
  selectedSymbol,
  onSelectSymbol,
  onNavigate,
  onOpenTrade,
  onOpenWalletModal,
  onOpenCampaignModal,
  onOpenEcosystemModal,
  onSelectChat,
  metrics,
  unavailableReason,
  onRefreshMetrics,
}) => {
  return (
    <div className="dashboard-shell premium-command-center space-y-3">
      <div className="premium-command-heading">
        <h1 className="font-heading text-xl font-bold text-white">Command Center</h1>
        <p className="text-xs text-slate-400">Everything digital. One platform.</p>
        <button type="button" onClick={onRefreshMetrics} className="text-xs text-sky-300">
          Refresh verified CRM metrics
        </button>
      </div>

      {/* Row 0: KPI Summary Cards */}
      <DashboardKPIs
        state={state}
        cfEcosystem={cfEcosystem}
        metrics={metrics}
        markets={markets}
        onNavigate={onNavigate}
        onOpenCampaignModal={onOpenCampaignModal}
      />

      {/* Main Row 1: Exchange | Business Operations | LeadPulse21 */}
      <div className="premium-primary-row grid grid-cols-1 gap-3 xl:grid-cols-12">
        <DashboardExchange
          markets={markets}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={onSelectSymbol}
          onNavigate={onNavigate}
          onOpenTrade={onOpenTrade}
        />
        <DashboardOps state={state} cfEcosystem={cfEcosystem} onNavigate={onNavigate} />
        <DashboardLeadPulse
          metrics={metrics}
          state={state}
          cfEcosystem={cfEcosystem}
          onNavigate={onNavigate}
          onOpenCampaignModal={onOpenCampaignModal}
        />
      </div>

      {/* Main Row 2: WhatsApp Hub | Wallet & Payments | AI Analytics */}
      <div className="premium-secondary-row grid grid-cols-1 gap-3 xl:grid-cols-12">
        <DashboardWhatsApp
          state={state}
          cfEcosystem={cfEcosystem}
          onNavigate={onNavigate}
          onSelectChat={onSelectChat}
        />
        <DashboardWallet
          state={state}
          cfEcosystem={cfEcosystem}
          markets={markets}
          onNavigate={onNavigate}
          onOpenWalletModal={onOpenWalletModal}
        />
        <DashboardAI metrics={metrics} unavailableReason={unavailableReason} onNavigate={onNavigate} />
      </div>

      {/* Enterprise Trust & Security Footer Banner */}
      <DashboardTrustFooter state={state} onOpenEcosystemModal={onOpenEcosystemModal} />
    </div>
  );
};
