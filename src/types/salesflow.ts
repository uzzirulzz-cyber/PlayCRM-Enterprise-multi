// src/types/salesflow.ts — lead-to-revenue operator workflow types.
// Covers rep queues, explainable intake scoring, deals/quotes/payments/refunds,
// aggregate-only funnel analytics, and ad spend reported separately from
// AdSense earnings.

export type DealStage =
  'prospecting' | 'qualified' | 'quoted' | 'awaiting_payment' | 'closed_won' | 'closed_lost';

export const DEAL_STAGES: DealStage[] = [
  'prospecting',
  'qualified',
  'quoted',
  'awaiting_payment',
  'closed_won',
  'closed_lost',
];

export type ConsentStatus = 'granted' | 'denied' | 'unknown';

export interface ConsentRecord {
  status: ConsentStatus;
  at?: string;
  evidence?: string;
}

export interface UtmParams {
  source?: string;
  medium?: string;
  campaign?: string;
  term?: string;
  content?: string;
  landingPath?: string;
}

export interface ScoreSignal {
  code: string;
  label: string;
  points: number;
  max: number;
  reason: string;
}

export interface LeadScoreResult {
  total: number;
  tier: 'hot' | 'warm' | 'cold';
  signals: ScoreSignal[];
  method: 'flow-rules-v1';
}

export interface SalesRep {
  id: string;
  name: string;
  email?: string;
  region?: string;
  active: boolean;
  demo: boolean;
  createdAt: string;
}

export interface DealActivity {
  at: string;
  kind: string;
  summary: string;
  actor?: string;
}

export interface NextAction {
  text: string;
  dueAt?: string;
}

export interface TermsApproval {
  required: boolean;
  approvedBy?: string;
  approvedAt?: string;
  approvalRef?: string;
  note?: string;
}

export interface FlowDeal {
  id: number;
  leadId: number;
  repId?: string;
  stage: DealStage;
  currency: string;
  pipelineValue: number;
  source: string;
  utm?: UtmParams;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  lastActivity: string;
  nextAction?: NextAction;
  termsApproval?: TermsApproval;
  activities: DealActivity[];
  refundedAmount: number;
  closedAt?: string;
  lostAt?: string;
  lostReason?: string;
  demo: boolean;
}

export interface QuoteLineItem {
  label: string;
  sku?: string;
  qty: number;
  unitPrice: number;
}

export type FlowQuoteStatus = 'draft' | 'pending_approval' | 'approved' | 'sent' | 'expired' | 'cancelled';

export interface FlowQuote {
  id: number;
  reference: string;
  dealId: number;
  leadId: number;
  currency: string;
  items: QuoteLineItem[];
  subtotal: number;
  discountPct: number;
  total: number;
  status: FlowQuoteStatus;
  /** A quote is a pricing commitment: it can never be sent without approval. */
  approvalRequired: true;
  approvedBy?: string;
  approvedAt?: string;
  approvalRef?: string;
  validUntil?: string;
  dueAt?: string;
  createdBy: string;
  createdAt: string;
  sentAt?: string;
  demo: boolean;
}

export type FlowPaymentStatus = 'confirmed' | 'pending' | 'failed' | 'refunded' | 'partially_refunded';

export interface FlowPayment {
  id: number;
  quoteId?: number;
  dealId: number;
  reference?: string;
  provider: 'demo' | 'manual' | 'polar' | 'tron';
  currency: string;
  amount: number;
  status: FlowPaymentStatus;
  externalId?: string;
  idempotencyKey?: string;
  receivedAt: string;
  recordedAt: string;
  demo: boolean;
  note?: string;
}

export interface FlowRefund {
  id: number;
  paymentId: number;
  dealId: number;
  currency: string;
  amount: number;
  reason?: string;
  externalId?: string;
  idempotencyKey?: string;
  refundedAt: string;
  demo: boolean;
}

export type OutreachKind = 'first' | 'fu1' | 'fu2' | 'manual';
export type OutreachStatus = 'draft' | 'approved' | 'rejected' | 'sent';

export interface OutreachDraft {
  id: number;
  leadId: number;
  dealId?: number;
  kind: OutreachKind;
  channel: string;
  subject: string;
  body: string;
  status: OutreachStatus;
  aiGenerated: boolean;
  approvedBy?: string;
  approvedAt?: string;
  approvalRef?: string;
  sentAt?: string;
  createdBy: string;
  createdAt: string;
  demo: boolean;
}

export type FunnelEventName =
  | 'lead_submitted'
  | 'lead_deduped'
  | 'quote_sent'
  | 'checkout_started'
  | 'payment_confirmed'
  | 'refund_recorded';

export const FUNNEL_EVENTS: FunnelEventName[] = [
  'lead_submitted',
  'lead_deduped',
  'quote_sent',
  'checkout_started',
  'payment_confirmed',
  'refund_recorded',
];

/**
 * Aggregate-only funnel row. It deliberately has no slot for names, emails,
 * phone numbers or CRM notes: only the day, event name, channel attribution,
 * and an optional currency-qualified value are stored.
 */
export interface FunnelEvent {
  id: number;
  day: string;
  ts: string;
  event: FunnelEventName;
  source?: string;
  campaign?: string;
  currency?: string;
  value?: number;
  demo: boolean;
}

export type MetricOrigin = 'none' | 'estimate' | 'api' | 'manual';

export interface AdsenseEarningSnapshot {
  id: number;
  day: string;
  revenue: number;
  impressions?: number;
  clicks?: number;
  currency: string;
  source: MetricOrigin;
  recordedAt: string;
  demo: boolean;
}

export interface AdSpendSnapshot {
  id: number;
  day: string;
  spend: number;
  currency: string;
  campaign?: string;
  source: MetricOrigin;
  recordedAt: string;
  demo: boolean;
}

