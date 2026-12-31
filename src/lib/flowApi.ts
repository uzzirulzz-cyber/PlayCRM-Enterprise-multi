import type {
  Lead,
  CrmPipelineCard,
  DashboardMetrics,
  RepQueue,
  LegacyRecoverySummary,
  LegacyReconcileResult,
  SalesRep,
  SalesFlowCollections,
  LeadScoreResult,
  ScoreSignal,
  FlowDeal,
  DealStage,
  FlowQuote,
  FlowPayment,
  FlowRefund,
  FlowPaymentStatus,
  QuoteLineItem,
  OutreachDraft,
  OutreachKind,
  FlowRevenueSummary,
  FlowAdConfig,
  AdsenseEarningSnapshot,
  AdSpendSnapshot,
  MetricOrigin,
  UtmParams,
  ConsentRecord,
} from '../types';

import { request } from './http';
export const flowApi = {
  // ---------------------------------------------------------------------------
  // Sales flow — lead-to-revenue operator workflow (/api/flow/*)
  // ---------------------------------------------------------------------------

  getDashboardMetrics: () => request<{ metrics: DashboardMetrics }>('/api/flow/dashboard-metrics'),
  getCrmPipeline: () => request<{ cards: CrmPipelineCard[] }>('/api/flow/crm-pipeline'),

  getFlowQueue: (params?: { repId?: string; horizonDays?: number }) => {
    const qs = new URLSearchParams();
    if (params?.repId) qs.set('repId', params.repId);
    if (params?.horizonDays) qs.set('horizonDays', String(params.horizonDays));
    const query = qs.toString();
    return request<{ queue: RepQueue; reps: SalesRep[]; legacyRecovery?: LegacyRecoverySummary }>(
      `/api/flow/queue${query ? `?${query}` : ''}`,
    );
  },

  reconcileLegacySalesLeads: () =>
    request<LegacyReconcileResult>('/api/flow/legacy-reconcile', {
      method: 'POST',
      body: JSON.stringify({ confirmation: 'RECONCILE_HISTORICAL_LEADS' }),
    }),

  getFlowReps: () => request<{ reps: SalesRep[] }>('/api/flow/reps'),

  createFlowRep: (payload: {
    id?: string;
    name: string;
    email?: string;
    region?: string;
    active?: boolean;
    demo?: boolean;
  }) => request<{ rep: SalesRep }>('/api/flow/reps', { method: 'POST', body: JSON.stringify(payload) }),

  captureFlowLead: (payload: FlowLeadCapturePayload) =>
    request<FlowLeadCaptureResult>('/api/flow/leads/capture', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importFlowLeads: (payload: {
    items: FlowLeadCapturePayload[];
    requireConsent?: boolean;
    source?: string;
    demo?: boolean;
  }) =>
    request<{
      created: number;
      duplicates: number;
      rejected: Array<{ index: number; error: string }>;
      leads: Lead[];
    }>('/api/flow/leads/import', { method: 'POST', body: JSON.stringify(payload) }),

  scoreFlowLead: (id: number, applyStage = true) =>
    request<LeadScoreResult>(`/api/flow/leads/${id}/score${applyStage ? '?applyStage=true' : ''}`, {
      method: 'POST',
    }),

  optOutFlowLead: (id: number, payload: { reason: string; actor?: string }) =>
    request<{ ok: boolean; leadId: number; optOut: boolean }>(`/api/flow/leads/${id}/opt-out`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getFlowDeal: (id: number) => request<FlowDealDetail>(`/api/flow/deals/${id}`),

  assignFlowDeal: (id: number, repId: string, auto = false) =>
    request<{ deal: FlowDeal; mode: 'auto' | 'manual'; rep?: unknown; load?: unknown; reason?: string }>(
      `/api/flow/deals/${id}/assign`,
      {
        method: 'POST',
        body: JSON.stringify(auto ? { auto: true } : { repId }),
      },
    ),

  getFlowAssignmentRules: () =>
    request<{
      strategy: string;
      tieBreaker: string;
      repCap: number;
      eligibility: string[];
      loads: Array<{
        repId: string;
        name: string;
        active: boolean;
        openDeals: number;
        overdue: number;
        remainingCapacity: number;
      }>;
      unassigned: number;
      note: string;
    }>('/api/flow/assignment/rules'),

  setFlowDealNextAction: (id: number, payload: { text: string; dueAt?: string }) =>
    request<{ deal: FlowDeal }>(`/api/flow/deals/${id}/next-action`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setFlowDealStage: (id: number, payload: { stage: DealStage; reason?: string; approvalRef?: string }) =>
    request<{ deal: FlowDeal }>(`/api/flow/deals/${id}/stage`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  patchFlowDealTerms: (
    id: number,
    payload: { pipelineValue?: number; currency?: string; approvalRef: string },
  ) =>
    request<{ deal: FlowDeal }>(`/api/flow/deals/${id}/terms`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  createFlowQuote: (payload: {
    dealId: number;
    items: QuoteLineItem[];
    discountPct?: number;
    currency?: string;
    validUntil?: string;
    dueAt?: string;
  }) => request<{ quote: FlowQuote }>('/api/flow/quotes', { method: 'POST', body: JSON.stringify(payload) }),

  approveFlowQuote: (id: number, payload: { approvalRef: string; approvedBy?: string; note?: string }) =>
    request<{ quote: FlowQuote }>(`/api/flow/quotes/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendFlowQuote: (id: number) =>
    request<{ quote: FlowQuote }>(`/api/flow/quotes/${id}/send`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  reviseFlowQuote: (
    id: number,
    payload: { items?: QuoteLineItem[]; discountPct?: number; validUntil?: string; dueAt?: string },
  ) =>
    request<{ quote: FlowQuote }>(`/api/flow/quotes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  expireFlowQuotes: () =>
    request<{ expired: string[] }>('/api/flow/quotes/expire-check', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getFlowDrafts: () => request<{ drafts: OutreachDraft[] }>('/api/flow/outreach/drafts'),

  createFlowDraft: (payload: {
    leadId: number;
    kind: OutreachKind;
    subject?: string;
    body?: string;
    channel?: string;
    actor?: string;
  }) =>
    request<{ draft: OutreachDraft; warning?: string }>('/api/flow/outreach/drafts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  approveFlowDraft: (id: number, approvalRef: string) =>
    request<{ draft: OutreachDraft }>(`/api/flow/outreach/drafts/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approvalRef }),
    }),

  rejectFlowDraft: (id: number) =>
    request<{ draft: OutreachDraft }>(`/api/flow/outreach/drafts/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  markFlowDraftSent: (id: number) =>
    request<{ draft: OutreachDraft; note: string }>(`/api/flow/outreach/drafts/${id}/mark-sent`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  createFlowCheckout: (payload: { quoteId: number; demo?: boolean }) =>
    request<{
      checkoutId: string;
      reference: string;
      amount: number;
      currency: string;
      status: 'created';
      live: false;
      note: string;
    }>('/api/flow/checkout', { method: 'POST', body: JSON.stringify(payload) }),

  recordFlowPayment: (payload: {
    dealId: number;
    quoteId?: number;
    amount: number;
    currency?: string;
    provider: 'demo' | 'manual' | 'polar' | 'tron';
    status?: FlowPaymentStatus;
    externalId?: string;
    idempotencyKey?: string;
    demo?: boolean;
    receivedAt?: string;
  }) => request<FlowPaymentResult>('/api/flow/payments', { method: 'POST', body: JSON.stringify(payload) }),

  refundFlowPayment: (paymentId: number, payload: FlowRefundPayload) =>
    request<FlowRefundResult>(`/api/flow/payments/${paymentId}/refund`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getFlowRevenue: (params?: {
    from?: string;
    to?: string;
    source?: string;
    repId?: string;
    includeDemo?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    if (params?.source) qs.set('source', params.source);
    if (params?.repId) qs.set('repId', params.repId);
    if (params?.includeDemo !== undefined) qs.set('includeDemo', String(params.includeDemo));
    const query = qs.toString();
    return request<FlowRevenueSummary>(`/api/flow/revenue${query ? `?${query}` : ''}`);
  },

  getFlowAdRevenue: () =>
    request<{
      config: FlowAdConfig;
      adsenseEarnings: AdsenseEarningSnapshot[];
      adSpend: AdSpendSnapshot[];
      note: string;
    }>('/api/flow/ad-revenue'),

  patchFlowAdConfig: (payload: {
    adsense?: {
      publisherId?: string;
      siteId?: string;
      earningsSource?: MetricOrigin;
      reportDelayDays?: number;
    };
    googleAds?: {
      customerId?: string;
      hasPaidCampaigns?: boolean;
      spendSource?: MetricOrigin;
      reportDelayDays?: number;
    };
    placement?: { publicPageAllowlist?: string[] };
  }) =>
    request<{ config: FlowAdConfig; adsDisabled: true; note: string }>('/api/flow/ad-revenue/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  recordFlowAdsenseEarning: (payload: {
    day: string;
    revenue: number;
    currency?: string;
    impressions?: number;
    clicks?: number;
    source?: string;
    demo?: boolean;
  }) =>
    request<{ snapshot: AdsenseEarningSnapshot; replaced: boolean }>('/api/flow/ad-revenue/adsense', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  recordFlowAdSpend: (payload: {
    day: string;
    spend: number;
    currency?: string;
    campaign?: string;
    source?: string;
    demo?: boolean;
  }) =>
    request<{ snapshot: AdSpendSnapshot; replaced: boolean }>('/api/flow/ad-revenue/spend', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getFlowAgentReport: (date?: string) =>
    request<FlowAgentReport>(`/api/flow/agent-report${date ? `?date=${encodeURIComponent(date)}` : ''}`),

  seedFlowDemo: (payload?: {
    reps?: number;
    leadsPerRep?: number;
    includePayment?: boolean;
    currency?: string;
  }) =>
    request<SalesFlowCollections & { note?: string; [key: string]: unknown }>('/api/flow/demo/seed', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
};
// -----------------------------------------------------------------------------
// Sales flow payload/result shapes (responses are defined by src/types/salesflow.ts)
// -----------------------------------------------------------------------------

export interface FlowLeadCapturePayload {
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  country?: string;
  industry?: string;
  website?: string;
  notes?: string;
  source?: string;
  utm?: UtmParams;
  consent?: ConsentRecord;
  dealValue?: number;
  currency?: string;
  repId?: string;
  demo?: boolean;
  externalId?: string;
}

export interface FlowLeadCaptureResult {
  outcome: 'created' | 'duplicate';
  leadId: number;
  dealId: number;
  firstTouchPreserved: boolean;
  score: { total: number; tier: 'hot' | 'warm' | 'cold'; method: string };
  signals: ScoreSignal[];
  warnings: string[];
}

export interface FlowNetCollected {
  gross: number;
  refunded: number;
  net: number;
  currency: string;
}

export interface FlowDealDetail {
  deal: FlowDeal;
  lead?: Lead;
  quotes: FlowQuote[];
  payments: FlowPayment[];
  refunds: FlowRefund[];
  netCollected: FlowNetCollected;
  drafts: OutreachDraft[];
}

export interface FlowPaymentResult {
  outcome: 'recorded' | 'duplicate';
  counted: boolean;
  payment: FlowPayment;
  dealId: number;
  netCollected: FlowNetCollected;
  note?: string;
}

export interface FlowRefundPayload {
  paymentId: number;
  amount?: number;
  currency?: string;
  reason?: string;
  externalId?: string;
  idempotencyKey?: string;
}

export interface FlowRefundResult {
  outcome: 'recorded' | 'duplicate';
  counted: boolean;
  refund: FlowRefund;
  payment: FlowPayment;
  netCollected: FlowNetCollected;
}

export interface FlowAgentReport {
  status: 'ok' | 'unavailable' | string;
  markdown?: string;
  data?: unknown;
  reason?: string;
  fallback?: string;
}
