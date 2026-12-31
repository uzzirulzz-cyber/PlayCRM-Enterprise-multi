/* global Response, URL, TextDecoder -- Web platform APIs shared by Node and Workers. */
import { Buffer } from 'node:buffer';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUR = /^[A-Z]{3}$/;
const EVENT_ID = /^[A-Za-z0-9_-]{1,120}$/;
const reply = (status, code) =>
  Response.json({ status: code, counted: false }, { status, headers: { 'cache-control': 'no-store' } });
export async function receivePolar(request, config, store, now = Date.now()) {
  if (
    !['/api/polar/webhook', '/api/flow/webhooks/polar'].includes(new URL(request.url).pathname) ||
    request.method !== 'POST'
  )
    return reply(404, 'not_found');
  if (
    !config.secret ||
    !UUID.test(config.organizationId) ||
    config.apiVersion !== '2026-10' ||
    !['standard', 'legacy'].includes(config.scheme) ||
    !['staging', 'live'].includes(config.environment)
  )
    return reply(503, 'not_configured');
  const h = request.headers,
    id = h.get('webhook-id') || '',
    ts = h.get('webhook-timestamp') || '',
    signature = h.get('webhook-signature') || '';
  if (
    !EVENT_ID.test(id) ||
    !/^\d{1,12}$/.test(ts) ||
    Math.abs(now / 1000 - Number(ts)) > 300 ||
    signature.length > 1024
  )
    return reply(403, 'invalid_signature');
  if (h.get('webhook-api-version') !== config.apiVersion) return reply(400, 'unsupported_version');
  const encoded = config.secret.replace(/^whsec_/, '');
  if (
    config.scheme === 'standard' &&
    (!config.secret.startsWith('whsec_') ||
      !/^([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))
  )
    return reply(503, 'not_configured');
  const key =
    config.scheme === 'standard' ? Buffer.from(encoded, 'base64') : Buffer.from(config.secret, 'utf8');
  if (!key.length) return reply(503, 'not_configured');
  const maxBytes = 256000;
  if (Number(request.headers.get('content-length') || 0) > maxBytes) return reply(413, 'invalid_size');
  let raw;
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply(400, 'invalid_body');
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > maxBytes) {
          await reader.cancel();
          return reply(413, 'invalid_size');
        }
        chunks.push(Buffer.from(chunk.value));
      }
    } finally {
      reader.releaseLock();
    }
    raw = Buffer.concat(chunks, size);
  } catch {
    return reply(400, 'invalid_body');
  }
  if (!raw.length) return reply(400, 'invalid_body');
  const expected = createHmac('sha256', key)
    .update(Buffer.from(id + '.' + ts + '.', 'utf8'))
    .update(raw)
    .digest();
  const valid = signature.split(/\s+/).some((v) => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(v)) return false;
    const got = Buffer.from(v.slice(3), 'base64');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!valid) return reply(403, 'invalid_signature');
  let event;
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    return reply(400, 'invalid_body');
  }
  if (event?.api_version !== config.apiVersion || !['order.paid', 'order.refunded'].includes(event?.type))
    return reply(400, 'unsupported_event');
  const d = event.data;
  if (
    !d ||
    !UUID.test(d.id) ||
    !UUID.test(d.organization_id) ||
    d.organization_id !== config.organizationId ||
    !UUID.test(d.checkout_id) ||
    typeof d.currency !== 'string' ||
    !Number.isSafeInteger(d.total_amount) ||
    d.total_amount <= 0 ||
    !Number.isFinite(Date.parse(event.timestamp))
  )
    return reply(403, 'invalid_merchant_or_order');
  const currency = d.currency.toUpperCase();
  if (!CUR.test(currency)) return reply(400, 'invalid_currency');
  if (event.type === 'order.paid' && d.status !== 'paid') return reply(400, 'invalid_order_status');
  if (event.type === 'order.refunded' && !['refunded', 'partially_refunded'].includes(d.status))
    return reply(400, 'invalid_order_status');
  const digest = createHash('sha256').update(raw).digest('hex');
  try {
    const result = await store.persist({
      environment: config.environment,
      merchantId: config.organizationId,
      eventId: id,
      orderId: d.id,
      checkoutId: d.checkout_id,
      currency,
      totalMinor: d.total_amount,
      type: event.type,
      occurredAt: new Date(event.timestamp).toISOString(),
      digest,
    });
    if (result === 'inserted' || result === 'duplicate') return reply(202, result);
    if (result === 'conflict') return reply(409, 'conflicting_event');
    return reply(409, 'unmatched_order');
  } catch {
    return reply(503, 'receipt_store_unavailable');
  }
}
