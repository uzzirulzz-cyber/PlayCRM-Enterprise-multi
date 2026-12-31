# Polar signed event receipt staging draft (not deployed)

## Verified defects

- Playbeatstore main cloudflare/worker.ts has no matching POST /checkout or Polar webhook receiver.
- CRM PlayCRM-Enterprise-multi main server/routes/polar.ts POST /api/polar/webhook validates obsolete webhook-secret header; audit-only asynchronous write is not durable acknowledgment. server/worker/handler.ts excludes it from PIN bypass.
- Same CRM server/salesflow/paymentRoutes.ts POST /api/flow/webhooks/polar uses the same obsolete verifier in server/polarWebhook.ts, then calls mutation logic in server/salesflow/webhooks.ts. Its payment_bindings table and checkout creation only map a quote reference to internal org/deal/currency/amount; actual Polar checkout is explicitly live:false, placeholder CH-reference, no provider order ID. Never backfill from buyer-supplied metadata.
- Current live worker/Polar endpoint status unverified; dashboard sign-in required. No actual order or payout proven.

## Local prototype supplied

server/polarReceipt.mjs uses exact POST paths /api/polar/webhook and /api/flow/webhooks/polar; verify raw bytes HMAC over webhook-id.timestamp.body, strict five-minute window and explicit standard/legacy secret scheme, exact API version 2026-10, actual merchant and order/checkout IDs, integer minor amount, currency, paid/refund status; receipt-only state. No logs with raw payload. No charge, ledger mutation, Won/Settled. server/polarReceiptRoutes.ts relational adapter uses atomic INSERT SELECT from authoritative preexisting binding; unique event key; durable readback distinguishes duplicate/conflict. Any missing binding, invalid signature, unavailable DB, wrong merchant or mismatched amount/currency fails closed. Test fixtures use synthetic keys. These are prototypes not production integration.

## Required integration and separate go-live approvals

1. Confirm exact repo revision and actual production service routing; use staging branch only. Add migration based on migrations/0006_polar_receipts.sql with foreign keys to tenant/quote and a real, independently verified provider order/checkout binding. Binding must be created only by approved legitimate checkout creation response or separately authorized provider reconciliation, not webhook caller or fake CH-reference. Verify SDK payload fields for exact endpoint version; pin @polar-sh/sdk corresponding version and prefer its validateEvent, supporting chosen documented signing scheme. Current repo does not contain SDK. Field-level mapping and tax/total conventions must be validated on genuine authorized read-only order data before backfill. Restrict live/test environments separately; no test receipts become cash.
2. Wire both exact POST paths into the same receiver at server/worker/handler.ts before generic PIN gate, only when explicitly configured staging; missing config or DB returns 503, and no fallback to legacy handler. For local Express app, install exact receiver with bounded express.raw before JSON parser and remove old registrations; explicitly block aliases and restrict generic prefix exemption to exact known non-Polar provider paths. Never broaden the PIN gate.
3. Validate the relational atomic INSERT SELECT/unique/read-back adapter on an isolated actual D1 binding. Use real provider event UUID header, not body id. Treat duplicate exact payload as 202; conflicts 409; no swallowed DB failure. Ensure retailer order_id and checkout_id match trusted binding; missing mapping is reconciliation blocker, not receipt. Test D1 concurrent replay/restart and both route aliases via Worker and Express.
4. Retain only minimal metadata and payload hash. Do not log body, customer details, payment credentials or secret. Add restricted internal reconciliation UI, with explicit operator approval and separate provider paid vs pending vs bank-settled statuses. Refund receipts never automatically mutate cash. Validate refunds separately for amount/currency/actual credit; investigate discrepancies.
5. Validate all fixtures, regression tests, coverage, D1 migration, and Worker route via local/preview with isolated synthetic configuration. Existing flow tests expect automatic ledger mutation; update deliberately for new receipt-only semantics. Do not merge/update production or Polar dashboard without separate approval. Only after proving both receiver paths fail closed and valid staging event ack follows durable insert, approve migration/backfill and endpoint change; inspect delivery failure logs, then approved replay and compare actual provider records against bank settlement. Never issue a real test charge.

Official references:
https://test.polar.sh/docs/integrate/webhooks/delivery
https://test.polar.sh/docs/integrate/webhooks/endpoints
https://test.polar.sh/docs/api-reference/2026-10/versioning
https://test.polar.sh/docs/integrate/webhooks/events

## Repository draft implementation

Both exact paths now use the new receipt middleware in the Express app before JSON parsing and logs, and the Worker before tenant PIN verification; old route registrations and broad Polar auth exemptions are removed. The old legacy helper remains only for isolated legacy unit-test compatibility, not as any network entry point. The staging-only feature accepts no live mode. The SQL migration and relational adapter are provided, but no provider-binding write/import route or live enablement is provided. D1 production migrations, actual order procurement/backfill, signing scheme/version confirmation and future externally approved live integration remain separate changes; no production rollout is approved by this draft.
