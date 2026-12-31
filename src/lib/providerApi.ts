import type {
  CloudflareDnsRecord,
  CloudflareEcosystemData,
  CloudflareOverview,
  CloudflareR2Object,
  CloudflareZoneSummary,
  EcosystemState,
  GcpOverview,
  GoogleAuthStatus,
  MetaAdResourceInput,
  MetaAdResourceResult,
  MetaCapiDispatchResult,
  MetaOverview,
  MetaWhatsAppSendResult,
  PolarOverview,
  PolarProduct,
  QatomOverview,
  StorefrontCatalogResponse,
  StorefrontOverview,
} from '../types';

import { request } from './http';
export const providerApi = {
  // Google OAuth 2.0 & Google Cloud Platform
  getGoogleAuthStatus: () => request<GoogleAuthStatus>('/api/auth/status'),
  getGoogleAuthUrl: (scopeMode: 'identity' | 'gcp' = 'identity') =>
    request<{ url: string; redirectUri: string; scope: string }>(
      `/api/auth/url?scopeMode=${encodeURIComponent(scopeMode)}`,
    ),
  logoutGoogleAuth: () =>
    request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  getGcpOverview: () => request<GcpOverview>('/api/gcp/overview'),

  // Cloudflare Zone, DNS, R2 & Ecosystem (CRM, WhatsApp, Wallets)
  getCloudflareOverview: (domain?: string) =>
    request<CloudflareOverview>(
      `/api/cloudflare/overview${domain ? `?domain=${encodeURIComponent(domain)}` : ''}`,
    ),

  getCloudflareEcosystem: () => request<CloudflareEcosystemData>('/api/cloudflare/ecosystem'),

  syncCloudflareEcosystem: () =>
    request<{ ecosystem: CloudflareEcosystemData; state: EcosystemState }>('/api/cloudflare/sync', {
      method: 'POST',
    }),

  ensureCloudflareZone: (domain: string) =>
    request<{ zone: CloudflareZoneSummary; overview: CloudflareOverview }>('/api/cloudflare/zone/ensure', {
      method: 'POST',
      body: JSON.stringify({ domain }),
    }),

  createCloudflareDns: (payload: {
    zoneId: string;
    type: string;
    name: string;
    content: string;
    proxied: boolean;
  }) =>
    request<{ record: CloudflareDnsRecord }>('/api/cloudflare/dns', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteCloudflareDns: (zoneId: string, recordId: string) =>
    request<{ ok: boolean }>(`/api/cloudflare/dns/${zoneId}/${recordId}`, {
      method: 'DELETE',
    }),

  purgeCloudflareCache: (zoneId: string) =>
    request<{ ok: boolean }>('/api/cloudflare/cache/purge', {
      method: 'POST',
      body: JSON.stringify({ zoneId }),
    }),

  createR2Bucket: (name: string) =>
    request<{ ok: boolean }>('/api/cloudflare/r2/buckets', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  listR2Objects: (bucket: string) =>
    request<{ bucket: string; objects: CloudflareR2Object[] }>(
      `/api/cloudflare/r2/objects?bucket=${encodeURIComponent(bucket)}`,
    ),

  snapshotToR2: (bucket: string) =>
    request<{ ok: boolean; key: string; bucket: string }>('/api/cloudflare/r2/snapshot', {
      method: 'POST',
      body: JSON.stringify({ bucket }),
    }),

  // Polar.sh Verified Billing Gateway
  getPolarOverview: () => request<PolarOverview>('/api/polar/overview'),

  createPolarProduct: (payload: {
    organizationId: string;
    name: string;
    description?: string;
    priceUsdCents: number;
    recurringInterval?: 'month' | 'year' | null;
  }) =>
    request<{ product: PolarProduct; overview: PolarOverview }>('/api/polar/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createPolarCheckout: (payload: { productId: string; customerEmail?: string }) =>
    request<{ id: string; url: string; status: string }>('/api/polar/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Verified Storefront Catalog (Cloudflare KV + GitHub storefulhistorylnew)
  getStorefrontOverview: () => request<StorefrontOverview>('/api/storefront/overview'),

  syncStorefrontCatalog: () => request<StorefrontOverview>('/api/storefront/sync', { method: 'POST' }),

  queryStorefrontCatalog: (params: {
    q?: string;
    category?: string;
    maxPriceUsd?: number;
    limit?: number;
    offset?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.maxPriceUsd && params.maxPriceUsd > 0) qs.set('maxPriceUsd', String(params.maxPriceUsd));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    return request<StorefrontCatalogResponse>(`/api/storefront/catalog?${qs.toString()}`);
  },

  // Qatom Agentic Commerce & MCP Integration
  getQatomOverview: () => request<QatomOverview>('/api/qatom/overview'),

  testQatomCatalogSearch: (payload: {
    query?: string;
    kind?: 'digital' | 'services' | 'livetv';
    limit?: number;
  }) =>
    request<{ result: any; summary: string }>('/api/qatom/catalog-search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitQatomFeedback: (payload: { message: string; rating?: number }) =>
    request<{ result: any; summary: string }>('/api/qatom/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Meta Business Portfolio, Conversions API & WhatsApp Cloud API
  getMetaOverview: () => request<MetaOverview>('/api/meta/overview'),

  syncMetaAssets: () =>
    request<{ overview: MetaOverview; state: EcosystemState }>('/api/meta/sync', {
      method: 'POST',
    }),

  createMetaAdResource: (payload: MetaAdResourceInput, idempotencyKey: string) =>
    request<MetaAdResourceResult>('/api/meta/ads/resources', {
      method: 'POST',
      headers: { 'X-Client-Idempotent-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),

  sendMetaCapiEvent: (payload: {
    datasetId?: string;
    eventName: string;
    value?: number;
    currency?: string;
    email?: string;
    phone?: string;
    externalId?: string;
    eventSourceUrl?: string;
    actionSource?: string;
    testEventCode?: string;
  }) =>
    request<MetaCapiDispatchResult>('/api/meta/capi/event', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendMetaWhatsAppMessage: (payload: {
    phoneNumberId?: string;
    to: string;
    mode?: 'text' | 'template';
    body?: string;
    templateName?: string;
    languageCode?: string;
  }) =>
    request<MetaWhatsAppSendResult>('/api/meta/whatsapp/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
