import type { Express } from 'express';
import { appendAudit, loadDb, saveDb } from '../db.ts';
import {
  createMetaAdResource,
  getMetaOverview,
  sendMetaConversionsEvent,
  sendWhatsAppCloudMessage,
} from '../meta/index.ts';
import { processInboundWebhook } from '../communications.ts';
import { validate } from '../validation.ts';
import { metaAdResourceBody, metaCapiEventBody, metaWhatsappSendBody } from '../schemas/meta.ts';
import type { MetaAdResourceInput } from '../../src/types.ts';
import type { RouteContext } from './context.ts';

/**
 * Meta Business portfolio, Conversions API and WhatsApp Cloud API proxy
 * routes. Handlers extracted verbatim from the former createApp() in server.ts.
 */
export function registerMetaRoutes(app: Express, ctx: RouteContext): void {
  app.get('/api/meta/overview', async (_req, res) => {
    try {
      const eco = await ctx.fetchEcosystemCached(false);
      const overview = await getMetaOverview(eco.whatsapp);
      return res.json(overview);
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Meta Graph overview failed.' });
    }
  });

  app.post('/api/meta/sync', async (_req, res) => {
    try {
      const eco = await ctx.fetchEcosystemCached(true);
      const overview = await getMetaOverview(eco.whatsapp);
      const dbState = await loadDb();
      appendAudit(
        dbState,
        'Meta Graph API',
        overview.graphStatus === 'verified'
          ? `Verified System User ${overview.systemUser.id}: ${overview.verifiedPages.length} Pages, ${overview.verifiedWabas.length} WABAs, ${overview.verifiedCatalogs.length} Catalogs`
          : `Meta sync probe (${overview.graphStatus}): ${overview.graphError?.message || 'Pending configuration'}`,
        overview.graphStatus === 'verified' ? 'info' : 'warning',
      );
      await saveDb(dbState);
      return res.json({ overview, state: ctx.mergeIntoState(await loadDb(), eco) });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Meta Graph sync failed.' });
    }
  });

  app.post('/api/meta/ads/resources', validate('body', metaAdResourceBody), async (req, res) => {
    try {
      const eco = await ctx.fetchEcosystemCached(false);
      const body = req.validated!.body as MetaAdResourceInput;
      const idempotencyKey = req.get('x-client-idempotent-key')?.trim();
      if (!idempotencyKey || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
        return res.status(400).json({ error: 'A valid idempotency key is required for Meta ad creation.' });
      }
      const result = await createMetaAdResource(body, eco.whatsapp, idempotencyKey);
      const dbState = await loadDb();
      appendAudit(
        dbState,
        'Meta Marketing API',
        result.ok
          ? `Created paused ${result.resource} ${result.id} in ad account ${body.adAccountId}`
          : `Meta ${result.resource} creation failed: ${result.error.message}`,
        result.ok ? 'info' : 'warning',
      );
      await saveDb(dbState);
      return res.status(result.ok ? 201 : 502).json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Meta Marketing API creation failed.' });
    }
  });

  app.post('/api/meta/capi/event', validate('body', metaCapiEventBody), async (req, res) => {
    try {
      const eco = await ctx.fetchEcosystemCached(false);
      const body = req.validated!.body as {
        datasetId: string;
        eventName?: string;
        value?: number;
        currency?: string;
        email?: string;
        phone?: string;
        externalId?: string;
        eventSourceUrl?: string;
        actionSource?: string;
        testEventCode?: string;
        eventTime?: number;
        customData?: Record<string, unknown>;
        leadId?: string | number;
      };
      const result = await sendMetaConversionsEvent(
        {
          datasetId: body.datasetId,
          eventName: String(body.eventName || 'Lead'),
          value: body.value !== undefined ? Number(body.value) : undefined,
          currency: typeof body.currency === 'string' ? body.currency : 'USD',
          email: body.email,
          phone: body.phone,
          externalId: body.externalId,
          eventSourceUrl: body.eventSourceUrl,
          actionSource: body.actionSource ?? 'website',
          testEventCode: body.testEventCode,
          eventTime: body.eventTime,
          customData: body.customData,
          leadId: body.leadId,
        },
        eco.whatsapp,
      );
      const dbState = await loadDb();
      appendAudit(
        dbState,
        'Meta Conversions API',
        result.ok
          ? `Dispatched ${result.eventName} (${result.eventId}) to Dataset ${result.datasetId} (received: ${result.eventsReceived})`
          : `CAPI dispatch blocked for ${result.datasetId}: ${result.error?.message || 'Unknown error'}`,
        result.ok ? 'info' : 'warning',
      );
      await saveDb(dbState);
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Conversions API dispatch failed.' });
    }
  });

  app.post('/api/meta/whatsapp/send', validate('body', metaWhatsappSendBody), async (req, res) => {
    try {
      const eco = await ctx.fetchEcosystemCached(false);
      const body = req.validated!.body as {
        phoneNumberId: string;
        to: string;
        mode?: 'template' | 'text';
        body?: string;
        templateName?: string;
        languageCode?: string;
      };
      const result = await sendWhatsAppCloudMessage(
        {
          phoneNumberId: body.phoneNumberId,
          to: body.to,
          mode: body.mode === 'template' ? 'template' : 'text',
          body: body.body,
          templateName: body.templateName,
          languageCode: body.languageCode,
        },
        eco.whatsapp,
      );
      const dbState = await loadDb();
      appendAudit(
        dbState,
        'WhatsApp Cloud API',
        result.ok
          ? `Sent WhatsApp ${body.mode === 'template' ? 'template' : 'message'} to +${result.to} (${result.messageId || 'accepted'})`
          : `WhatsApp Cloud send failed for +${result.to}: ${result.error?.message || 'Unknown error'}`,
        result.ok ? 'info' : 'warning',
      );
      await saveDb(dbState);
      return res.status(result.ok ? 200 : 502).json(result);
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'WhatsApp Cloud API send failed.' });
    }
  });

  // Meta webhook endpoint for WhatsApp Cloud API inbound events.
  // Configure this URL in the Meta dashboard:
  //   https://playbeat.digital/api/lp/webhooks/meta
  //   https://org.playbeat.digital/api/lp/webhooks/meta
  // Set the same verify token in META_WEBHOOK_VERIFY_TOKEN (server secret).
  app.get('/api/lp/webhooks/meta', async (_req, res) => {
    try {
      const mode = _req.query['hub.mode'];
      const verifyToken = _req.query['hub.verify_token'];
      const challenge = _req.query['hub.challenge'];
      const expectedToken = (process.env['META_WEBHOOK_VERIFY_TOKEN'] || '').trim();

      if (!expectedToken) {
        return res.status(500).json({ error: 'META_WEBHOOK_VERIFY_TOKEN is not configured.' });
      }

      if (mode === 'subscribe' && verifyToken === expectedToken && typeof challenge === 'string') {
        return res.status(200).send(challenge);
      }

      return res.status(403).json({ error: 'Meta webhook verification failed.' });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Meta webhook verification failed.' });
    }
  });

  app.post('/api/lp/webhooks/meta', async (req, res) => {
    try {
      const signature = req.headers['x-hub-signature-256'] as string | undefined;
      const rawBody = (req as { rawBody?: string }).rawBody;
      const result = await processInboundWebhook(
        { providerId: 'whatsapp-meta', body: req.body, signature, rawBody },
        process.env as Record<string, string | undefined>,
      );
      if (result.error) {
        return res.status(400).json({ error: result.error });
      }
      return res.json({ received: true, message: result.message, conversation: result.conversation });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Meta webhook processing failed.' });
    }
  });
}
