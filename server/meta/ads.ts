import type {
  CloudflareWhatsAppStatus,
  MetaAdResourceInput,
  MetaAdResourceResult,
  MetaGraphDiagnosticError,
} from '../../src/types.ts';
import { getMetaEnvConfig, META_GRAPH_BASE, SAFE_META_ID_RE } from './config.ts';

type MetaCreateResponse = {
  id?: string | number;
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

async function postMetaResource(
  path: string,
  fields: Record<string, string>,
  accessToken: string,
  idempotencyKey: string,
): Promise<{ id?: string; error?: MetaGraphDiagnosticError }> {
  const form = new URLSearchParams(fields);
  try {
    const response = await fetch(META_GRAPH_BASE + path, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Client-Idempotent-Key': idempotencyKey,
      },
      body: form.toString(),
    });
    const json = (await response.json().catch(() => ({}))) as MetaCreateResponse;
    if (!response.ok || json.error) {
      const error = json.error;
      return {
        error: {
          endpoint: path,
          message: error?.message || 'Meta Graph API HTTP ' + response.status,
          type: error?.type || 'GraphException',
          code: typeof error?.code === 'number' ? error.code : response.status,
          subcode: typeof error?.error_subcode === 'number' ? error.error_subcode : null,
          ...(error?.fbtrace_id ? { fbtraceId: error.fbtrace_id } : {}),
        },
      };
    }
    if (json.id === undefined || json.id === null || String(json.id).length === 0) {
      return {
        error: {
          endpoint: path,
          message: 'Meta returned a successful response without an object ID.',
          type: 'InvalidResponse',
          code: null,
          subcode: null,
        },
      };
    }
    return { id: String(json.id) };
  } catch (err: unknown) {
    return {
      error: {
        endpoint: path,
        message: err instanceof Error ? err.message : 'Unable to reach graph.facebook.com.',
        type: 'NetworkError',
        code: null,
        subcode: null,
      },
    };
  }
}

export async function createMetaAdResource(
  input: MetaAdResourceInput,
  cfWhatsApp: CloudflareWhatsAppStatus | null | undefined,
  idempotencyKey: string,
): Promise<MetaAdResourceResult> {
  const cfg = getMetaEnvConfig(cfWhatsApp);
  if (!cfg.accessToken) {
    throw new Error('META_ACCESS_TOKEN is not configured in Settings > Secrets.');
  }
  if (!SAFE_META_ID_RE.test(input.adAccountId)) {
    throw new Error('Enter a valid numeric Meta ad account ID.');
  }

  const accountPath = '/act_' + input.adAccountId;
  let path = '';
  let fields: Record<string, string> = {};

  if (input.resource === 'campaign') {
    path = accountPath + '/campaigns';
    fields = {
      name: input.name,
      objective: 'OUTCOME_TRAFFIC',
      status: 'PAUSED',
      special_ad_categories: JSON.stringify(
        input.specialAdCategory === 'NONE' ? [] : [input.specialAdCategory],
      ),
      is_adset_budget_sharing_enabled: 'false',
    };
  } else if (input.resource === 'adset') {
    path = accountPath + '/adsets';
    fields = {
      name: input.name,
      campaign_id: input.campaignId,
      daily_budget: String(input.dailyBudget),
      bid_amount: String(input.bidAmount),
      billing_event: 'IMPRESSIONS',
      optimization_goal: 'LINK_CLICKS',
      targeting: JSON.stringify({ geo_locations: { countries: [input.country] } }),
      status: 'PAUSED',
    };
  } else if (input.resource === 'creative') {
    path = accountPath + '/adcreatives';
    const storySpec = {
      page_id: input.pageId,
      link_data: {
        link: input.destinationUrl,
        picture: input.imageUrl,
        message: input.primaryText,
        name: input.headline,
        ...(input.description ? { description: input.description } : {}),
        call_to_action: {
          type: 'LEARN_MORE',
          value: { link: input.destinationUrl },
        },
      },
    };
    fields = {
      name: input.name,
      object_story_spec: JSON.stringify(storySpec),
    };
  } else {
    path = accountPath + '/ads';
    fields = {
      name: input.name,
      adset_id: input.adSetId,
      creative: JSON.stringify({ creative_id: input.creativeId }),
      status: 'PAUSED',
    };
  }

  const result = await postMetaResource(path, fields, cfg.accessToken, idempotencyKey);
  if (result.error) {
    return { ok: false, resource: input.resource, error: result.error };
  }
  return { ok: true, resource: input.resource, id: result.id! };
}
