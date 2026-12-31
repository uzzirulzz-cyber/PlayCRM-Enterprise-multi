import type { Express } from 'express';
import type { RouteContext } from '../routes/context.ts';
import { recordAudit } from '../tenant/audit.ts';
import { recordFunnelEvent } from './analytics.ts';
import { createSalesFlowRunner, flowBody as bodyOf } from './routeExecution.ts';
import { findDeal, findQuote } from './lookup.ts';
import { dealNetCollected, recordPayment, recordRefund } from './payments.ts';
import { bindCheckout } from './webhooks.ts';
import { actorOf, errorStatus, idOf } from './routeHelpers.ts';
import { recordProviderEvent, markProviderEvent } from './providerLedger.ts';
export function registerPaymentRoutes(app: Express, ctx: RouteContext) {
  const run = createSalesFlowRunner(ctx);

  // ---- Checkout, payments, refunds ------------------------------------------------
  app.post('/api/flow/checkout', async (req, res) =>
    run(
      req,
      res,
      'checkout.create',
      async (state, helpers) => {
        const body = bodyOf(req);
        const quote = findQuote(state, idOf(body.quoteId));
        if (!quote) return { status: 404, body: { error: 'Quote not found.' } };
        if (quote.status !== 'sent' && quote.status !== 'approved') {
          return {
            status: 409,
            body: { error: `Quote is ${quote.status}; it must be approved and sent before checkout.` },
          };
        }
        const deal = findDeal(state, quote.dealId);
        recordFunnelEvent(state, {
          event: 'checkout_started',
          source: deal?.source,
          campaign: deal?.utm?.campaign,
          currency: quote.currency,
          value: quote.total,
          demo: Boolean(body.demo) || quote.demo,
        });
        // Binding the reference to this organization is what lets a later provider
        // webhook attribute a payment without the payload naming a tenant.
        await bindCheckout(helpers.db, {
          provider: 'polar',
          reference: quote.reference,
          orgId: helpers.principal.orgId,
          dealId: quote.dealId,
          quoteId: quote.id,
          amount: quote.total,
          currency: quote.currency,
        });
        return {
          status: 201,
          body: {
            checkoutId: `CH-${quote.reference}`,
            reference: quote.reference,
            amount: quote.total,
            currency: quote.currency,
            status: 'created',
            live: false,
            note: 'No live payment session was created: real checkout stays disabled until payments are explicitly approved.',
          },
        };
      },
      { write: true, audit: { action: 'checkout.started', targetType: 'checkout' } },
    ),
  );

  app.post('/api/flow/payments', async (req, res) =>
    run(
      req,
      res,
      'payments.record',
      async (state, helpers) => {
        const ledger = await recordProviderEvent(helpers.db, helpers.principal.orgId, req.body, 'payment');
        const result = recordPayment(state, req.body, actorOf(req.body));
        if (!result.ok) {
          await markProviderEvent(helpers.db, ledger, 'failed', result.error);
          return { status: errorStatus(result.error), body: { error: result.error } };
        }
        const disposition =
          result.outcome === 'duplicate'
            ? 'duplicate'
            : ledger.disposition === 'out_of_order'
              ? 'out_of_order'
              : 'processed';
        await markProviderEvent(helpers.db, ledger, disposition, null);
        await recordAudit(helpers.db, {
          orgId: helpers.principal.orgId,
          actorId: helpers.principal.userId,
          actorRole: helpers.principal.role,
          action: result.outcome === 'recorded' ? 'payment.recorded' : 'payment.replayed',
          targetType: 'payment',
          targetId: result.payment.id,
          outcome: 'success',
          detail: { currency: result.payment.currency, amount: result.payment.amount },
        });
        return {
          status: result.outcome === 'recorded' ? 201 : 200,
          body: {
            outcome: result.outcome,
            counted:
              result.outcome === 'recorded' &&
              result.payment.status === 'confirmed' &&
              ledger.disposition !== 'out_of_order',
            delivery: ledger,
            payment: result.payment,
            dealId: result.deal.id,
            netCollected: dealNetCollected(state, result.deal.id),
            ...(result.outcome === 'duplicate'
              ? { note: 'Replayed delivery: existing payment acknowledged, revenue unchanged.' }
              : {}),
          },
        };
      },
      { write: true },
    ),
  );

  app.post('/api/flow/payments/:id/refund', async (req, res) =>
    run(
      req,
      res,
      'payments.refund',
      async (state, helpers) => {
        const body = { paymentId: idOf(req.params.id), ...bodyOf(req) };
        const ledger = await recordProviderEvent(helpers.db, helpers.principal.orgId, body, 'refund');
        const result = recordRefund(state, body, actorOf(req.body));
        if (!result.ok) {
          await markProviderEvent(helpers.db, ledger, 'failed', result.error);
          return { status: errorStatus(result.error), body: { error: result.error } };
        }
        await markProviderEvent(
          helpers.db,
          ledger,
          result.outcome === 'duplicate' ? 'duplicate' : 'processed',
          null,
        );
        await recordAudit(helpers.db, {
          orgId: helpers.principal.orgId,
          actorId: helpers.principal.userId,
          actorRole: helpers.principal.role,
          action: result.outcome === 'recorded' ? 'payment.refunded' : 'payment.refund_replayed',
          targetType: 'refund',
          targetId: result.refund.id,
          outcome: 'success',
          detail: { currency: result.refund.currency, amount: result.refund.amount },
        });
        return {
          body: {
            outcome: result.outcome,
            counted: result.outcome === 'recorded',
            delivery: ledger,
            refund: result.refund,
            payment: result.payment,
            netCollected: dealNetCollected(state, result.payment.dealId),
          },
        };
      },
      { write: true },
    ),
  );
}
