import crypto from 'node:crypto';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, vi } from 'vitest';

/**
 * HTTP-level integration tests for the thin delegating route modules
 * server/routes/communications.ts, meta.ts, polar.ts and ai.ts (status-code
 * mapping, request parsing, audit persistence and exact response shapes).
 *
 * Hermetic by design: every outbound `fetch` is stubbed via vi.stubGlobal
 * behind a URL/method router, every provider credential comes from
 * vi.stubEnv (restored after each test), and DATABASE_URL stays unset.
 * server/ai.ts captures NVIDIA_API_KEY at module scope, so it is installed on
 * process.env BEFORE the dynamic `import('../../server.ts')` below (and removed
 * again in afterAll so nothing leaks to sibling test files in this worker).
 * The Express app singleton is created once per file; this file issues ~50
 * /api requests — far below the 300 req / 15 min rate-limit budget.
 * Inbound webhooks are signed: every POST to /api/communications/webhooks/*
 * carries an x-hub-signature-256 HMAC (keyed by the stubbed META_APP_SECRET)
 * computed over the exact JSON bytes sent.
 */

const previousNvidiaKey = process.env.NVIDIA_API_KEY;
process.env.NVIDIA_API_KEY = crypto.randomBytes(24).toString('hex');
export const { getExpressApp } = await import('../../server.ts');

afterAll(() => {
  if (previousNvidiaKey === undefined) delete process.env.NVIDIA_API_KEY;
  else process.env.NVIDIA_API_KEY = previousNvidiaKey;
});

/* ------------------------------------------------------------------ */
/* Fetch stub                                                          */
/* ------------------------------------------------------------------ */

type SimpleReply = { status?: number; body?: unknown; text?: string };
type FetchHandler = (url: string, init: any) => SimpleReply;

function makeRes(reply: SimpleReply) {
  const status = reply.status ?? 200;
  const text =
    reply.text !== undefined
      ? reply.text
      : typeof reply.body === 'string'
        ? reply.body
        : JSON.stringify(reply.body ?? '');
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof reply.body === 'string' ? JSON.parse(reply.body) : (reply.body ?? {})),
    text: async () => text,
  };
}

export function installFetch(
  handler: FetchHandler,
  override?: (url: string, init: any) => SimpleReply | undefined,
) {
  const mock = vi.fn(async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? input);
    return makeRes(override?.(url, init) ?? handler(url, init));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

export const GRAPH_SYSTEM_USER = '61594692800841';
export const WABA_ID = '98765432109876';
export const DATASET_ID = '123456789012345';
export const WA_PHONE_ID = '555444333222111';
export const WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');

/** HMAC-SHA256 `x-hub-signature-256` value over the exact raw request bytes,
 *  keyed by the stubbed META_APP_SECRET (mirrors the server's helper). */
function signBody(raw: string) {
  return 'sha256=' + crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw, 'utf8').digest('hex');
}

/** POST a webhook whose signature is computed over the exact JSON bytes sent
 *  (pre-stringified body + explicit Content-Type so the bytes are stable). */
export function postSignedWebhook(app: Express, provider: string, raw: string) {
  return request(app)
    .post(`/api/communications/webhooks/${provider}`)
    .set('Content-Type', 'application/json')
    .set('x-hub-signature-256', signBody(raw))
    .send(raw);
}

