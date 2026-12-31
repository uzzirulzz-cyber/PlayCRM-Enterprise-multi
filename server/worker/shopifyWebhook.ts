// Shopify HTTPS webhook ingestion for the single PlayBeat Digital storefront.
// This Worker-only endpoint never treats an order's paid flag as a bank settlement.
import crypto from 'node:crypto';

export const SHOPIFY_WEBHOOK_PATH = '/api/shopify/webhooks/orders';
const SHOP = 'nazv-qds02p-vp.myshopify.com';
const SOURCE = 'playbeatarena-shopify';
const SITE = 'https://playbeat.live';
const MAX_BODY_BYTES = 1024 * 1024;

type ShopifyEventType = 'order.created' | 'order.paid';
type JsonObject = Record<string, unknown>;

function response(status: number, body: JsonObject): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Bound the actual stream length rather than trusting Content-Length.
async function readBody(request: Request): Promise<Buffer | null> {
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

function signatureValid(raw: Buffer, signature: string, secret: string): boolean {
  // An HMAC-SHA256 is exactly 32 bytes, represented by 44 base64 characters.
  if (!/^[A-Za-z0-9+/]{43}=$/.test(signature)) return false;
  const presented = Buffer.from(signature, 'base64');
  const expected = crypto.createHmac('sha256', secret).update(raw).digest();
  return presented.length === expected.length && crypto.timingSafeEqual(presented, expected);
}

function eventTypeForTopic(topic: string | null): ShopifyEventType | null {
  if (topic === 'orders/create') return 'order.created';
  if (topic === 'orders/paid') return 'order.paid';
  return null;
}

function signedTimestamp(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return fallback;
  return new Date(value).toISOString();
}

function normalizeOrder(body: JsonObject, eventType: ShopifyEventType, deliveryId: string, now: string) {
  const orderGid = body.admin_graphql_api_id;
  if (typeof orderGid !== 'string' || !/^gid:\/\/shopify\/Order\/[1-9]\d{0,19}$/.test(orderGid)) {
    return null;
  }
  const status = body.financial_status;
  if (typeof status !== 'string' || !/^[a-z_]{1,32}$/.test(status)) return null;
  if (eventType === 'order.paid' && status !== 'paid') return null;
  const priceSet = body.total_price_set;
  const money = isObject(priceSet) ? priceSet.shop_money : null;
  if (!isObject(money) || money.currency_code !== 'USD') return null;
  const amount = money.amount;
  if (typeof amount !== 'string' || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(amount)) return null;

  // Keep the amount as an exact decimal string. Never persist customer names,
  // emails, addresses, full order payloads, or a recognized revenue amount.
  return {
    eventId: `shopify:${SOURCE}:${eventType}:${orderGid.split('/').at(-1)}`,
    occurredAt: signedTimestamp(eventType === 'order.created' ? body.created_at : body.updated_at, now),
    payload: {
      provider: 'shopify',
      shop: SHOP,
      order_id: orderGid,
      delivery_id: deliveryId,
      financial_status: status,
      order_total: amount,
      currency: 'USD',
      settlement_status: 'unverified',
    },
  };
}

export async function handleShopifyWebhook(
  request: Request,
  env: CloudflareWorkerEnvironment,
): Promise<Response> {
  if (request.method !== 'POST') return response(405, { error: 'Method not allowed.' });
  const secret = env.SHOPIFY_WEBHOOK_SECRET;
  if (typeof secret !== 'string' || secret.length < 16) {
    return response(503, { error: 'Shopify webhook not configured.' });
  }
  const signature = request.headers.get('x-shopify-hmac-sha256') || '';
  if (request.headers.get('x-shopify-shop-domain') !== SHOP || !signature) {
    return response(401, { error: 'Shopify authentication failed.' });
  }

  let raw: Buffer | null;
  try {
    raw = await readBody(request);
  } catch {
    return response(400, { error: 'Unreadable request body.' });
  }
  if (raw === null) return response(413, { error: 'Request body too large.' });
  if (!signatureValid(raw, signature, secret)) {
    return response(401, { error: 'Shopify authentication failed.' });
  }

  const eventType = eventTypeForTopic(request.headers.get('x-shopify-topic'));
  const deliveryId = request.headers.get('x-shopify-webhook-id') || '';
  if (!eventType || !/^[a-zA-Z0-9:_-]{1,128}$/.test(deliveryId)) {
    return response(400, { error: 'Unsupported Shopify delivery.' });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    return response(400, { error: 'Invalid JSON.' });
  }
  if (!isObject(body)) return response(400, { error: 'Invalid order payload.' });
  if (body.test === true) return response(200, { received: true, ignored: 'test_order' });
  if (body.test !== false) return response(400, { error: 'Missing order test flag.' });

  const now = new Date().toISOString();
  const event = normalizeOrder(body, eventType, deliveryId, now);
  if (!event) return response(400, { error: 'Invalid order payload.' });

  const db = env.DB;
  if (!db?.batch) return response(503, { error: 'Shopify event storage unavailable.' });

  try {
    // One D1 transaction: gate on the registered source and topic, deduplicate
    // per business order + event type (even across separate subscriptions),
    // and derive the order count from durable events rather than incrementing
    // an in-memory snapshot. No payment event changes attributed revenue.
    const insert = db
      .prepare(
        `INSERT INTO crm_integration_events
          (id, event_id, event_type, source_domain, source_site, occurred_at,
           customer_id, lead_id, payload, received_at, processed)
         SELECT ?, ?, ?, source_id, ?, ?, NULL, NULL, ?, ?, 0
         FROM crm_domain_integrations
         WHERE source_id = ? AND active = 1
           AND EXISTS (SELECT 1 FROM json_each(permitted_event_types) WHERE value = ?)
         ON CONFLICT(event_id) DO NOTHING`,
      )
      .bind(
        `EVT-${crypto.randomUUID()}`,
        event.eventId,
        eventType,
        SITE,
        event.occurredAt,
        JSON.stringify(event.payload),
        now,
        SOURCE,
        eventType,
      );
    const update = db
      .prepare(
        `UPDATE crm_domain_integrations
         SET order_count = (SELECT COUNT(*) FROM crm_integration_events
                           WHERE source_domain = ? AND event_type = 'order.created'),
             last_successful_event = ?, health_status = 'connected', updated_at = ?
         WHERE source_id = ? AND active = 1
           AND EXISTS (SELECT 1 FROM json_each(permitted_event_types) WHERE value = ?)
           AND EXISTS (SELECT 1 FROM crm_integration_events
                       WHERE event_id = ? AND source_domain = ? AND event_type = ?)`,
      )
      .bind(SOURCE, now, now, SOURCE, eventType, event.eventId, SOURCE, eventType);
    const results = await db.batch([insert, update]);
    if (results.length !== 2 || results.some((result) => !result.success)) {
      return response(503, { error: 'Shopify event storage unavailable.' });
    }
    if (results[1].meta?.changes !== 1) {
      return response(503, { error: 'Shopify domain or event type not enabled.' });
    }
    return response(200, { received: true, duplicate: results[0].meta?.changes === 0 });
  } catch {
    // Do not echo query text, body, signatures or credentials into logs or responses.
    return response(503, { error: 'Shopify event storage unavailable.' });
  }
}
