import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, it } from 'vitest';
import { handleShopifyWebhook, SHOPIFY_WEBHOOK_PATH } from '../../server/worker/shopifyWebhook.ts';

const source = 'playbeatarena-shopify';
const shop = 'nazv-qds02p-vp.myshopify.com';
const secret = 'fixture-' + 'x'.repeat(32);
const migration = fs.readFileSync(
  new URL('../../migrations/0002_domain_integrations.sql', import.meta.url),
  'utf8',
);
const databases: DatabaseSync[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    admin_graphql_api_id: 'gid://shopify/Order/820982911946154508',
    test: false,
    financial_status: 'paid',
    created_at: '2026-12-27T10:00:00Z',
    updated_at: '2026-12-27T10:03:00Z',
    total_price_set: { shop_money: { amount: '123.45', currency_code: 'USD' } },
    customer: { email: 'not-a-real-customer@example.invalid', first_name: 'Fixture' },
    ...overrides,
  };
}

type SqlValue = string | number | null;

function setup(active = 1, permissions = ['order.created', 'order.paid']) {
  const sqlite = new DatabaseSync(':memory:');
  databases.push(sqlite);
  sqlite.exec(migration);
  sqlite
    .prepare(
      `INSERT INTO crm_domain_integrations
       (id, source_id, name, active, permitted_event_types, health_status,
        attributed_revenue, created_at, updated_at)
       VALUES ('fixture', ?, 'playbeat.live', ?, ?, 'pending', 0, 'fixture', 'fixture')`,
    )
    .run(source, active, JSON.stringify(permissions));

  const db = {
    prepare(sql: string) {
      return {
        bind(...values: SqlValue[]) {
          return { run: () => sqlite.prepare(sql).run(...values) };
        },
      };
    },
    async batch(statements: Array<{ run(): { changes: number | bigint } }>) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((statement) => ({
          success: true,
          meta: { changes: Number(statement.run().changes) },
        }));
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const env = {
    DB: db,
    SHOPIFY_WEBHOOK_SECRET: secret,
  } as unknown as CloudflareWorkerEnvironment;

  const events = () => sqlite.prepare('SELECT * FROM crm_integration_events ORDER BY event_type').all();
  const domain = () =>
    sqlite.prepare('SELECT * FROM crm_domain_integrations WHERE source_id = ?').get(source)!;
  return { sqlite, env, events, domain };
}

function delivery(
  body: string = JSON.stringify(fixture()),
  topic = 'orders/create',
  extra: Record<string, string> = {},
) {
  const hmac = crypto.createHmac('sha256', secret).update(body).digest('base64');
  return new Request(`https://org.playbeat.digital${SHOPIFY_WEBHOOK_PATH}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Hmac-Sha256': hmac,
      'X-Shopify-Shop-Domain': shop,
      'X-Shopify-Topic': topic,
      'X-Shopify-Webhook-Id': 'fixture-delivery-1',
      ...extra,
    },
    body,
  });
}

describe('Shopify Worker webhook', () => {
  it('authenticates exact raw bytes and stores only a redacted event', async () => {
    const { env, events, domain } = setup();
    const raw = JSON.stringify(fixture({ note: 'Unicode fixture: café' }), null, 2);
    const result = await handleShopifyWebhook(delivery(raw), env);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { received: true, duplicate: false });
    assert.equal(events().length, 1);
    const event = events()[0];
    assert.equal(event.event_type, 'order.created');
    assert.equal(event.source_domain, source);
    assert.equal(event.customer_id, null);
    assert.equal(event.occurred_at, '2026-12-27T10:00:00.000Z');
    const payload = JSON.parse(String(event.payload));
    assert.equal(payload.order_id, 'gid://shopify/Order/820982911946154508');
    assert.equal(payload.order_total, '123.45');
    assert.equal(payload.settlement_status, 'unverified');
    assert.equal(payload.currency, 'USD');
    assert.equal(payload.customer, undefined);
    assert.equal(payload.amount, undefined);
    assert.equal(String(event.payload).includes('example.invalid'), false);
    assert.equal(domain().order_count, 1);
    assert.equal(domain().health_status, 'connected');
    assert.equal(domain().attributed_revenue, 0);
  });

  it('deduplicates concurrent retries and different delivery IDs for the same order', async () => {
    const { env, events, domain } = setup();
    const results = await Promise.all([
      handleShopifyWebhook(delivery(), env),
      handleShopifyWebhook(delivery(undefined, 'orders/create', { 'X-Shopify-Webhook-Id': 'another' }), env),
      handleShopifyWebhook(delivery(), env),
    ]);
    const acks = await Promise.all(results.map((result) => result.json() as Promise<{ duplicate: boolean }>));
    assert.equal(acks.filter((ack) => ack.duplicate).length, 2);
    assert.equal(events().length, 1);
    assert.equal(domain().order_count, 1);
  });

  it('records an order-paid event without crediting revenue or incrementing order count', async () => {
    const { env, events, domain } = setup();
    assert.equal((await handleShopifyWebhook(delivery(undefined, 'orders/paid'), env)).status, 200);
    assert.equal(domain().order_count, 0);
    assert.equal((await handleShopifyWebhook(delivery(), env)).status, 200);
    assert.equal((await handleShopifyWebhook(delivery(undefined, 'orders/paid'), env)).status, 200);
    assert.deepEqual(
      events().map((event) => event.event_type),
      ['order.created', 'order.paid'],
    );
    assert.equal(domain().order_count, 1);
    assert.equal(domain().attributed_revenue, 0);
    assert.equal(JSON.parse(String(events()[1].payload)).settlement_status, 'unverified');
  });

  it('fails closed without the configured secret, correct store or valid signature', async () => {
    const { env, events } = setup();
    const noSecret = { ...env, SHOPIFY_WEBHOOK_SECRET: undefined };
    assert.equal((await handleShopifyWebhook(delivery(), noSecret)).status, 503);
    const wrongStore = delivery(undefined, 'orders/create', {
      'X-Shopify-Shop-Domain': 'other.myshopify.com',
    });
    assert.equal((await handleShopifyWebhook(wrongStore, env)).status, 401);
    const badSignature = delivery(undefined, 'orders/create', { 'X-Shopify-Hmac-Sha256': 'invalid' });
    assert.equal((await handleShopifyWebhook(badSignature, env)).status, 401);
    const wrongBody = delivery();
    const tampered = new Request(wrongBody.url, {
      method: 'POST',
      headers: wrongBody.headers,
      body: JSON.stringify(fixture({ financial_status: 'pending' })),
    });
    assert.equal((await handleShopifyWebhook(tampered, env)).status, 401);
    assert.equal(events().length, 0);
  });

  it('acknowledges test orders without creating production events or revenue', async () => {
    const { env, events, domain } = setup();
    const result = await handleShopifyWebhook(delivery(JSON.stringify(fixture({ test: true }))), env);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { received: true, ignored: 'test_order' });
    assert.equal(events().length, 0);
    assert.equal(domain().order_count, 0);
    assert.equal(domain().attributed_revenue, 0);
  });

  it('rejects malformed, non-USD, unsupported and unpaid-paid deliveries', async () => {
    const { env, events } = setup();
    const requests = [
      delivery('invalid json'),
      delivery(JSON.stringify(fixture({ test: undefined }))),
      delivery(
        JSON.stringify(fixture({ total_price_set: { shop_money: { amount: '99', currency_code: 'PKR' } } })),
      ),
      delivery(undefined, 'orders/updated'),
      delivery(JSON.stringify(fixture({ financial_status: 'pending' })), 'orders/paid'),
      delivery(JSON.stringify(fixture({ admin_graphql_api_id: 'gid://shopify/Product/1' }))),
      delivery(
        JSON.stringify(fixture({ total_price_set: { shop_money: { amount: '-1', currency_code: 'USD' } } })),
      ),
      delivery('[]'),
    ];
    for (const request of requests) {
      assert.equal((await handleShopifyWebhook(request, env)).status, 400);
    }
    assert.equal(events().length, 0);
  });

  it('bounds the streamed body and does not accept unsupported HTTP methods', async () => {
    const { env, events } = setup();
    const oversized = delivery(JSON.stringify(fixture({ note: 'x'.repeat(1024 * 1024) })));
    assert.equal((await handleShopifyWebhook(oversized, env)).status, 413);
    assert.equal((await handleShopifyWebhook(new Request('https://org.playbeat.digital'), env)).status, 405);
    assert.equal(events().length, 0);
  });

  it('rejects inactive sources and topics outside the registry allowlist', async () => {
    const inactive = setup(0);
    assert.equal((await handleShopifyWebhook(delivery(), inactive.env)).status, 503);
    assert.equal(inactive.events().length, 0);
    const partial = setup(1, ['order.created']);
    assert.equal((await handleShopifyWebhook(delivery(undefined, 'orders/paid'), partial.env)).status, 503);
    assert.equal(partial.events().length, 0);
  });

  it('returns a retryable error and rolls back when the database transaction fails', async () => {
    const { env, sqlite, events, domain } = setup();
    sqlite.exec(`CREATE TRIGGER fail_update BEFORE UPDATE ON crm_domain_integrations
                 BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    const failed = await handleShopifyWebhook(delivery(), env);
    assert.equal(failed.status, 503);
    assert.equal(events().length, 0);
    assert.equal(domain().order_count, 0);
    sqlite.exec('DROP TRIGGER fail_update');
    assert.equal((await handleShopifyWebhook(delivery(), env)).status, 200);
    assert.equal(events().length, 1);
  });
});
