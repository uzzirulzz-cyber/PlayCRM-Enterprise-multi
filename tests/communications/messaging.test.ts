import { describe, expect, it, vi } from 'vitest';
import { loadDb } from '../../server/db.ts';
import { sendConversationMessage, sendMessage } from '../../server/communications.ts';
import {
  EMPTY_ENV,
  makeConversation,
  operationalProvider,
  registerTestLifecycle,
  seedCommunications,
  stubBoobyTrappedFetch,
  stubFetch,
} from './helpers.ts';

registerTestLifecycle();

/* ------------------------------------------------------------------ */
/* sendMessage                                                         */
/* ------------------------------------------------------------------ */

describe('sendMessage', () => {
  it('fails when the provider id is unknown', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    const result = await sendMessage(
      { channel: 'email', providerId: 'nope', to: 'a@b.com', body: 'hi' },
      EMPTY_ENV,
    );
    expect(result.error).toBe('Communication provider not found.');
    expect(result.message).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses to dispatch through a non-operational provider and persists a failed message', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    const result = await sendMessage(
      {
        channel: 'email',
        providerId: 'email-resend',
        to: 'buyer@example.com',
        body: 'Hello',
        leadId: 7,
      },
      EMPTY_ENV,
    );

    expect(result.error).toBe(
      'Provider "Email (Resend)" is not operational (awaiting_configuration). Configure required credentials: RESEND_API_KEY.',
    );
    expect(result.message).toMatchObject({
      status: 'failed',
      channel: 'email',
      direction: 'out',
      to: 'buyer@example.com',
      from: 'business@playbeat.digital',
      leadId: 7,
      conversationId: expect.stringMatching(/^CONV-PENDING-MSG-/),
    });
    expect(result.state.communications.messages[0]).toMatchObject({ status: 'failed' });

    const provider = result.state.communications.providers.find((p) => p.id === 'email-resend')!;
    expect(provider.lastError).toContain('not operational');

    expect(result.state.audits[0]).toMatchObject({
      actor: 'PlayBeat Communications',
      action: 'Failed to send email message to buyer@example.com via Email (Resend)',
      severity: 'warning',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends an email through Resend with the expected URL, headers and payload', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [
        operationalProvider('email-resend', 'email', {
          senderIdentity: 'PlayBeat Digital <business@playbeat.digital>',
        }),
      ];
    });
    const fetchMock = stubFetch([{ status: 200, body: { id: 're_msg_123' } }]);

    const result = await sendMessage(
      {
        channel: 'email',
        providerId: 'email-resend',
        to: 'buyer@example.com',
        subject: 'Quote & <pricing>',
        body: 'Prices & <tags> rise',
        idempotencyKey: 'pb-msg-idem-1',
      },
      { RESEND_API_KEY: 're_live_key' },
    );

    expect(result.error).toBeUndefined();
    expect(result.message).toMatchObject({
      status: 'sent',
      providerMessageId: 're_msg_123',
      subject: 'Quote & <pricing>',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer re_live_key');
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['Idempotency-Key']).toBe('pb-msg-idem-1');

    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      from: 'PlayBeat Digital <business@playbeat.digital>',
      to: ['buyer@example.com'],
      subject: 'Quote & <pricing>',
      html: '<p>Prices &amp; &lt;tags&gt; rise</p>',
      text: 'Prices & <tags> rise',
    });

    expect(result.state.audits[0].action).toBe('Sent email message to buyer@example.com via Test (email)');
    // Message is persisted as sent.
    expect(result.state.communications.messages[0]).toMatchObject({
      id: result.message!.id,
      status: 'sent',
      providerMessageId: 're_msg_123',
    });
  });

  it('uses provider sender identity and a "(no subject)" default when omitted', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [
        operationalProvider('email-resend', 'email', { senderIdentity: 'ops@playbeat.digital' }),
      ];
    });
    const fetchMock = stubFetch([{ status: 200, body: { id: 're_2' } }]);

    const result = await sendMessage(
      { channel: 'email', providerId: 'email-resend', to: 'buyer@example.com', body: 'Yo' },
      { RESEND_API_KEY: 're_live_key' },
    );
    expect(result.error).toBeUndefined();
    expect(result.message!.from).toBe('ops@playbeat.digital');
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.from).toBe('ops@playbeat.digital');
    expect(body.subject).toBe('(no subject)');
  });

  it('prefers an explicit from address over the provider sender identity', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [
        operationalProvider('email-resend', 'email', { senderIdentity: 'ops@playbeat.digital' }),
      ];
    });
    const fetchMock = stubFetch([{ status: 200, body: { id: 're_3' } }]);
    await sendMessage(
      {
        channel: 'email',
        providerId: 'email-resend',
        to: 'x@y.com',
        from: 'custom@playbeat.digital',
        body: 'Yo',
      },
      { RESEND_API_KEY: 're_live_key' },
    );
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.from).toBe('custom@playbeat.digital');
  });

  it('surfaces the Resend API error message on a 4xx/5xx response', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('email-resend', 'email')];
    });
    stubFetch([{ status: 422, body: { message: 'Recipient address rejected' } }]);

    const result = await sendMessage(
      { channel: 'email', providerId: 'email-resend', to: 'bad@example.com', body: 'Yo' },
      { RESEND_API_KEY: 're_live_key' },
    );
    expect(result.error).toBe('Recipient address rejected');
    expect(result.message!.status).toBe('failed');
    expect(result.state.communications.providers[0].lastError).toBe('Recipient address rejected');
  });

  it('falls back to the HTTP status when the Resend failure body has no message', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('email-resend', 'email')];
    });
    stubFetch([{ status: 503, body: {} }]);

    const result = await sendMessage(
      { channel: 'email', providerId: 'email-resend', to: 'a@b.com', body: 'Yo' },
      { RESEND_API_KEY: 're_live_key' },
    );
    expect(result.error).toBe('Resend HTTP 503');
  });

  it('catches a Resend network failure', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('email-resend', 'email')];
    });
    stubFetch([new Error('socket hang up')]);

    const result = await sendMessage(
      { channel: 'email', providerId: 'email-resend', to: 'a@b.com', body: 'Yo' },
      { RESEND_API_KEY: 're_live_key' },
    );
    expect(result.error).toBe('socket hang up');
    expect(result.message!.status).toBe('failed');
  });

  it('requires RESEND_API_KEY even when the provider row is operational', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    await seedCommunications((c) => {
      c.providers = [operationalProvider('email-resend', 'email')];
    });
    const result = await sendMessage(
      { channel: 'email', providerId: 'email-resend', to: 'a@b.com', body: 'Yo' },
      EMPTY_ENV,
    );
    expect(result.error).toBe('RESEND_API_KEY is not configured in Settings > Secrets.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends a WhatsApp text via the Meta Cloud API and records the provider message id', async () => {
    vi.stubEnv('META_ACCESS_TOKEN', 'meta_token');
    vi.stubEnv('META_WA_PHONE_NUMBER_ID', '123456789012');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('whatsapp-meta', 'whatsapp')];
    });
    const fetchMock = stubFetch([
      {
        status: 200,
        body: {
          messaging_product: 'whatsapp',
          contacts: [{ wa_id: '923001234567' }],
          messages: [{ id: 'wamid.OUT1' }],
        },
      },
    ]);

    const result = await sendMessage(
      { channel: 'whatsapp', providerId: 'whatsapp-meta', to: '923001234567', body: 'Hola!' },
      { META_ACCESS_TOKEN: 'meta_token', META_WA_PHONE_NUMBER_ID: '123456789012' },
    );

    expect(result.error).toBeUndefined();
    expect(result.message).toMatchObject({
      status: 'sent',
      providerMessageId: 'wamid.OUT1',
      channel: 'whatsapp',
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://graph.facebook.com/v27.0/123456789012/messages');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '923001234567',
      type: 'text',
      text: { preview_url: false, body: 'Hola!' },
    });
  });

  it('surfaces a Meta Graph API send failure', async () => {
    vi.stubEnv('META_ACCESS_TOKEN', 'meta_token');
    vi.stubEnv('META_WA_PHONE_NUMBER_ID', '123456789012');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('whatsapp-meta', 'whatsapp')];
    });
    stubFetch([{ status: 400, body: { error: { message: 'Recipient cannot receive messages' } } }]);

    const result = await sendMessage(
      { channel: 'whatsapp', providerId: 'whatsapp-meta', to: '923001234567', body: 'Hola!' },
      { META_ACCESS_TOKEN: 'meta_token', META_WA_PHONE_NUMBER_ID: '123456789012' },
    );
    expect(result.error).toBe('Recipient cannot receive messages');
    expect(result.message!.status).toBe('failed');
  });

  it('fails when the WhatsApp phone number id is missing (thrown by the Cloud adapter)', async () => {
    vi.stubEnv('META_ACCESS_TOKEN', 'meta_token');
    const fetchMock = stubBoobyTrappedFetch();
    await seedCommunications((c) => {
      c.providers = [operationalProvider('whatsapp-meta', 'whatsapp')];
    });

    const result = await sendMessage(
      { channel: 'whatsapp', providerId: 'whatsapp-meta', to: '923001234567', body: 'Hola!' },
      { META_ACCESS_TOKEN: 'meta_token' },
    );
    expect(result.error).toBe(
      'Valid numeric WhatsApp Phone Number ID is required (META_WA_PHONE_NUMBER_ID or Cloudflare KV).',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails when the WhatsApp recipient is not a valid E.164 digit string', async () => {
    vi.stubEnv('META_ACCESS_TOKEN', 'meta_token');
    vi.stubEnv('META_WA_PHONE_NUMBER_ID', '123456789012');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('whatsapp-meta', 'whatsapp')];
    });
    const fetchMock = stubBoobyTrappedFetch();

    const result = await sendMessage(
      { channel: 'whatsapp', providerId: 'whatsapp-meta', to: 'not-a-phone', body: 'Hola!' },
      { META_ACCESS_TOKEN: 'meta_token', META_WA_PHONE_NUMBER_ID: '123456789012' },
    );
    expect(result.error).toBe(
      'Recipient phone number must contain 7–16 digits with country code (E.164 digits).',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires META_ACCESS_TOKEN even when the provider row is operational', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    await seedCommunications((c) => {
      c.providers = [operationalProvider('whatsapp-meta', 'whatsapp')];
    });
    const result = await sendMessage(
      { channel: 'whatsapp', providerId: 'whatsapp-meta', to: '923001234567', body: 'Hola!' },
      EMPTY_ENV,
    );
    expect(result.error).toBe('META_ACCESS_TOKEN is not configured in Settings > Secrets.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects sms and voice dispatch as not implemented even for operational providers', async () => {
    const fetchMock = stubBoobyTrappedFetch();
    await seedCommunications((c) => {
      c.providers = [operationalProvider('sms-twilio', 'sms'), operationalProvider('voice-twilio', 'voice')];
    });

    const sms = await sendMessage(
      { channel: 'sms', providerId: 'sms-twilio', to: '+15550001111', body: 'SMS body' },
      EMPTY_ENV,
    );
    expect(sms.error).toContain('not implemented');
    expect(sms.message!.status).toBe('failed');

    const voice = await sendMessage(
      { channel: 'voice', providerId: 'voice-twilio', to: '+15550001111', body: 'Voice body' },
      EMPTY_ENV,
    );
    expect(voice.error).toContain('not implemented');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* sendConversationMessage                                             */
/* ------------------------------------------------------------------ */

describe('sendConversationMessage', () => {
  it('fails when the conversation does not exist', async () => {
    const result = await sendConversationMessage(
      {
        conversationId: 'CONV-MISSING',
        channel: 'email',
        providerId: 'email-resend',
        to: 'a@b.com',
        body: 'hi',
      },
      EMPTY_ENV,
    );
    expect(result.error).toBe('Conversation not found.');
    expect(result.conversation).toBeUndefined();
  });

  it('fails when the provider id is unknown', async () => {
    await seedCommunications((c) => {
      c.conversations.push(makeConversation());
    });
    const result = await sendConversationMessage(
      {
        conversationId: 'CONV-1',
        channel: 'email',
        providerId: 'ghost-provider',
        to: 'a@b.com',
        body: 'hi',
      },
      EMPTY_ENV,
    );
    expect(result.error).toBe('Communication provider not found.');
  });

  it('sends, attaches the message to the conversation and resets unread state', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_live_key');
    await seedCommunications((c) => {
      c.providers = [operationalProvider('email-resend', 'email')];
      c.conversations.push(
        makeConversation({
          id: 'CONV-EMAIL',
          channel: 'email',
          participantPhone: 'buyer@example.com',
          unreadCount: 5,
          status: 'pending',
          leadId: 55,
          customerId: 'cust-55',
        }),
      );
    });
    const fetchMock = stubFetch([{ status: 200, body: { id: 're_conv_1' } }]);

    const result = await sendConversationMessage(
      {
        conversationId: 'CONV-EMAIL',
        channel: 'email',
        providerId: 'email-resend',
        to: 'buyer@example.com',
        body: 'Following up',
      },
      { RESEND_API_KEY: 're_live_key' },
    );

    expect(result.error).toBeUndefined();
    expect(result.conversation).toMatchObject({ id: 'CONV-EMAIL', status: 'open', unreadCount: 0 });
    expect(result.message).toMatchObject({
      status: 'sent',
      conversationId: 'CONV-EMAIL',
      leadId: 55,
      customerId: 'cust-55',
      providerMessageId: 're_conv_1',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Persisted conversation state is refreshed by the outer save.
    const saved = await loadDb();
    expect(saved.communications.conversations[0]).toMatchObject({ status: 'open', unreadCount: 0 });

    // Stale-snapshot fix (security/consistency): sendConversationMessage now
    // re-loads the fresh state after sendMessage persists, so the sent
    // message row SURVIVES the outer save instead of being clobbered.
    expect(saved.communications.messages).toHaveLength(1);
    expect(saved.communications.messages[0]).toMatchObject({
      id: result.message!.id,
      conversationId: 'CONV-EMAIL',
      status: 'sent',
      providerMessageId: 're_conv_1',
    });
  });

  it('propagates dispatch errors without mutating the conversation', async () => {
    await seedCommunications((c) => {
      c.conversations.push(makeConversation({ id: 'CONV-STALE', unreadCount: 3 }));
    });
    const result = await sendConversationMessage(
      {
        conversationId: 'CONV-STALE',
        channel: 'email',
        providerId: 'email-resend', // still awaiting_configuration after resetDb
        to: 'buyer@example.com',
        body: 'hi',
      },
      EMPTY_ENV,
    );
    expect(result.error).toContain('not operational');
    expect(result.conversation).toBeUndefined();
    expect(result.message).toBeUndefined();
    // Conversation untouched on disk.
    const saved = await loadDb();
    expect(saved.communications.conversations.find((c) => c.id === 'CONV-STALE')!.unreadCount).toBe(3);
  });
});
