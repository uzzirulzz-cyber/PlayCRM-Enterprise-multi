// src/types/core.ts — primitive types and discriminated unions
// Extracted from src/types.ts (Phase 1: module separation)

export type NavPage =
  | 'dashboard'
  | 'trade'
  | 'bi'
  | 'leadpulse'
  | 'whatsapp'
  | 'wallet'
  | 'points'
  | 'crm'
  | 'salesworker'
  | 'revenueflow'
  | 'storefront'
  | 'automation'
  | 'analytics'
  | 'adsenseAnalytics'
  | 'security'
  | 'settings'
  | 'communications'
  | 'domainIntegrations'
  | 'help';

export type AssetSymbol = 'BTC' | 'ETH' | 'SOL' | 'XRP' | 'BNB' | 'USDT';

export type TradeAssetSymbol = 'BTC' | 'ETH' | 'SOL' | 'XRP' | 'BNB';

export type LeadStage =
  | 'New'
  | 'Contacted'
  | 'Qualified'
  | 'Proposal'
  | 'Won'
  | 'Lost'
  | 'Engaged'
  | 'Requirements_Collected'
  | 'Quotation_Generated'
  | 'Quotation_Submitted'
  | 'Negotiation'
  | 'Approved'
  | 'Payment_Pending'
  | 'Payment_Verified'
  | 'Fulfillment';

export type CommunicationChannel = 'email' | 'whatsapp' | 'sms' | 'voice';

export type CommunicationProviderStatus =
  'connected' | 'authenticated' | 'approved' | 'operational' | 'failed' | 'awaiting_configuration';

export type DomainHealthStatus = 'pending' | 'connected' | 'blocked' | 'failed';

export type DomainEventType =
  | 'lead.created'
  | 'lead.updated'
  | 'customer.registered'
  | 'customer.updated'
  | 'enquiry.created'
  | 'quote.requested'
  | 'order.created'
  | 'order.paid'
  | 'payment.completed'
  | 'payment.failed'
  | 'refund.created'
  | 'message.received';

export type AdsenseAccountStatus = 'active' | 'pending' | 'disabled' | 'notApproved';

export type Ga4PropertyStatus = 'active' | 'inactive';

export type AdsenseGa4NavTab = 'overview' | 'domains' | 'sync' | 'settings';
