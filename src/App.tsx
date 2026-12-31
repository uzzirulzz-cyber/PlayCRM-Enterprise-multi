import { lazy } from 'react';
import { WorkspacePage } from './components/WorkspacePage';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import {
  CampaignModal,
  ConfirmModal,
  ConvertPointsModal,
  EcosystemModal,
  LeadFormModal,
  TradeModal,
  WalletTxModal,
} from './components/Modals';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import {
  AnalyticsReportsView,
  AutomationView,
  HelpSupportView,
  SecurityAccessView,
  SettingsView,
} from './components/views/AutomationAnalyticsSecurityViews';
import {
  CrmCustomersView,
  PointsRewardsView,
  WalletPaymentsView,
} from './components/views/WalletRewardsCrmViews';
import { api } from './lib/api';
import { useWorkspace } from './useWorkspace';
import { createWorkspaceActions } from './workspaceActions';

const AdsenseGa4View = lazy(() =>
  import('./components/views/AdsenseGa4View').then((module) => ({ default: module.AdsenseGa4View })),
);
const RevenueFlowView = lazy(() =>
  import('./components/views/RevenueFlowView').then((module) => ({ default: module.RevenueFlowView })),
);
const SalesWorkerView = lazy(() =>
  import('./components/views/SalesWorkerView').then((module) => ({ default: module.SalesWorkerView })),
);
const DomainIntegrationsView = lazy(() =>
  import('./components/views/DomainIntegrationsView').then((module) => ({
    default: module.DomainIntegrationsView,
  })),
);
const StorefrontCommerceView = lazy(() =>
  import('./components/views/StorefrontCommerceView').then((module) => ({
    default: module.StorefrontCommerceView,
  })),
);

const LeadPulseView = lazy(() =>
  import('./components/views/LeadPulseView').then((module) => ({ default: module.LeadPulseView })),
);
const WhatsAppHubView = lazy(() =>
  import('./components/views/WhatsAppHubView').then((module) => ({ default: module.WhatsAppHubView })),
);
const UnifiedInboxView = lazy(() =>
  import('./components/views/UnifiedInboxView').then((module) => ({ default: module.UnifiedInboxView })),
);
const CommunicationSettingsView = lazy(() =>
  import('./components/views/CommunicationSettingsView').then((module) => ({
    default: module.CommunicationSettingsView,
  })),
);
const BusinessIntelligenceView = lazy(() =>
  import('./components/views/BusinessIntelligenceView').then((module) => ({
    default: module.BusinessIntelligenceView,
  })),
);
const TradeExchangeView = lazy(() =>
  import('./components/views/TradeExchangeView').then((module) => ({ default: module.TradeExchangeView })),
);

