import express, { type Express } from 'express';
import { getRelationalDb, type RelationalDb } from './db/relational.ts';
import { receivePolar } from './polarReceipt.mjs';

const PATHS = new Set(['/api/polar/webhook', '/api/flow/webhooks/polar']);
export function isPolarReceiptRoute(method: string, path: string): boolean {
  return method === 'POST' && PATHS.has(path);
}
function unavailable(): Response {
  return Response.json(
    { status: 'receipt_receiver_disabled', counted: false },
    { status: 503, headers: { 'cache-control': 'no-store' } },
  );
}
type Receipt = {
  environment: string;
  merchantId: string;
  eventId: string;
  orderId: string;
  checkoutId: string;
  currency: string;
  totalMinor: number;
  type: string;
  occurredAt: string;
  digest: string;
};
export function makeReceiptStore(db: RelationalDb) {
  return {
    async persist(x: Receipt) {
      const keys = [x.environment, x.merchantId, x.eventId];
      const read = () =>
        db
          .prepare(
            'SELECT payload_sha256 FROM polar_inbound_receipts WHERE environment=? AND merchant_id=? AND event_id=?',
          )
          .bind(...keys)
          .first<{ payload_sha256: string }>();
      const old = await read();
      if (old) return old.payload_sha256 === x.digest ? 'duplicate' : 'conflict';
      const result = await db
        .prepare(
          `INSERT INTO polar_inbound_receipts(environment,merchant_id,event_id,order_id,checkout_id,tenant_id,approved_quote_ref,currency,total_minor,event_type,occurred_at,payload_sha256)
      SELECT environment,merchant_id,?,order_id,checkout_id,tenant_id,approved_quote_ref,currency,total_minor,?,?,?
      FROM polar_verified_order_bindings WHERE environment=? AND merchant_id=? AND order_id=? AND checkout_id=? AND currency=? AND total_minor=?
      ON CONFLICT(environment,merchant_id,event_id) DO NOTHING`,
        )
        .bind(
          x.eventId,
          x.type,
          x.occurredAt,
          x.digest,
          x.environment,
          x.merchantId,
          x.orderId,
          x.checkoutId,
          x.currency,
          x.totalMinor,
        )
        .run();
      if (!result.success) throw Error('receipt insert failed');
      const saved = await read();
      if (!saved) return 'unmatched';
      if (saved.payload_sha256 !== x.digest) return 'conflict';
      return result.meta.changes === 1 ? 'inserted' : 'duplicate';
    },
  };
}
type ReceiptEnv = Record<string, unknown>;
export async function handlePolarReceiptRequest(request: Request, env: ReceiptEnv): Promise<Response> {
  // Intentionally staging-only. No environment variable can enable live processing.
  if (env.POLAR_RECEIPT_MODE !== 'staging') return unavailable();
  try {
    return await receivePolar(
      request,
      {
        secret: typeof env.POLAR_WEBHOOK_SECRET === 'string' ? env.POLAR_WEBHOOK_SECRET : '',
        organizationId: typeof env.POLAR_ORGANIZATION_ID === 'string' ? env.POLAR_ORGANIZATION_ID : '',
        apiVersion: env.POLAR_WEBHOOK_API_VERSION,
        scheme: env.POLAR_WEBHOOK_SIGNING_SCHEME,
        environment: 'staging',
      },
      makeReceiptStore(getRelationalDb(env)),
    );
  } catch {
    return unavailable();
  }
}
export function installPolarReceiptRoutes(app: Express, env: ReceiptEnv): void {
  const raw = express.raw({ type: () => true, limit: '256kb', inflate: false });
  // Must run before JSON parsing, auth middleware, and request logging.
  app.use((req, res, next) => {
    if (!isPolarReceiptRoute(req.method, req.path)) return next();
    if (env.POLAR_RECEIPT_MODE !== 'staging')
      return res.status(503).json({ status: 'receipt_receiver_disabled', counted: false });
    raw(req, res, async (error?: unknown) => {
      if (error || !Buffer.isBuffer(req.body))
        return res.status(400).json({ status: 'invalid_body', counted: false });
      try {
        const headers = new Headers();
        for (const key of ['webhook-id', 'webhook-timestamp', 'webhook-signature', 'webhook-api-version']) {
          const value = req.headers[key];
          if (typeof value === 'string') headers.set(key, value);
        }
        const result = await handlePolarReceiptRequest(
          new Request('https://receiver.invalid' + req.path, {
            method: 'POST',
            body: new Uint8Array(req.body),
            headers,
          }),
          env,
        );
        res.setHeader('cache-control', 'no-store');
        return res.status(result.status).json(await result.json());
      } catch {
        return res.status(503).json({ status: 'receipt_receiver_disabled', counted: false });
      }
    });
  });
}
