// src/types/meta.ts — Meta (Facebook/Instagram/WhatsApp) integration types
// Extracted from src/types.ts (Phase 1: module separation)

export interface MetaGraphDiagnosticError {
  endpoint: string;
  message: string;
  type: string;
  code: number | null;
  subcode: number | null;
  fbtraceId?: string;
}

export interface MetaDeclaredAsset {
  category:
    | 'Facebook Page'
    | 'Instagram Account'
    | 'Catalog'
    | 'App'
    | 'Pixel'
    | 'Dataset'
    | 'WhatsApp Account'
    | 'Messaging Account'
    | 'Creative Folder'
    | 'Lead Access';
  name: string;
  accessLevel: string;
  verificationStatus: 'verified_live' | 'assigned_in_meta' | 'declared_unverified';
  verifiedId?: string;
}

export interface MetaVerifiedPage {
  id: string;
  name: string;
  category?: string;
  fanCount?: number;
  instagramAccount?: {
    id: string;
    username: string;
    followersCount?: number;
    mediaCount?: number;
  } | null;
}

export interface MetaVerifiedWaba {
  id: string;
  name: string;
  currency?: string;
  reviewStatus?: string;
  phoneNumbers: Array<{
    id: string;
    displayPhoneNumber: string;
    verifiedName: string;
    qualityRating?: string;
    codeVerificationStatus?: string;
  }>;
}

export interface MetaVerifiedCatalog {
  id: string;
  name: string;
  productCount?: number;
}

export interface MetaOverview {
  verifiedAt: string;
  graphApiVersion: string;
  tokenConfigured: boolean;
  tokenHashPrefix: string | null;
  systemUser: {
    id: string;
    name: string;
    role: string;
    verifiedLive: boolean;
    liveName?: string;
    liveId?: string;
  };
  configuredIds: {
    wabaId: string;
    waPhoneNumberId: string;
    datasetId: string;
    pixelId: string;
    pageId: string;
    igAccountId: string;
    catalogId: string;
    source: string;
  };
  graphStatus: 'verified' | 'blocked' | 'unconfigured' | 'error';
  graphError: MetaGraphDiagnosticError | null;
  permissions: Array<{ permission: string; status: string }>;
  verifiedPages: MetaVerifiedPage[];
  verifiedWabas: MetaVerifiedWaba[];
  verifiedApps: Array<{ id: string; name: string }>;
  verifiedPixels: Array<{ id: string; name: string; tasks?: string[] }>;
  verifiedDatasets: Array<{ id: string; name: string; lastFiredTime?: string }>;
  verifiedCreativeFolders: Array<{ id: string; name: string; tasks?: string[] }>;
  verifiedLeadAccess: { pageId: string; systemUserId: string; tasks: string[] } | null;
  verifiedCatalogs: MetaVerifiedCatalog[];
  verifiedDataset: {
    id: string;
    name: string;
    lastFiredTime?: string;
  } | null;
  declaredPortfolioAssets: MetaDeclaredAsset[];
}

export type MetaSpecialAdCategory =
  | 'NONE'
  | 'HOUSING'
  | 'EMPLOYMENT'
  | 'CREDIT'
  | 'ISSUES_ELECTIONS_POLITICS';

export type MetaAdResourceInput =
  | {
      resource: 'campaign';
      adAccountId: string;
      name: string;
      specialAdCategory: MetaSpecialAdCategory;
    }
  | {
      resource: 'adset';
      adAccountId: string;
      campaignId: string;
      name: string;
      dailyBudget: number;
      bidAmount: number;
      country: string;
    }
  | {
      resource: 'creative';
      adAccountId: string;
      pageId: string;
      name: string;
      destinationUrl: string;
      imageUrl: string;
      primaryText: string;
      headline: string;
      description?: string;
    }
  | {
      resource: 'ad';
      adAccountId: string;
      adSetId: string;
      creativeId: string;
      name: string;
    };

export type MetaAdResourceResult =
  | { ok: true; resource: MetaAdResourceInput['resource']; id: string }
  | { ok: false; resource: MetaAdResourceInput['resource']; error: MetaGraphDiagnosticError };

export interface MetaCapiDispatchResult {
  ok: boolean;
  datasetId: string;
  eventName: string;
  eventId: string;
  eventsReceived: number;
  fbtraceId?: string;
  error?: MetaGraphDiagnosticError;
}

export interface MetaWhatsAppSendResult {
  ok: boolean;
  phoneNumberId: string;
  to: string;
  messageId?: string;
  waId?: string;
  error?: MetaGraphDiagnosticError;
}
