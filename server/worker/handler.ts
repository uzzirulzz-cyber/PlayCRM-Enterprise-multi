// Cloudflare Worker fetch handler: PIN-gate routing, bearer bypasses,
// session enforcement, Express delegation and asset serving.
// Extracted verbatim from worker.ts (no behavior change).

import { createServer } from 'node:http';
import { httpServerHandler } from 'cloudflare:node';
import { getExpressApp } from '../../server.ts';
import { createSession, equalStrings, hasValidSession, safeNext, sessionCookie } from './auth.ts';
import { getRelationalDb } from '../db/relational.ts';
import { findPrincipal } from '../tenant/identity.ts';

/** Fail-closed bearer check against the hashed auth_principals table. */
async function hasValidPrincipalBearer(request: Request, env: any): Promise<boolean> {
  const authorization = request.headers.get('Authorization') || '';
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  if (!bearer) return false;
  try {
    return (await findPrincipal(getRelationalDb(env), bearer)) !== null;
  } catch {
    return false;
  }
}
import { loginPage } from './loginPage.ts';
import { handleShopifyWebhook, SHOPIFY_WEBHOOK_PATH } from './shopifyWebhook.ts';

export async function handleFetch(
  request: Request,
  env: CloudflareWorkerEnvironment,
  ctx: CloudflareExecutionContextLike,
): Promise<Response> {
  const url = new URL(request.url);
  if (!env.PLAYBEAT_PIN) {
    return new Response('PIN protection is not configured.', { status: 503 });
  }

  // This exact Worker-only route authenticates Shopify over the raw request
  // body; it never delegates to the browser/session-gated Express API.
  if (url.pathname === SHOPIFY_WEBHOOK_PATH) return handleShopifyWebhook(request, env);

  if (url.pathname === '/pin') {
    if (request.method === 'GET') return loginPage(safeNext(url.searchParams.get('next')));
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

    const form = await request.formData();
    const next = safeNext(form.get('next'));
    const suppliedPin = String(form.get('pin') || '').trim();
    if (!equalStrings(suppliedPin, env.PLAYBEAT_PIN)) {
      return loginPage(next, 'That PIN is not correct. Try again.', 401);
    }
    return new Response(null, {
      status: 303,
      headers: {
        Location: next,
        'Set-Cookie': sessionCookie(await createSession(env.PLAYBEAT_PIN)),
        'Cache-Control': 'no-store',
      },
    });
  }

  if (url.pathname === '/logout' && request.method === 'POST') {
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/pin',
        'Set-Cookie': sessionCookie('', 0),
        'Cache-Control': 'no-store',
      },
    });
  }

  // Build the Express handler fresh for every request. Cloudflare Workers
  // forbids reusing request-scoped I/O (Writable streams, request/response
  // bodies) across invocations, so the Node http.Server and
  // httpServerHandler must never be cached at module scope. Only the
  // stateless Express app (getExpressApp) is safe to reuse.
  const app = await getExpressApp(env);
  const server = createServer(app as any);
  const handler = httpServerHandler(server);
  if (['/auth/callback', '/auth/callback/', '/api/callback', '/api/callbacl'].includes(url.pathname)) {
    return handler.fetch(request, env, ctx);
  }

  // Tenant provider webhooks authenticate with an HMAC over the raw body inside Express
  // (and invitation acceptance with a single-use token hash), so they must not require a
  // browser session. Both paths reject unsigned or invalid deliveries.
  if (
    request.method === 'POST' &&
    (url.pathname.startsWith('/api/flow/webhooks/') || url.pathname === '/api/tenant/invitations/accept')
  ) {
    return handler.fetch(request, env, ctx);
  }

  // Machine principals may call the tenant API: the bearer token is matched against the
  // hashed auth_principals table, fail-closed. Express re-resolves the principal and
  // enforces organization membership and role, so this never grants unauthenticated access.
  if (
    env.DB &&
    (url.pathname.startsWith('/api/tenant/') || url.pathname.startsWith('/api/flow/')) &&
    (await hasValidPrincipalBearer(request, env))
  ) {
    return handler.fetch(request, env, ctx);
  }

  // Machine-to-machine sales-agent access: a valid Bearer ADMIN_TOKEN bypasses the
  // browser-session gate for /api/sales/*. The Express layer re-validates the token.
  if (url.pathname.startsWith('/api/sales/') && env.ADMIN_TOKEN) {
    const authorization = request.headers.get('Authorization') || '';
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    if (bearer && equalStrings(bearer, env.ADMIN_TOKEN)) {
      return handler.fetch(request, env, ctx);
    }
  }

  // Domain-authenticated CRM event ingestion: a valid bearer domain secret
  // bypasses the browser-session gate for POST /api/domains/:sourceId/events.
  // The Express route re-validates the secret and rejects unknown/disabled
  // domains, so this bypass never grants unauthenticated access.
  if (
    url.pathname.startsWith('/api/domains/') &&
    url.pathname.endsWith('/events') &&
    request.method === 'POST'
  ) {
    const authorization = request.headers.get('Authorization') || '';
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    const providedSource = request.headers.get('x-domain-source');
    if (bearer && providedSource) {
      return handler.fetch(request, env, ctx);
    }
  }

  if (!(await hasValidSession(request, env.PLAYBEAT_PIN))) {
    if (url.pathname.startsWith('/api/') || request.method !== 'GET') {
      return Response.json({ error: 'Authentication required.' }, { status: 401 });
    }
    const loginUrl = new URL('/pin', url.origin);
    loginUrl.searchParams.set('next', `${url.pathname}${url.search}`);
    return Response.redirect(loginUrl.toString(), 302);
  }

  if (url.pathname.startsWith('/api/')) return handler.fetch(request, env, ctx);

  const response = await env.ASSETS.fetch(request);
  if (response.headers.get('Content-Type')?.includes('text/html')) {
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'private, no-cache');
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    headers.set('X-Frame-Options', 'DENY');
    return new Response(response.body, { status: response.status, headers });
  }
  return response;
}
