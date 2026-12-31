import type { NextFunction, Request, Response } from 'express';

/**
 * Cross-origin request guard for state-changing /api requests.
 *
 * Most /api routes in this codebase are operator endpoints without per-route
 * authentication (the Workers deployment gates them behind the site PIN layer
 * and Node/Vercel deployments rely on network controls). Because the OAuth
 * session cookie is set with `SameSite=None` (required for the iframe-based
 * Google OAuth popup), browsers WILL attach it to cross-site POSTs, which
 * makes those routes CSRF-reachable.
 *
 * Defense: for mutating methods, when the browser discloses an Origin (or
 * Referer) header, require it to match the deployed application origin
 * (APP_URL). In non-production environments localhost dev origins are also
 * accepted so the Vite dev server (5173) can talk to the API (3000).
 *
 * - Requests without Origin/Referer (curl, server-to-server, supertest) pass
 *   through; webhook endpoints verify their own HMAC signatures.
 * - Webhook endpoints are exempt here because Meta/WhatsApp deliver them
 *   cross-origin by design and they are fail-closed signature-verified
 *   (server/communications/webhook.ts).
 */

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const WEBHOOK_PREFIXES = [
  '/communications/webhooks', // mounted under /api — req.path is relative
  '/lp/webhooks/meta',
];

// /auth/logout performs its own allowlisted origin check (server/routes/auth.ts).
const ORIGIN_SELF_GUARDED_PREFIXES = ['/auth/logout'];

function allowedOrigins(): string[] {
  const appUrl = (process.env['APP_URL'] || 'http://localhost:3000').replace(/\/+$/, '');
  const origins = [new URL(appUrl).origin];
  if (process.env['NODE_ENV'] !== 'production') {
    origins.push('http://localhost:5173', 'http://127.0.0.1:5173');
  }
  return origins;
}

function requestOrigin(req: Request): string | undefined {
  const origin = req.headers['origin'];
  if (typeof origin === 'string' && origin.length > 0 && origin !== 'null') {
    return origin;
  }
  const referer = req.headers['referer'];
  if (typeof referer === 'string' && referer.length > 0) {
    try {
      return new URL(referer).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function enforceApiOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) return next();
  if (typeof req.path === 'string' && WEBHOOK_PREFIXES.some((p) => req.path.startsWith(p))) {
    return next();
  }
  if (typeof req.path === 'string' && ORIGIN_SELF_GUARDED_PREFIXES.some((p) => req.path.startsWith(p))) {
    return next();
  }
  const origin = requestOrigin(req);
  if (origin === undefined) return next();
  if (allowedOrigins().includes(origin)) return next();
  res.status(403).json({ error: 'Cross-origin API request rejected.' });
  return;
}