export const masterFetch: FetchHandler = (url, init) => {
  const method = String(init?.method || 'GET');

  // Meta Graph API (graph.facebook.com/v27.0).
  if (url.includes('graph.facebook.com')) {
    if (url.includes('me/permissions')) {
      return {
        body: {
          data: [
            { permission: 'pages_show_list', status: 'granted' },
            { permission: 'business_management', status: 'granted' },
          ],
        },
      };
    }
    if (url.includes('me/accounts')) {
      return {
        body: {
          data: [
            {
              id: '112233445566',
              name: 'Playbeat Digital',
              category: 'Company',
              fan_count: 1200,
              instagram_business_account: {
                id: '998877665544',
                username: 'playbeatdigital0',
                followers_count: 540,
                media_count: 42,
              },
            },
          ],
        },
      };
    }
    if (url.includes('assigned_whatsapp_business_accounts')) {
      return {
        body: {
          data: [
            {
              id: WABA_ID,
              name: 'PlayBeat Digital',
              currency: 'USD',
              account_review_status: 'APPROVED',
              phone_numbers: {
                data: [
                  {
                    id: WA_PHONE_ID,
                    display_phone_number: '+44 7700 900123',
                    verified_name: 'PlayBeat Digital',
                    quality_rating: 'GREEN',
                    code_verification_status: 'VERIFIED',
                  },
                ],
              },
            },
          ],
        },
      };
    }
    if (url.includes('assigned_product_catalogs')) {
      return {
        body: { data: [{ id: '445566778899', name: 'WhatsApp Product Catalog (#1)', product_count: 3 }] },
      };
    }
    if (url.endsWith('/events')) {
      return { body: { events_received: 1, fbtrace_id: 'TRACE-ROUTE-1' } };
    }
    if (url.endsWith('/messages')) {
      return { body: { messages: [{ id: 'wamid.ROUTE1' }], contacts: [{ wa_id: '447700900123' }] } };
    }
    if (url.includes(WABA_ID)) {
      return {
        body: {
          id: WABA_ID,
          name: 'PlayBeat Digital',
          currency: 'USD',
          account_review_status: 'APPROVED',
          phone_numbers: {
            data: [
              {
                id: WA_PHONE_ID,
                display_phone_number: '+44 7700 900123',
                verified_name: 'PlayBeat Digital',
                quality_rating: 'GREEN',
                code_verification_status: 'VERIFIED',
              },
            ],
          },
        },
      };
    }
    if (url.includes(DATASET_ID)) {
      return {
        body: {
          id: DATASET_ID,
          name: 'WhatsApp Marketing Message Event Sharing',
          last_fired_time: '2025-06-01T00:00:00Z',
        },
      };
    }
    if (url.includes(GRAPH_SYSTEM_USER)) {
      return { body: { id: GRAPH_SYSTEM_USER, name: 'PlayBeat System User' } };
    }
    if (url.includes('/me?fields=')) {
      return { body: { id: GRAPH_SYSTEM_USER, name: 'PlayBeat System User' } };
    }
    return { status: 404, body: {} };
  }

  // Resend (email).
  if (url.includes('api.resend.com/domains')) return { body: { data: [] } };
  if (url.includes('api.resend.com/emails')) return { body: { id: 're-route-0001' } };

  // Polar.sh verified gateway (api.polar.sh/v1).
  if (url.includes('api.polar.sh')) {
    if (url.includes('/organizations')) {
      return {
        body: {
          items: [
            {
              id: 'org-uuid-1234',
              name: 'PlayBeat Digital',
              slug: 'playbeat-digital',
              email: 'billing@playbeat.digital',
              status: 'active',
              default_presentment_currency: 'usd',
              created_at: '2025-01-01T00:00:00Z',
              details_submitted_at: '2025-01-02T00:00:00Z',
            },
          ],
        },
      };
    }
    if (method === 'POST' && url.includes('/products')) {
      return {
        body: {
          id: 'prod-route-5678',
          name: 'Route Layer Product',
          description: 'Created by the route test',
          is_recurring: true,
          is_archived: false,
          organization_id: 'org-uuid-1234',
          created_at: '2025-06-01T00:00:00Z',
          prices: [
            {
              id: 'price-route-1',
              amount_type: 'fixed',
              price_amount: 1500,
              price_currency: 'usd',
              recurring_interval: 'month',
            },
          ],
        },
      };
    }
    if (url.includes('/products')) {
      return {
        body: {
          items: [
            {
              id: 'prod-uuid-1234',
              name: 'PlayBeat Complete',
              description: 'Complete ecosystem license',
              is_recurring: false,
              is_archived: false,
              organization_id: 'org-uuid-1234',
              created_at: '2025-05-01T00:00:00Z',
              prices: [{ id: 'price-1', amount_type: 'fixed', price_amount: 500, price_currency: 'usd' }],
            },
          ],
        },
      };
    }
    if (url.includes('/orders')) {
      return {
        body: {
          items: [
            {
              id: 'ord-route-0001',
              total_amount: 500,
              currency: 'usd',
              status: 'confirmed',
              product_id: 'prod-uuid-1234',
              customer: { email: 'buyer@example.org' },
              created_at: '2025-06-01T00:00:00Z',
            },
          ],
        },
      };
    }
    if (method === 'POST' && url.includes('/checkouts')) {
      return {
        body: { id: 'co-route-0001', url: 'https://checkout.polar.example/c/co-route-0001', status: 'open' },
      };
    }
    return { status: 404, body: {} };
  }

  // NVIDIA chat completions (server/ai.ts).
  if (url.includes('integrate.api.nvidia.com')) {
    return { body: { choices: [{ message: { content: '{"summary":"Default insights."}' } }] } };
  }

  return { status: 404, body: {} };
};

/** Stubs only the NVIDIA chat-completions endpoint with the given content. */
export function stubNvidia(content: string) {
  installFetch(() => ({ status: 200, body: { choices: [{ message: { content } }] } }));
}
