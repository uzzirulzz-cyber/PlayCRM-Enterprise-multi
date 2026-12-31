import { describe, expect, it, vi } from 'vitest';

/**
 * worker.ts imports two modules that only exist inside the Cloudflare Workers
 * runtime:
 *   - `cloudflare:node` (virtual module) providing httpServerHandler()
 *   - `./server.ts` -> getExpressApp() building the full Express app
 *
 * Both are replaced with hermetic stubs so the edge gate in worker.ts can be
 * exercised without a DB, network, or a Vite dev server. Everything else
 * (HMAC session signing, cookie gating, safeNext, login page) is the real code.
 */
vi.mock('cloudflare:node', () => ({
  httpServerHandler: (_server: unknown) => ({
    fetch: async (request: Request) =>
      new Response(`express-stub ${request.method} ${new URL(request.url).pathname}`, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }),
  }),
}));

vi.mock('../../server.ts', () => ({
  getExpressApp: async () => ({ stubApp: true }),
  startLocalServer: async () => ({ stubApp: true }),
  PORT: 3000,
  isProd: false,
}));

import worker from '../../worker.ts';
import {
  ACCESS_COOKIE,
  ORIGIN,
  PIN,
  SESSION_SECONDS,
  ctx,
  get,
  hmacHex,
  login,
  makeEnv,
  postForm,
  sessionValueFrom,
} from './helpers.ts';

describe('worker: configuration gate', () => {
  it('returns 503 when PLAYBEAT_PIN is not configured', async () => {
    const response = await get('/', {}, makeEnv({ PLAYBEAT_PIN: undefined }));

    expect(response.status).toBe(503);
    expect(await response.text()).toBe('PIN protection is not configured.');
  });
});

describe('worker: Shopify webhook route isolation', () => {
  it('routes only the exact Shopify webhook path to its fail-closed handler', async () => {
    const request = { method: 'POST', body: '{}' };
    const response = await get('/api/shopify/webhooks/orders', request, makeEnv());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Shopify webhook not configured.' });
    const unrelated = await get('/api/shopify/webhooks/other', request, makeEnv());
    expect(unrelated.status).toBe(401);
  });
});

describe('worker: login page', () => {
  it('GET /pin serves the hardened HTML login form', async () => {
    const response = await get('/pin');
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(body).toContain('PLAYBEAT DIGITAL');
    expect(body).toContain('<title>PlayBeat Digital · Enterprise Access</title>');
    expect(body).toContain('action="/pin"');
    expect(body).toContain('Unlock workspace');
    expect(body).toContain('name="next" value="/"');
    // No error banner on the clean page.
    expect(body).not.toContain('class="error"');
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('GET /pin HTML-escapes the echoed next parameter', async () => {
    const response = await get('/pin?next=%2Freports%3Fyear%3D2026%26tab%3D2');
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(body).toContain('value="/reports?year=2026&amp;tab=2"');
  });

  it('GET /pin sanitises an external absolute next parameter', async () => {
    const response = await get('/pin?next=https%3A%2F%2Fevil.example%2Fx');
    const body = await response.text();

    expect(body).toContain('name="next" value="/"');
    expect(body).not.toContain('evil.example');
  });

  it('rejects non GET/POST methods on /pin with 405', async () => {
    const response = await worker.fetch(
      new Request(`${ORIGIN}/pin`, { method: 'PUT', body: 'x' }),
      makeEnv(),
      ctx,
    );

    expect(response.status).toBe(405);
    expect(await response.text()).toBe('Method not allowed');
  });
});

describe('worker: PIN login', () => {
  it('POST /pin without a pin field re-renders the form with a 401', async () => {
    const response = await login({});
    const body = await response.text();

    expect(response.status).toBe(401);
    expect(body).toContain('class="error"');
    expect(body).toContain('That PIN is not correct. Try again.');
    expect(body).toContain('name="next" value="/"');
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('POST /pin with a wrong PIN re-renders the form with a 401', async () => {
    const response = await login({ pin: '999999' });
    const body = await response.text();

    expect(response.status).toBe(401);
    expect(body).toContain('That PIN is not correct. Try again.');
    // The form keeps the requested destination on failure.
    expect(body).toContain('action="/pin"');
  });

  it('POST /pin with a wrong-length PIN is still rejected (length short-circuit)', async () => {
    const response = await login({ pin: '12' });

    expect(response.status).toBe(401);
    expect(await response.text()).toContain('That PIN is not correct. Try again.');
  });

  it('POST /pin with the correct PIN issues a session cookie and 303 redirects to next', async () => {
    const response = await login({ pin: PIN, next: '/dashboard?tab=1' });
    const setCookie = response.headers.get('Set-Cookie') ?? '';

    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/dashboard?tab=1');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(setCookie).toMatch(
      new RegExp(
        `^${ACCESS_COOKIE}=\\d+\\.[0-9a-f]{64}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_SECONDS}$`,
      ),
    );
  });

  it('POST /pin trims whitespace around the PIN before comparing', async () => {
    const response = await login({ pin: `  ${PIN}  ` });

    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/');
  });

  it('POST /pin defaults the redirect to / when next is absent', async () => {
    const response = await login({ pin: PIN });

    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/');
  });

  it('POST /pin keeps pathname, query and hash of a safe relative next', async () => {
    const response = await login({ pin: PIN, next: '/dashboard?tab=1#section' });

    expect(response.headers.get('Location')).toBe('/dashboard?tab=1#section');
  });

  const maliciousNext = [
    'https://evil.com/x',
    '//evil.com/x',
    'javascript:alert(1)',
    'https://org.playbeat.digital/admin',
    '..',
    '/..',
  ];
  it.each(maliciousNext)('POST /pin sanitises malicious next %j', async (next) => {
    const response = await login({ pin: PIN, next });

    expect(response.status).toBe(303);
    const location = response.headers.get('Location') ?? '';
    expect(location.startsWith('/')).toBe(true);
    expect(location).not.toMatch(/evil|javascript|admin|\.\./i);
    expect(location).toBe('/');
  });

  it('POST /pin preserves a same-origin absolute URL built on the internal base', async () => {
    const response = await login({ pin: PIN, next: 'https://playbeat.local/panel?x=1' });

    expect(response.headers.get('Location')).toBe('/panel?x=1');
  });
});

describe('worker: session token properties', () => {
  it('the cookie signature is a deterministic HMAC over the expiry timestamp', async () => {
    const response = await login({ pin: PIN });
    const setCookie = response.headers.get('Set-Cookie') ?? '';
    const value = sessionValueFrom(setCookie);
    const [expires, signature] = value.split('.');

    expect(Number(expires)).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(Number(expires)).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
    // Determinism: recomputing the same HMAC reproduces the stored signature.
    expect(await hmacHex(expires, PIN)).toBe(signature);
    // A different expiry yields a different signature.
    expect(await hmacHex(String(Number(expires) + 1), PIN)).not.toBe(signature);
  });
});

describe('worker: logout', () => {
  it('POST /logout clears the session cookie and redirects to /pin', async () => {
    const response = await postForm('/logout', {});

    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/pin');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Set-Cookie')).toBe(
      `${ACCESS_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`,
    );
  });

  it('GET /logout is not the logout route and falls through to the session gate', async () => {
    const response = await get('/logout');

    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe(`${ORIGIN}/pin?next=%2Flogout`);
  });

  it('DELETE /logout without a session gets a JSON 401', async () => {
    const response = await get('/logout', { method: 'DELETE' });

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Authentication required.' });
  });
});
