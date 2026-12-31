# Manual bank transfer — staging-only owner-signed invoice and reconciliation

This is an isolated draft, not an enabled account or live payment. Never merge or deploy this branch without review and separate production approval. No real account information, customer data, KYC, secret values or payment transactions belong in Git, fixtures or CI.

## Supported scope

Only owner-authorized company bank transfer invoices with buyer acceptance evidence, on an exact approved sent non-demo quote. PKR local company bank transfer and USD ACH/wire are separately selectable rails; no FX, no instant-settlement guarantee, no THB/CNH, no automatic personal payer acceptance. USD requires an independently verified approved business payer and correct receiving method. Current account limits/availability and beneficiary instructions must be verified by owner before any activation. The configured limit is a per-invoice ceiling, not a promise of monthly capacity.

## Server configuration

Default disabled; no live mode is implemented. In isolated staging only, MANUAL_BANK_MODE=staging and MANUAL_BANK_RAILS_JSON (secret-backed server metadata) contain an array of separately verified rail objects with id/version/orgId/currency/method/enabled/verifiedUntil/approvalRef/maxMinor/beneficiary/bankName/account/routing. Use synthetic values in staging; store no real details in source or public UI config. PKR method local_transfer, USD method ach or wire (routing required). Expired, missing, duplicate or mismatched rail configuration fails closed. No raw KYC or account statement is returned; just eligible receiving fields to an authenticated invoice customer.

## Owner and customer journey

1. Named owner signs in individually with OAuth session; shared PIN, dev fallback, admin, finance, and machine bearer credentials do not authorize issue/review. Owner selects an existing sent approved non-demo quote, attests recorded buyer acceptance and payer eligibility, selects matching configured rail, and types signed-in email. Server reads exact native-currency amount from quote, denies any prior provider payment on deal and creates one immutable invoice per quote/deal. No automatic creation from anonymous cart or unaccepted proposal.
2. Owner receives a 256-bit random capability link once. Token is in fragment, stored hashed in relational database, expires at earliest quote/rail/seven-day expiry. Copy only to approved payer using authorized channel; no contact is sent by this implementation. Public page shows no bank account details. Capability-authenticated POST validates the token, current exact rail version/method/merchant, and only then returns receiving details. Instructions disappear once claim is pending or bank ledger settled.
3. Payer submits exact amount/currency and unique bank transfer reference. Receipt state is pending_review (counted false), no delivery or cash recognition. Immutable append-only table and unique constraints reject conflicting/reused references.
4. Individually authenticated owner independently inspects real cleared company bank credit and payer match in restricted statement/receipt, enters its unique bank reference, evidence record reference, exact matching amount/currency, posted time, typed email signature and SHA-256 digest. File selection hashes locally without uploading the document. Owner must retain actual receipt in approved restricted storage; this feature records its digest and reference, not a claim that it independently fetched or verified the bank statement. Duplicate evidence/receipt handling and append-only settlement table ensure one owner-signed settlement per invoice. Current rail and conflicting provider ledger checks fail closed. Only this new bank ledger status becomes settled; CRM deal stage, generic revenue KPI and storefront fulfillment are not automatically altered. Bank transfer is never assumed instant.

## Cutover blockers / sequencing

- Draft based on main d240a5b2; coordinate with outstanding PR19/20/21/22, especially Worker/app routing and migration numbering before integration. Rebase, reproduce CI, and validate D1 migration/foreign keys/triggers in isolated preview (local SQLite relational adapter tests do not prove remote D1).
- Individual owner OAuth login must work; fix/verify redirect and tenant ownership before live access. Existing workspace PIN alone is insufficient.
- Owner verifies current company beneficiary, each method, specific payer eligibility, provider account limits and retention process. Do not publish account credentials/KYC; configure actual bank fields as server secrets only after separate explicit authorization. Add account-specific monthly risk/volume control and edge rate limits before production.
- Current staging draft deliberately has no live enable flag, no payment transfers, no automatic receipt uploads, no bank API credentials, no legacy backfill, no automatic retail receipt approval. A lost/expired issued link or canceled accepted quote requires owner-controlled revocation/reissue design before real rollout. Existing quote or deal cannot be blindly re-issued to evade duplicate checks.
- Customer-facing storefront separate draft routes bank option to existing buyer inquiry, preserves explicit nonbank rails, and blocks legacy bank auto-fulfillment. In proxy mode deploy/verify origin guard first before allowing generic approvals. Coordinate both drafts, actual account verification and secure owner access, then request separate owner approval for exact live cutover. No production changes now.

Official provider guidance:
https://help.nayapay.com/article/113-what-are-the-payment-options-for-my-customers
https://help.nayapay.com/article/154-can-i-receive-money-against-my-online-sales-in-my-nayapay-arc-account
https://www.worldfirst.com/sasia/help-center/faqs/receiving-money-with-worldfirst/
