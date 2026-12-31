import type { CloudflareWhatsAppStatus, MetaDeclaredAsset } from '../../src/types.ts';

export const META_GRAPH_VERSION = 'v27.0';
export const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
export const SAFE_META_ID_RE = /^[0-9]{5,32}$/;
export const SAFE_PHONE_RE = /^[0-9]{7,16}$/;
export const ALLOWED_CAPI_EVENTS = new Set([
  'Purchase',
  'Lead',
  'InitiateCheckout',
  'ViewContent',
  'CompleteRegistration',
  'Contact',
]);
export const ALLOWED_ACTION_SOURCES = new Set(['website', 'business_messaging', 'system_generated', 'app']);

export const ADMIN_DECLARED_ASSETS: Array<Omit<MetaDeclaredAsset, 'verificationStatus' | 'verifiedId'>> = [
  { category: 'Facebook Page', name: 'Playbeat Digital', accessLevel: 'Full access' },
  { category: 'Lead Access', name: 'Playbeat Digital', accessLevel: 'Manage leads' },
  { category: 'Instagram Account', name: 'playbeatdigital0', accessLevel: 'Full access' },
  { category: 'Catalog', name: 'WhatsApp Product Catalog (#1)', accessLevel: 'Full access' },
  { category: 'Catalog', name: 'WhatsApp Product Catalog (#2)', accessLevel: 'Full access' },
  { category: 'App', name: 'Consumer', accessLevel: 'Full access' },
  { category: 'App', name: 'PlaybeatLive', accessLevel: 'Full access' },
  { category: 'App', name: 'MyPlaybeat', accessLevel: 'Full access' },
  { category: 'App', name: 'Playbeat Digital', accessLevel: 'Full access' },
  { category: 'App', name: 'PB WA', accessLevel: 'Full access' },
  { category: 'Pixel', name: 'fd', accessLevel: 'Full access' },
  { category: 'Pixel', name: 'improv', accessLevel: 'Full access' },
  {
    category: 'Pixel',
    name: 'WhatsApp Marketing Message Event Sharing',
    accessLevel: 'Full access',
  },
  { category: 'Pixel', name: 'Consumer', accessLevel: 'Full access' },
  { category: 'WhatsApp Account', name: 'Playbeat Digital', accessLevel: 'Full access' },
  { category: 'WhatsApp Account', name: 'unknown', accessLevel: 'Full access' },
  { category: 'Messaging Account', name: 'Playbeatdigital', accessLevel: 'Full access' },
  { category: 'Messaging Account', name: 'Playbeat Digital', accessLevel: 'Full access' },
  { category: 'Messaging Account', name: 'playbeatarena', accessLevel: 'Full access' },
  {
    category: 'Dataset',
    name: 'WhatsApp Marketing Message Event Sharing',
    accessLevel: 'Full access',
  },
  { category: 'Dataset', name: 'Consumer', accessLevel: 'Full access' },
  { category: 'Dataset', name: 'fd', accessLevel: 'Full access' },
  { category: 'Dataset', name: 'improv', accessLevel: 'Full access' },
  { category: 'Creative Folder', name: 'fggg', accessLevel: 'Full access' },
];

export function getMetaEnvConfig(cfWhatsApp?: CloudflareWhatsAppStatus | null) {
  const accessToken = (process.env['META_ACCESS_TOKEN'] || '').trim();
  const systemUserId = (process.env['META_SYSTEM_USER_ID'] || '61594692800841').trim();
  const businessId = (process.env['META_BUSINESS_ID'] || '').trim();
  const wabaId = (process.env['META_WABA_ID'] || cfWhatsApp?.wabaId || '').trim();
  const waPhoneNumberId = (
    process.env['META_WA_PHONE_NUMBER_ID'] ||
    cfWhatsApp?.waPhoneNumberId ||
    ''
  ).trim();
  const datasetId = (
    process.env['META_DATASET_ID'] ||
    cfWhatsApp?.datasetId ||
    cfWhatsApp?.metaDatasetId ||
    ''
  ).trim();
  const pixelId = (process.env['META_PIXEL_ID'] || '').trim();
  const pageId = (process.env['META_PAGE_ID'] || '').trim();
  const igAccountId = (process.env['META_IG_ACCOUNT_ID'] || '').trim();
  const catalogId = (process.env['META_CATALOG_ID'] || '').trim();

  const sourceParts: string[] = [];
  if (
    process.env['META_WABA_ID'] ||
    process.env['META_DATASET_ID'] ||
    process.env['META_WA_PHONE_NUMBER_ID']
  ) {
    sourceParts.push('Server Env Secrets');
  }
  if (
    cfWhatsApp?.wabaId ||
    cfWhatsApp?.waPhoneNumberId ||
    cfWhatsApp?.datasetId ||
    cfWhatsApp?.metaDatasetId
  ) {
    sourceParts.push('Cloudflare KV (pb:meta:config:v1)');
  }
  if (sourceParts.length === 0) {
    sourceParts.push('Pending Server Env / KV IDs');
  }

  return {
    accessToken,
    systemUserId,
    businessId,
    wabaId,
    waPhoneNumberId,
    datasetId,
    pixelId,
    pageId,
    igAccountId,
    catalogId,
    source: sourceParts.join(' + '),
  };
}
