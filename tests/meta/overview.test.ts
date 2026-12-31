// tests/meta/overview.test.ts — getMetaOverview graph status / error-shape tests,
// extracted verbatim from tests/metaGcp.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMetaOverview } from '../../server/meta/index.ts';
import { META_TOKEN, makeCfWhatsApp, stubMetaEnv, stubUrlFetch } from './helpers.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/* ------------------------------------------------------------------ */
/* getMetaOverview                                                     */
/* ------------------------------------------------------------------ */

describe('getMetaOverview', () => {
  it('returns the exact unconfigured shape when META_ACCESS_TOKEN is unset', async () => {
    stubMetaEnv();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const overview = await getMetaOverview(makeCfWhatsApp());
    expect(overview.graphApiVersion).toBe('v27.0');
    expect(overview.graphStatus).toBe('unconfigured');
    expect(overview.tokenConfigured).toBe(false);
    expect(overview.tokenHashPrefix).toBeNull();
    expect(overview.graphError).toBeNull();
    expect(overview.systemUser).toEqual({
      id: '61594692800841',
      name: 'Admin',
      role: 'Admin access',
      verifiedLive: false,
    });
    expect(overview.configuredIds).toMatchObject({
      wabaId: '',
      waPhoneNumberId: '',
      datasetId: '',
      pixelId: '',
      pageId: '',
      igAccountId: '',
      catalogId: '',
      source: 'Pending Server Env / KV IDs',
    });
    expect(overview.permissions).toEqual([]);
    expect(overview.verifiedPages).toEqual([]);
    expect(overview.verifiedWabas).toEqual([]);
    expect(overview.verifiedApps).toEqual([]);
    expect(overview.verifiedPixels).toEqual([]);
    expect(overview.verifiedDatasets).toEqual([]);
    expect(overview.verifiedCreativeFolders).toEqual([]);
    expect(overview.verifiedLeadAccess).toBeNull();
    expect(overview.verifiedCatalogs).toEqual([]);
    expect(overview.verifiedDataset).toBeNull();
    const pageAsset = overview.declaredPortfolioAssets.find((a) => a.category === 'Facebook Page');
    expect(pageAsset).toEqual({
      category: 'Facebook Page',
      name: 'Playbeat Digital',
      accessLevel: 'Full access',
      verificationStatus: 'assigned_in_meta',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('marks the graph blocked when /me fails with code 200', async () => {
    stubMetaEnv({ META_ACCESS_TOKEN: META_TOKEN });
    stubUrlFetch({
      '/me?': {
        ok: false,
        status: 400,
        payload: { error: { message: 'The app user is blocked', type: 'GraphException', code: 200 } },
      },
    });

    const overview = await getMetaOverview(null);
    expect(overview.graphStatus).toBe('blocked');
    expect(overview.graphError).toEqual({
      endpoint: '/me',
      message: 'The app user is blocked',
      type: 'GraphException',
      code: 200,
      subcode: null,
    });
  });

  it('captures fbtraceId and maps subcode 5258005 to blocked', async () => {
    stubMetaEnv({ META_ACCESS_TOKEN: META_TOKEN });
    stubUrlFetch({
      '/me?': {
        ok: false,
        status: 403,
        payload: {
          error: {
            message: 'token expired',
            type: 'OAuthException',
            code: 190,
            error_subcode: 5258005,
            fbtrace_id: 'trace-99',
          },
        },
      },
    });

    const overview = await getMetaOverview(null);
    expect(overview.graphStatus).toBe('blocked');
    expect(overview.graphError).toMatchObject({
      endpoint: '/me',
      message: 'token expired',
      type: 'OAuthException',
      code: 190,
      subcode: 5258005,
      fbtraceId: 'trace-99',
    });
  });

  it('reports a generic error when /me fails without a blocked signature', async () => {
    stubMetaEnv({ META_ACCESS_TOKEN: META_TOKEN });
    stubUrlFetch({
      '/me?': {
        ok: false,
        status: 500,
        payload: { error: { message: 'something exploded', type: 'Other' } },
      },
    });

    const overview = await getMetaOverview(null);
    expect(overview.graphStatus).toBe('error');
    expect(overview.graphError).toEqual({
      endpoint: '/me',
      message: 'something exploded',
      type: 'Other',
      code: 500,
      subcode: null,
    });
  });

  it('treats an HTTP 200 response carrying a Graph error body as an error', async () => {
    stubMetaEnv({ META_ACCESS_TOKEN: META_TOKEN });
    stubUrlFetch({
      '/me?': { ok: true, status: 200, payload: { error: { message: 'soft failure' } } },
    });

    const overview = await getMetaOverview(null);
    expect(overview.graphStatus).toBe('blocked'); // fallback code = HTTP status 200
    expect(overview.graphError).toMatchObject({
      endpoint: '/me',
      message: 'soft failure',
      type: 'GraphException',
      code: 200,
    });
  });

  it('maps fetch rejections on /me to a NetworkError diagnostic', async () => {
    stubMetaEnv({ META_ACCESS_TOKEN: META_TOKEN });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('boom DNS');
      }),
    );

    const overview = await getMetaOverview(null);
    expect(overview.graphStatus).toBe('error');
    expect(overview.graphError).toEqual({
      endpoint: '/me',
      message: 'boom DNS',
      type: 'NetworkError',
      code: null,
      subcode: null,
    });
  });
});
