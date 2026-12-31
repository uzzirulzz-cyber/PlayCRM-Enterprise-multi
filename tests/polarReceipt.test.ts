import { createHmac, randomUUID, randomBytes } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { receivePolar } from '../server/polarReceipt.mjs';
const merchant = randomUUID(),
  order = randomUUID(),
  checkout = randomUUID(),
  key = randomBytes(32);
const now = Date.parse('2026-12-26T00:00:00Z'),
  stamp = String(now / 1000);
const config = {
  secret: 'whsec_' + key.toString('base64'),
  organizationId: merchant,
  apiVersion: '2026-10',
  scheme: 'standard',
  environment: 'staging',
};
const event = {
  type: 'order.paid',
  timestamp: new Date(now).toISOString(),
  api_version: '2026-10',
  data: {
    id: order,
    organization_id: merchant,
    checkout_id: checkout,
    currency: 'usd',
    total_amount: 1000,
    status: 'paid',
  },
};
function request(e = event, ts = stamp, sig?: string, secret = key) {
  const raw = JSON.stringify(e),
    id = 'evt_1';
  return new Request('https://fixture.invalid/api/polar/webhook', {
    method: 'POST',
    body: raw,
    headers: {
      'webhook-id': id,
      'webhook-timestamp': ts,
      'webhook-api-version': '2026-10',
      'webhook-signature':
        sig ??
        'v1,' +
          createHmac('sha256', secret)
            .update(id + '.' + ts + '.' + raw)
            .digest('base64'),
    },
  });
}
describe('Polar signed receipt protocol', () => {
  it('never acknowledges missing/invalid/stale headers or unknown merchant', async () => {
    let calls = 0;
    const store = {
      persist: async () => {
        calls++;
        return 'inserted';
      },
    };
    for (const req of [
      request(event, stamp, ''),
      request(event, stamp, 'v1,wrong'),
      request(event, String(Number(stamp) - 301)),
      request(event, String(Number(stamp) + 301)),
      request({ ...event, data: { ...event.data, organization_id: randomUUID() } }),
    ])
      expect((await receivePolar(req, config, store, now)).status).toBe(403);
    expect(calls).toBe(0);
  });
  it('only returns 2xx after awaited durable insertion or exact replay', async () => {
    let stored = false;
    const result = await receivePolar(
      request(),
      config,
      {
        persist: async () => {
          await Promise.resolve();
          stored = true;
          return 'inserted';
        },
      },
      now,
    );
    expect(stored).toBe(true);
    expect(result.status).toBe(202);
    expect((await result.json()).counted).toBe(false);
    expect(
      (
        await receivePolar(
          request(),
          config,
          {
            persist: async () => {
              throw Error('fixture failure');
            },
          },
          now,
        )
      ).status,
    ).toBe(503);
    expect((await receivePolar(request(), config, { persist: async () => 'conflict' }, now)).status).toBe(
      409,
    );
  });
  it('requires explicitly selected legacy signing scheme; no implicit fallback', async () => {
    const secret = 'whsec_synthetic_legacy_fixture';
    const store = { persist: async () => 'inserted' };
    expect(
      (
        await receivePolar(
          request(event, stamp, undefined, Buffer.from(secret)),
          { ...config, secret, scheme: 'legacy' },
          store,
          now,
        )
      ).status,
    ).toBe(202);
    expect(
      (await receivePolar(request(event, stamp, undefined, Buffer.from(secret)), config, store, now)).status,
    ).toBe(403);
  });
  it('rejects unsupported version, missing secret and unpaid order status', async () => {
    const store = { persist: async () => 'inserted' };
    expect((await receivePolar(request(), { ...config, secret: '' }, store, now)).status).toBe(503);
    expect(
      (await receivePolar(request({ ...event, api_version: '2026-04' }), config, store, now)).status,
    ).toBe(400);
    expect(
      (
        await receivePolar(
          request({ ...event, data: { ...event.data, status: 'pending' } }),
          config,
          store,
          now,
        )
      ).status,
    ).toBe(400);
  });
});