export default function App() {
  const workspace = useWorkspace();
  const {
    state,
    setState,
    cfEcosystem,
    cfSyncing,
    loading,
    systemOnline,
    activePage,
    setActivePage,
    mobileNavOpen,
    setMobileNavOpen,
    markets,
    selectedSymbol,
    setSelectedSymbol,
    aiReport,
    aiLoading,
    scoringLeadId,
    googleAuth,
    authBusy,
    toasts,
    setToasts,
    tradeModal,
    setTradeModal,
    walletModal,
    setWalletModal,
    leadModal,
    setLeadModal,
    campaignModalOpen,
    setCampaignModalOpen,
    convertModalOpen,
    setConvertModalOpen,
    ecosystemModalOpen,
    setEcosystemModalOpen,
    confirmState,
    setConfirmState,
    notify,
    refreshAllState,
    handleSyncCloudflare,
    handleConnectGoogle,
    handleDisconnectGoogle,
  } = workspace;
  const {
    handleWalletTx,
    handleTrade,
    handleSaveLead,
    handleStageChange,
    handleDeleteLead,
    handleEnrichAll,
    handleAiScoreLead,
    handleLaunchCampaign,
    handleToggleCampaign,
    handleSelectChat,
    handleSendWhatsApp,
    handleDraftAiReply,
    handleEarnPoints,
    handleConvertPoints,
    handleToggleRule,
    handleRevokeSession,
    handleSaveSettings,
    handleRequestReset,
    handleRunAiBrief,
  } = createWorkspaceActions(workspace);
  if (loading || !state) {
    return (
      <div className="pb-bg-mesh flex min-h-screen items-center justify-center text-white">
        <div className="pb-card flex items-center gap-3 rounded-2xl px-6 py-4">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
          <span className="font-heading text-sm font-semibold">
            Initializing PLAYBEAT GLOBAL ECOSYSTEM...
          </span>
        </div>
      </div>
    );
  }

  const unreadChats = state.chats.reduce((sum, c) => sum + c.unread, 0);

  return (
    <div className="pb-bg-mesh flex min-h-screen text-slate-100">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        unreadChats={unreadChats}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          state={state}
          markets={markets}
          googleAuth={googleAuth}
          systemOnline={systemOnline}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onNavigate={setActivePage}
          onSelectSymbol={setSelectedSymbol}
          onSelectChat={(chatId) => {
            void handleSelectChat(chatId);
          }}
          onMarkAllNotificationsRead={async () => {
            const updated = await api.markAllNotificationsRead();
            setState(updated);
          }}
          onQuickAction={(action) => {
            if (action === 'deposit') setWalletModal('deposit');
            if (action === 'trade') setTradeModal({ side: 'buy', symbol: selectedSymbol });
            if (action === 'lead') setLeadModal({ open: true, editing: null });
            if (action === 'campaign') setCampaignModalOpen(true);
            if (action === 'ai') {
              setActivePage('analytics');
              void handleRunAiBrief();
            }
          }}
        />

        <main className="workspace-main flex-1">
          <WorkspacePage key={activePage}>
            {activePage === 'dashboard' && (
              <DashboardView
                state={state}
                cfEcosystem={cfEcosystem}
                markets={markets}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                onNavigate={setActivePage}
                onOpenTrade={(side, symbol) => setTradeModal({ side, symbol })}
                onOpenWalletModal={(kind) => setWalletModal(kind)}
                onOpenCampaignModal={() => setCampaignModalOpen(true)}
                onOpenEcosystemModal={() => setEcosystemModalOpen(true)}
                onSelectChat={(chatId) => {
                  void handleSelectChat(chatId);
                }}
              />
            )}

            {activePage === 'trade' && (
              <TradeExchangeView
                state={state}
                markets={markets}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
                onSubmitTrade={handleTrade}
              />
            )}

            {activePage === 'bi' && (
              <BusinessIntelligenceView
                state={state}
                cfEcosystem={cfEcosystem}
                cfSyncing={cfSyncing}
                onSyncCloudflare={() => void handleSyncCloudflare()}
                onNotify={notify}
                onRefreshState={refreshAllState}
                googleAuth={googleAuth}
                authBusy={authBusy}
                onConnectGoogle={(mode) => void handleConnectGoogle(mode)}
              />
            )}

            {activePage === 'leadpulse' && (
              <LeadPulseView
                state={state}
                cfEcosystem={cfEcosystem}
                cfSyncing={cfSyncing}
                onSyncCloudflare={() => void handleSyncCloudflare()}
                onAddLead={() => setLeadModal({ open: true, editing: null })}
                onEditLead={(lead) => setLeadModal({ open: true, editing: lead })}
                onDeleteLead={handleDeleteLead}
                onStageChange={handleStageChange}
                onEnrichAll={handleEnrichAll}
                onAiScoreLead={handleAiScoreLead}
                onLaunchCampaign={() => setCampaignModalOpen(true)}
                scoringLeadId={scoringLeadId}
              />
            )}

            {activePage === 'whatsapp' && (
              <WhatsAppHubView
                state={state}
                cfEcosystem={cfEcosystem}
                cfSyncing={cfSyncing}
                onSyncCloudflare={() => void handleSyncCloudflare()}
                onSelectChat={(id) => void handleSelectChat(id)}
                onSendMessage={handleSendWhatsApp}
                onDraftAiReply={handleDraftAiReply}
                onNotify={notify}
                onRefreshState={refreshAllState}
              />
            )}

            {activePage === 'communications' && (
              <>
                <UnifiedInboxView onNotify={notify} />
                <CommunicationSettingsView onNotify={notify} />
              </>
            )}

            {activePage === 'wallet' && (
              <WalletPaymentsView
                state={state}
                cfEcosystem={cfEcosystem}
                cfSyncing={cfSyncing}
                onSyncCloudflare={() => void handleSyncCloudflare()}
                markets={markets}
                onOpenWalletModal={(kind) => setWalletModal(kind)}
                onOpenConvertPoints={() => setConvertModalOpen(true)}
                onGoTrade={(sym) => {
                  setSelectedSymbol(sym);
                  setActivePage('trade');
                }}
                onNotify={notify}
                onRefreshState={refreshAllState}
              />
            )}

            {activePage === 'points' && (
              <PointsRewardsView
                state={state}
                onEarnPoints={handleEarnPoints}
                onOpenConvertPoints={() => setConvertModalOpen(true)}
                onNotify={notify}
                onRefreshState={refreshAllState}
              />
            )}

            {activePage === 'crm' && (
              <CrmCustomersView
                state={state}
                onOpenSalesWorker={() => setActivePage('salesworker')}
                onAddLead={() => setLeadModal({ open: true, editing: null })}
                onEditLead={(lead) => setLeadModal({ open: true, editing: lead })}
                onStageChange={handleStageChange}
              />
            )}

            {activePage === 'salesworker' && <SalesWorkerView onNotify={notify} />}

            {activePage === 'revenueflow' && <RevenueFlowView onNotify={notify} />}

            {activePage === 'storefront' && (
              <StorefrontCommerceView onNotify={notify} onRefreshState={refreshAllState} />
            )}

            {activePage === 'automation' && (
              <AutomationView
                state={state}
                onToggleCampaign={handleToggleCampaign}
                onToggleRule={handleToggleRule}
                onLaunchCampaign={() => setCampaignModalOpen(true)}
              />
            )}

            {activePage === 'analytics' && (
              <AnalyticsReportsView
                state={state}
                aiReport={aiReport}
                aiLoading={aiLoading}
                onRunAiBrief={handleRunAiBrief}
                onNavigate={setActivePage}
              />
            )}

            {activePage === 'adsenseAnalytics' && (
              <AdsenseGa4View _state={state} onNotify={notify} onRefresh={refreshAllState} />
            )}

            {activePage === 'domainIntegrations' && (
              <DomainIntegrationsView settings={state.settings} onNotify={notify} />
            )}

            {activePage === 'security' && (
              <SecurityAccessView
                state={state}
                googleAuth={googleAuth}
                authBusy={authBusy}
                onConnectGoogle={(mode) => void handleConnectGoogle(mode)}
                onDisconnectGoogle={handleDisconnectGoogle}
                onRevokeSession={handleRevokeSession}
                onNotify={notify}
              />
            )}

            {activePage === 'settings' && (
              <SettingsView
                state={state}
                onSaveSettings={handleSaveSettings}
                onRequestReset={handleRequestReset}
              />
            )}

            {activePage === 'help' && <HelpSupportView />}
          </WorkspacePage>
        </main>
      </div>

      {/* Modals */}
      {tradeModal && (
        <TradeModal
          initialSide={tradeModal.side}
          symbol={tradeModal.symbol}
          markets={markets}
          usdBalance={state.wallet.usd}
          holdingQty={state.wallet.assets[tradeModal.symbol] || 0}
          onClose={() => setTradeModal(null)}
          onConfirm={handleTrade}
        />
      )}

      {walletModal && (
        <WalletTxModal
          kind={walletModal}
          usdBalance={state.wallet.usd}
          onClose={() => setWalletModal(null)}
          onConfirm={handleWalletTx}
        />
      )}

      {leadModal.open && (
        <LeadFormModal
          editing={leadModal.editing}
          onClose={() => setLeadModal({ open: false, editing: null })}
          onSave={handleSaveLead}
          onCaptured={refreshAllState}
        />
      )}

      {campaignModalOpen && (
        <CampaignModal onClose={() => setCampaignModalOpen(false)} onLaunch={handleLaunchCampaign} />
      )}

      {convertModalOpen && (
        <ConvertPointsModal
          pointsBalance={state.points.balance}
          onClose={() => setConvertModalOpen(false)}
          onConvert={handleConvertPoints}
        />
      )}

      {ecosystemModalOpen && (
        <EcosystemModal onClose={() => setEcosystemModalOpen(false)} onNavigate={setActivePage} />
      )}

      {confirmState && (
        <ConfirmModal
          title={confirmState.title}
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          onClose={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
        />
      )}

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-xl ${
              toast.kind === 'success'
                ? 'border-emerald-400/40 bg-[#071f1b]/95 text-emerald-100'
                : 'border-rose-400/40 bg-[#250914]/95 text-rose-100'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            )}
            <span className="flex-1 leading-snug">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
