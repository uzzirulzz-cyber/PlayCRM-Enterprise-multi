# PlayBeat Digital: Shopify → CRM order event sync

## Scope

This is a staged, single-store HTTPS webhook receiver for `nazv-qds02p-vp.myshopify.com` (public storefront `https://playbeat.live`).
The CRM Worker serves it at `https://org.playbeat.digital/api/shopify/webhooks/orders`.
It accepts only Shopify `orders/create` and `orders/paid`; the latter records Shopify's paid status, **not** a confirmed bank payout.
Both are stored in the existing private CRM integration event log. The order count is derived from unique order-created events.
No webhook credits attributed revenue, marks a CRM deal settled, or releases a software license. No raw customer payload, contact details or private portfolio code are stored.

The existing registry source is `playbeatarena-shopify` (`DOM-arena-shopify`). Keep it inactive until staging tests, configuration and authenticated delivery are confirmed. The legacy `playbeat-live` source stays disabled.

## Deployment and setup (not executed by this branch)

1. Run typecheck, lint, format check, unit tests, and Worker dry-run. Review the draft PR and deploy to a staging Worker first; verify the production Worker name and custom domain before any production deployment.
2. Use the **signing secret for the app that owns the webhook subscriptions** (the Shopify app client secret for app-managed HTTPS webhooks). Store it only as a Cloudflare Worker secret named `SHOPIFY_WEBHOOK_SECRET`; never place it in repository files, public DNS, an issue, or chat. Do not confuse the app client secret with an Admin API access token. Do not use the ChatGPT connector's credentials for this separate integration.
3. For the installed custom PlayBeat Arena Integration app, configure HTTPS subscriptions to `orders/create` and `orders/paid` on the verified endpoint. Keep the app limited to the intended store. If using `include_fields`, include `admin_graphql_api_id`, `test`, `financial_status`, `created_at`, `updated_at`, and `total_price_set.shop_money`. Confirm the subscription owner and signing key match before enabling. Do not register a webhook until the receiver is deployed and able to authenticate deliveries.
4. Through the authenticated CRM domain registry, update the existing source to permit only `order.created` and `order.paid` and enable it when ready. The receiver uses the Shopify HMAC, not the general registry bearer secret: do not set a generic bearer solely for this integration. Leave `payment.completed` excluded; it is not proof of bank settlement.
5. Send authenticated test notifications. Shopify test orders are acknowledged but do not create business events or change counts. Confirm malformed requests and wrong signatures fail; use a non-production integration database for synthetic non-test events, including concurrent duplicates and paid-before-created delivery.
6. Confirm real order events with the shop's authenticated Admin API. Keep the CRM integration marked pending until authenticated business events arrive. Establish a reconciliation job for missed deliveries, refunds, cancellations, and gateway settlement receipts before using any event data for financial reporting or digital fulfillment.

A sale marked paid in Shopify may have been recorded manually, collected through a payment gateway, or not yet paid out. Record settled revenue only from separately validated bank/gateway settlement evidence. Do not count test orders or paid events as settled cash. This receiver does not enable live checkout, activate a gateway, create a buyer invoice, or deliver digital codes.

## Security and retry behavior

HTTPS HMAC-SHA256 verification uses the exact raw bytes; missing/invalid signatures fail closed. The receiver permits one canonical store, a fixed topic allowlist, a 1 MiB stream limit, and the active CRM registry's explicit event permissions. Valid Shopify test orders are acknowledged without side effects. Real events are stored once per canonical business order and event type in an atomic D1 batch; duplicate deliveries safely return 200. Transient storage/configuration failures return 503 so Shopify can retry. No secrets or raw payloads are returned. Restrict signing-key access and monitor failed webhook deliveries in Shopify.

References:

- [Shopify delivery verification](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries)
- [Shopify webhook delivery structure](https://shopify.dev/docs/apps/build/webhooks/delivery-structure)
- [Cloudflare D1 transactions](https://developers.cloudflare.com/d1/sql-api/sql-statements/#transactions)
