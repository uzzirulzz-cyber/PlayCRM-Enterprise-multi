// server/operatorAuth.ts — per-route authentication for mutating /api routes
// on Node, Docker and Vercel deployments (audit blocker B2).
//
// The Cloudflare Worker entrypoint already gates every request behind the
// site-PIN session layer (worker.ts). The Node/Vercel/Docker entrypoints had
// NO equivalent: every operator route (CRM writes, Cloudflare DNS, wallet
// transactions, /api/reset …) was reachable unauthenticated.
//
// Enforcement matrix:
//  - CLOUDFLARE_WORKER=true          → never enforced here (PIN layer owns it)
//  - OPERATOR_AUTH_MODE=off          → never enforced (explicit escape hatch)
//  - OPERATOR_AUTH_MODE=required     → always enforced (even in dev)
//  - otherwise                       → enforced when NODE_ENV=production
//
// Accepted credentials:
//  - OAuth session cookie (durable session store, B3)
//  - Authorization: Bearer <admin credential> (rotatable store, B4, plus the
//    legacy env ADMIN_TOKEN)
//
// Exemptions:
//  - Non-mutating methods (GET/HEAD/OPTIONS)
//  - /api/auth/* — the login/bootstrap surface itself
//  - /api/sales/* — carries its own Bearer authed() check
//  - /api/communications/webhooks/* and /api/lp/webhooks/* — fail-closed
//    HMAC-verified inbound webhooks (cross-origin by design)
//  - /api/polar/webhook — fail-closed HMAC-verified (B5)

import type { NextFunction, Request, Response } from 'express';
import { SESSION_COOKIE_NAME, getSessionEntry } from './oauthHelpers.ts';
import { verifyAdminBearer } from './auth/adminCredentials.ts';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const EXEMPT_PREFIXES = [
  '/auth', // login / OAuth callback / logout / credential bootstrap
  '/sales', // own Bearer authed() check in server/salesagent/routes.ts
  '/tenant/invitations/accept', // self-service acceptance; the token itself is the credential
  '/communications/webhooks', // HMAC fail-closed
  '/lp/webhooks', // HMAC fail-closed
];

export function operatorAuthEnabled(): boolean {
  if (process.env['CLOUDFLARE_WORKER'] === 'true') return false;
  if (process.env['OPERATOR_AUTH_MODE'] === 'off') return false;
  if (process.env['OPERATOR_AUTH_MODE'] === 'required') return true;
  return process.env['NODE_ENV'] === 'production';
}

/** True when the request carries a valid operator credential. */
export function isOperatorRequest(req: Request): boolean {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (getSessionEntry(sid)) return true;

  const header = req.headers['authorization'];
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return verifyAdminBearer(header.slice('Bearer '.length)) !== null;
  }
  return false;
}

export function enforceOperatorAuth(req: Request, res: Response, next: NextFunction): void {
  if (!operatorAuthEnabled()) return next();
  if (!MUTATING_METHODS.has(req.method)) return next();
  if (typeof req.path === 'string' && EXEMPT_PREFIXES.some((p) => req.path.startsWith(p))) {
    return next();
  }
  if (isOperatorRequest(req)) return next();
  res.status(401).json({
    error:
      'Authentication required. Sign in via Google OAuth or present a valid Authorization: Bearer admin credential.',
  });
  return;
}
