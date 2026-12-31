import { expect, it, vi } from 'vitest';
vi.mock('cloudflare:node', () => ({
  httpServerHandler: () => ({ fetch: async () => new Response('stub') }),
}));
vi.mock('../../server.ts', () => ({
  getExpressApp: async () => ({ stubApp: true }),
  startLocalServer: async () => ({}),
  PORT: 3000,
  isProd: false,
}));
import worker from '../../worker.ts';
import { ctx, makeEnv, ORIGIN } from './helpers.ts';
it('only exact bank invoice customer paths bypass workspace PIN, never bank info from public page', async () => {
  const env = makeEnv();
  const page = await worker.fetch(new Request(ORIGIN + '/bank-pay'), env, ctx);
  expect(page.status).toBe(200);
  expect(page.headers.get('cache-control')).toBe('no-store');
  expect(await page.text()).toContain('Secure bank transfer invoice');
  expect(
    (
      await worker.fetch(
        new Request(ORIGIN + '/api/bank-pay/customer', { method: 'POST', body: '{}' }),
        env,
        ctx,
      )
    ).status,
  ).toBe(503);
  expect(
    (
      await worker.fetch(
        new Request(ORIGIN + '/api/bank-pay/customer/extra', { method: 'POST', body: '{}' }),
        env,
        ctx,
      )
    ).status,
  ).toBe(401);
  expect((await worker.fetch(new Request(ORIGIN + '/api/flow/manual-bank'), env, ctx)).status).toBe(401);
});
