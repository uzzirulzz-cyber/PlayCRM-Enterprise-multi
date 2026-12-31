import { describe, expect, it } from 'vitest';
import {
  getCommunicationState,
  getDefaultCommunicationState,
  resolveProviders,
} from '../../server/communications.ts';
import {
  EMPTY_ENV,
  makeConversation,
  makeMessage,
  registerTestLifecycle,
  seedCommunications,
  stubBoobyTrappedFetch,
  stubFetch,
} from './helpers.ts';

registerTestLifecycle();

/* ------------------------------------------------------------------ */
/* resolveProviders                                                    */
/* ------------------------------------------------------------------ */

describe('resolveProviders', () => {
  it('reports all four default providers as awaiting configuration when env is empty', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    const providers = await resolveProviders(EMPTY_ENV);

    expect(providers.map((p) => p.id)).toEqual([
      'email-resend',
      'whatsapp-meta',
      'sms-twilio',
      'voice-twilio',
    ]);
    for (const provider of providers) {
      expect(provider.status).toBe('awaiting_configuration');
      expect(provider.configured).toBe(false);
      expect(provider.authenticated).toBe(false);
      expect(provider.approved).toBe(false);
      expect(provider.operational).toBe(false);
      expect(provider.lastError).toMatch(/^Missing required credentials: /);
      expect(provider.lastErrorAt).toEqual(expect.any(String));
    }
    // No credentials → no probes → zero network calls.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists the exact missing credentials per provider', async () => {
    stubBoobyTrappedFetch();
    const providers = await resolveProviders(EMPTY_ENV);
    const byId = Object.fromEntries(providers.map((p) => [p.id, p]));

    expect(byId['email-resend'].lastError).toBe('Missing required credentials: RESEND_API_KEY');
    expect(byId['whatsapp-meta'].lastError).toBe('Missing required credentials: META_ACCESS_TOKEN');
    expect(byId['sms-twilio'].lastError).toBe(
      'Missing required credentials: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_MESSAGING_SERVICE_SID',
    );
    expect(byId['voice-twilio'].lastError).toBe(
      'Missing required credentials: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER',
    );
  });

  it('treats whitespace-only credentials as missing', async () => {
    stubBoobyTrappedFetch();
    const providers = await resolveProviders({ RESEND_API_KEY: '   ', META_ACCESS_TOKEN: '\t' });
    const email = providers.find((p) => p.id === 'email-resend')!;
    const whatsapp = providers.find((p) => p.id === 'whatsapp-meta')!;
    expect(email.configured).toBe(false);
    expect(email.lastError).toContain('RESEND_API_KEY');
    expect(whatsapp.configured).toBe(false);
    expect(whatsapp.lastError).toContain('META_ACCESS_TOKEN');
  });

  it('marks the Resend email provider authenticated when the probe succeeds', async () => {
    const fetchMock = stubFetch([{ status: 200, body: { data: [] } }]);
    const providers = await resolveProviders({ RESEND_API_KEY: 're_test_key' });

    const email = providers.find((p) => p.id === 'email-resend')!;
    expect(email.configured).toBe(true);
    expect(email.status).toBe('authenticated');
    expect(email.authenticated).toBe(true);
    expect(email.operational).toBe(true);
    expect(email.lastError).toBeUndefined();
    expect(email.lastErrorAt).toBeUndefined();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/domains');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test_key');
  });

  it('marks the Resend provider failed when the probe returns an API error message', async () => {
    const fetchMock = stubFetch([{ status: 401, body: { message: 'Invalid API key' } }]);
    const providers = await resolveProviders({ RESEND_API_KEY: 're_bad' });

    const email = providers.find((p) => p.id === 'email-resend')!;
    expect(email.configured).toBe(true);
    expect(email.status).toBe('failed');
    expect(email.authenticated).toBe(false);
    expect(email.operational).toBe(false);
    expect(email.lastError).toBe('Invalid API key');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to the HTTP status text when the Resend error body has no message', async () => {
    stubFetch([{ status: 500, body: {} }]);
    const providers = await resolveProviders({ RESEND_API_KEY: 're_x' });
    expect(providers.find((p) => p.id === 'email-resend')!.lastError).toBe('Resend HTTP 500');
  });

  it('reports a network failure from the Resend probe', async () => {
    stubFetch([new Error('ECONNREFUSED')]);
    const providers = await resolveProviders({ RESEND_API_KEY: 're_x' });
    const email = providers.find((p) => p.id === 'email-resend')!;
    expect(email.status).toBe('failed');
    expect(email.lastError).toBe('ECONNREFUSED');
  });

  it('marks the WhatsApp provider authenticated when the Graph probe succeeds', async () => {
    const fetchMock = stubFetch([{ status: 200, body: { id: '1010', name: 'PlayBeat' } }]);
    const providers = await resolveProviders({ META_ACCESS_TOKEN: 'meta_token' });

    const whatsapp = providers.find((p) => p.id === 'whatsapp-meta')!;
    expect(whatsapp.configured).toBe(true);
    expect(whatsapp.status).toBe('authenticated');
    expect(whatsapp.operational).toBe(true);
    expect(whatsapp.lastError).toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v27.0/me?fields=id,name');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer meta_token');
  });

  it('marks the WhatsApp provider failed with the Graph API error message', async () => {
    stubFetch([{ status: 400, body: { error: { message: 'OAuth token expired' } } }]);
    const providers = await resolveProviders({ META_ACCESS_TOKEN: 'meta_stale' });
    const whatsapp = providers.find((p) => p.id === 'whatsapp-meta')!;
    expect(whatsapp.status).toBe('failed');
    expect(whatsapp.operational).toBe(false);
    expect(whatsapp.lastError).toBe('OAuth token expired');
  });

  it('falls back to the HTTP status when the Graph error body has no message', async () => {
    stubFetch([{ status: 502, body: {} }]);
    const providers = await resolveProviders({ META_ACCESS_TOKEN: 'meta_x' });
    expect(providers.find((p) => p.id === 'whatsapp-meta')!.lastError).toBe('Meta Graph HTTP 502');
  });

  it('reports a network failure from the Meta Graph probe', async () => {
    stubFetch([new Error('DNS lookup failed')]);
    const providers = await resolveProviders({ META_ACCESS_TOKEN: 'meta_x' });
    expect(providers.find((p) => p.id === 'whatsapp-meta')!.lastError).toBe('DNS lookup failed');
  });

  it('flags configured Twilio sms/voice providers as awaiting the channel adapter', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    const twilioEnv = {
      TWILIO_ACCOUNT_SID: 'AC123',
      TWILIO_AUTH_TOKEN: 'tok',
      TWILIO_MESSAGING_SERVICE_SID: 'MG123',
      TWILIO_PHONE_NUMBER: '+15550001111',
    };
    const providers = await resolveProviders(twilioEnv);

    for (const id of ['sms-twilio', 'voice-twilio']) {
      const provider = providers.find((p) => p.id === id)!;
      expect(provider.configured).toBe(true);
      expect(provider.status).toBe('awaiting_configuration');
      expect(provider.authenticated).toBe(false);
      expect(provider.operational).toBe(false);
      expect(provider.lastError).toContain('Provider integration not yet implemented');
      expect(provider.lastError).toContain('Twilio');
    }
    // Twilio has no probe — no network calls at all.
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* getDefaultCommunicationState / getCommunicationState                 */
/* ------------------------------------------------------------------ */

describe('getDefaultCommunicationState', () => {
  it('returns four awaiting providers and empty conversations/messages', () => {
    const state = getDefaultCommunicationState();
    expect(state.providers).toHaveLength(4);
    expect(state.providers.map((p) => p.channel)).toEqual(['email', 'whatsapp', 'sms', 'voice']);
    expect(state.conversations).toEqual([]);
    expect(state.messages).toEqual([]);
  });
});

describe('getCommunicationState', () => {
  it('merges persisted conversations/messages with freshly resolved providers', async () => {
    stubBoobyTrappedFetch();
    await seedCommunications((c) => {
      c.conversations.push(makeConversation());
      c.messages.push(makeMessage());
    });

    const state = await getCommunicationState(EMPTY_ENV);
    expect(state.conversations).toHaveLength(1);
    expect(state.messages).toHaveLength(1);
    // Providers are always resolved from defaults, ignoring stored provider rows.
    expect(state.providers).toHaveLength(4);
    expect(state.providers.every((p) => p.status === 'awaiting_configuration')).toBe(true);
  });
});