export interface FlowAdConfig {
  adsense: {
    /** Stays false until ad activation is explicitly approved. */
    enabled: boolean;
    publisherId?: string;
    siteId?: string;
    status: 'disconnected' | 'connected';
    lastSyncAt?: string;
    earningsSource: MetricOrigin;
    /** AdSense earnings are reported with a provider-side delay. */
    reportDelayDays: number;
  };
  googleAds: {
    /** Conversion tracking only applies when the business runs paid campaigns. */
    enabled: boolean;
    customerId?: string;
    hasPaidCampaigns: boolean;
    status: 'disconnected' | 'connected';
    spendSource: MetricOrigin;
    lastSyncAt?: string;
    reportDelayDays: number;
    conversionActions: Array<{ name: string; funnelEvent: FunnelEventName }>;
  };
  placement: {
    /** Ads may render only on these public paths; CRM/admin/checkout never qualify. */
    publicPageAllowlist: string[];
    adsOnCrmAdminCheckout: false;
  };
}

export interface CurrencyBucket {
  currency: string;
  pipelineValue: number;
  closedWonValue: number;
  collectedRevenue: number;
  refunds: number;
  netCollected: number;
  openQuoteValue: number;
  dealsWon: number;
  paymentsCount: number;
  refundsCount: number;
}

export interface SourceBreakdown {
  source: string;
  leads: number;
  deals: number;
  won: number;
  collected: Record<string, number>;
}

export interface ProviderMetric {
  /** null means "no provider data" — never reported as an invented zero. */
  value: number | null;
  byCurrency: Record<string, number>;
  status: MetricOrigin | 'disconnected';
  asOf?: string;
  reportDelayDays?: number;
  note: string;
}

export interface DashboardMetrics {
  asOf: string;
  dealCount: number;
  leadCount: number;
  enrichedCount: number;
  qualifiedCount: number;
  evidencedScores: number[];
  averageScore: number | null;
  currencies: Array<{
    currency: string;
    pipelineEstimate: number;
    confirmedGross: number;
    confirmedNet: number;
  }>;
  adRoiStatus: 'disconnected' | 'unattributed';
}

export interface FlowRevenueSummary {
  asOf: string;
  range: { from?: string; to?: string };
  filters: { source?: string; includeDemo: boolean };
  perCurrency: CurrencyBucket[];
  leadsBySource: SourceBreakdown[];
  conversion: {
    leads: number;
    deals: number;
    quoted: number;
    won: number;
    leadToQuotePct: number | null;
    leadToWonPct: number | null;
  };
  funnel: Array<{ event: FunnelEventName; count: number; demoCount: number }>;
  adsense: ProviderMetric;
  adSpend: ProviderMetric;
  /** How each number was derived, so a reviewer can see snapshot vs ranged metrics. */
  notes: string[];
  labels: {
    demoIncluded: boolean;
    demoCounts: { leads: number; deals: number; payments: number };
    disconnected: Array<{ integration: string; reason: string }>;
    delayed: Array<{ integration: string; reportDelayDays: number }>;
  };
}

export interface RepQueueItem {
  dealId: number;
  leadId: number;
  leadName: string;
  company: string;
  owner: { repId?: string; name: string };
  stage: DealStage;
  source: string;
  currency: string;
  pipelineValue: number;
  score?: number;
  scoreTier?: string;
  lastActivityAt: string;
  lastActivity: string;
  nextAction?: NextAction;
  reason: string;
  overdue: boolean;
  demo: boolean;
}

export interface RepQueue {
  repId?: string;
  generatedAt: string;
  assignedLeads: RepQueueItem[];
  overdueFollowUps: RepQueueItem[];
  quotesDue: Array<RepQueueItem & { quoteId: number; reference: string; quoteTotal: number; dueAt?: string }>;
  awaitingPayment: Array<RepQueueItem & { quoteId?: number; reference?: string; amountDue: number }>;
  draftsAwaitingApproval: Array<{
    draftId: number;
    leadId: number;
    kind: OutreachKind;
    subject: string;
    createdAt: string;
    demo: boolean;
  }>;
  counts: {
    assignedLeads: number;
    overdueFollowUps: number;
    quotesDue: number;
    awaitingPayment: number;
    draftsAwaitingApproval: number;
  };
}

/** Optional workflow collections added to EcosystemState. */
export interface SalesFlowCollections {
  reps?: SalesRep[];
  flowDeals?: FlowDeal[];
  flowQuotes?: FlowQuote[];
  flowPayments?: FlowPayment[];
  flowRefunds?: FlowRefund[];
  outreachDrafts?: OutreachDraft[];
  funnelEvents?: FunnelEvent[];
  flowAdConfig?: FlowAdConfig;
  adsenseEarnings?: AdsenseEarningSnapshot[];
  adSpend?: AdSpendSnapshot[];
}

/** Read-only, workspace-owner reconciliation of the separate historical agent store. */
export interface LegacyRecoverySummary {
  status: 'available' | 'unavailable';
  verifiedAt: string | null;
  leadCount: number;
  missingContactCount: number;
  duplicateCandidateCount: number;
  draftsAwaitingReview: number;
  openQuoteCount: number;
  quotes: Array<{
    id: string;
    company: string;
    reference: string;
    price: number;
    createdAt: string;
    paymentState: 'unclaimed' | 'pending' | 'rejected';
  }>;
  leadsToReview: Array<{
    externalId: string;
    company: string;
    score: number;
    nextAction: string;
  }>;
}

export interface LegacyReconcileResult {
  status: 'reconciled' | 'unavailable' | 'conflict';
  imported: number;
  updated: number;
  alreadyPresent: number;
  duplicateCandidates: number;
  skipped: number;
}
