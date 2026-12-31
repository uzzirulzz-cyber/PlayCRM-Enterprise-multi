import React, { useState } from 'react';
type Rail = { id: string; currency: string; method: string; maxMinor: number };
type Entry = {
  id: string;
  quote_ref: string;
  currency: string;
  amount_minor: number;
  method: string;
  approved_payer: string;
  status: string;
  payer_ref?: string;
  bank_receipt_ref?: string;
  evidence_ref?: string;
  signed_at?: string;
  signer_email?: string;
};
const field = 'w-full rounded border border-slate-600 bg-slate-900 p-2 text-sm text-white';
const button = 'rounded bg-sky-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40';
export function ManualBankPanel() {
  const [rails, setRails] = useState<Rail[]>([]),
    [rows, setRows] = useState<Entry[]>([]),
    [info, setInfo] = useState(''),
    [signer, setSigner] = useState(''),
    [link, setLink] = useState('');
  const [quoteId, setQuoteId] = useState(''),
    [railKey, setRailKey] = useState(''),
    [payer, setPayer] = useState(''),
    [acceptance, setAcceptance] = useState(''),
    [signed, setSigned] = useState(''),
    [buyerAccepted, setBuyerAccepted] = useState(false),
    [payerEligible, setPayerEligible] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null),
    [receipt, setReceipt] = useState(''),
    [evidence, setEvidence] = useState(''),
    [evidenceHash, setEvidenceHash] = useState(''),
    [posted, setPosted] = useState(''),
    [verified, setVerified] = useState(false),
    [matched, setMatched] = useState(false),
    [reviewSign, setReviewSign] = useState('');
  async function call(path: string, body?: unknown) {
    const r = await fetch('/api/flow/manual-bank' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await r.json();
    if (!r.ok) throw Error(String(data.code || 'Bank transfer unavailable').replaceAll('_', ' '));
    return data;
  }
  async function load() {
    try {
      const d = await call('');
      setRails(d.rails);
      setRows(d.invoices);
      setSigner(d.signer);
      setInfo('Owner bank transfer ledger loaded.');
    } catch (e) {
      setInfo((e as Error).message);
    }
  }
  async function issue() {
    setLink('');
    try {
      const choice = rails.find((r) => r.id + '|' + r.method === railKey);
      if (!choice) return;
      const d = await call('/invoices', {
        quoteId: Number(quoteId),
        railId: choice.id,
        method: choice.method,
        approvedPayer: payer,
        buyerAcceptanceRef: acceptance,
        signedBy: signed,
        buyerAccepted,
        payerEligible,
      });
      setLink(location.origin + d.customerPath);
      setInfo('Invoice issued. Copy secure access link now; no payment has been received.');
      setSigned('');
      await load();
    } catch (e) {
      setInfo((e as Error).message);
    }
  }
  async function verify() {
    if (!selected) return;
    try {
      await call('/invoices/' + encodeURIComponent(selected.id) + '/verify', {
        bankReceiptRef: receipt,
        evidenceRef: evidence,
        evidenceSha256: evidenceHash,
        bankPostedAt: new Date(posted).toISOString(),
        amountMinor: selected.amount_minor,
        currency: selected.currency,
        signedBy: reviewSign,
        verifiedBankCredit: verified,
        approvedPayerMatched: matched,
      });
      setInfo('Owner-reviewed bank settlement recorded. No automatic fulfillment or deal-stage change.');
      setSelected(null);
      setReviewSign('');
      await load();
    } catch (e) {
      setInfo((e as Error).message);
    }
  }
  return (
    <section className="pb-card space-y-3 rounded-2xl p-4">
      <h2 className="font-heading text-sm font-bold text-white">
        Manual bank transfer • secure invoice &amp; receipt review
      </h2>
      <p className="text-xs text-slate-400">
        Owner-only, individually signed in. Staging only until account verification and release approval. PKR
        local bank transfer or eligible USD ACH/wire; no automatic delivery or instant-settlement promise.
      </p>
      <button className={button} onClick={() => void load()}>
        Load owner ledger
      </button>
      {info && (
        <p role="status" className="text-sm text-amber-200">
          {info}
        </p>
      )}
      {signer && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void issue();
          }}
        >
          <h3 className="text-sm font-semibold text-white">Issue a secure link for a buyer-accepted quote</h3>
          <label className="block text-xs text-slate-300">
            Approved/sent quote ID
            <input
              className={field}
              type="number"
              min="1"
              required
              value={quoteId}
              onChange={(e) => setQuoteId(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-300">
            Verified rail and method
            <select className={field} required value={railKey} onChange={(e) => setRailKey(e.target.value)}>
              <option value="">Select verified rail</option>
              {rails.map((r) => (
                <option key={r.id + '|' + r.method} value={r.id + '|' + r.method}>
                  {r.currency} {r.method} (configured per-invoice ceiling {(r.maxMinor / 100).toFixed(2)})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-300">
            Approved payer legal name
            <input
              className={field}
              required
              maxLength={120}
              value={payer}
              onChange={(e) => setPayer(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-300">
            Buyer acceptance evidence reference (not private data)
            <input
              className={field}
              required
              value={acceptance}
              onChange={(e) => setAcceptance(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-300">
            <input
              type="checkbox"
              required
              checked={buyerAccepted}
              onChange={(e) => setBuyerAccepted(e.target.checked)}
            />{' '}
            Buyer accepted the exact quotation
          </label>
          <label className="block text-xs text-slate-300">
            <input
              type="checkbox"
              required
              checked={payerEligible}
              onChange={(e) => setPayerEligible(e.target.checked)}
            />{' '}
            Payer and method independently verified eligible
          </label>
          <label className="block text-xs text-slate-300">
            Type your signed-in owner email to sign
            <input
              className={field}
              required
              type="email"
              value={signed}
              onChange={(e) => setSigned(e.target.value)}
            />
          </label>
          <button className={button} disabled={!rails.length}>
            Issue secure invoice link
          </button>
        </form>
      )}
      {link && (
        <div className="rounded p-3 bg-slate-900">
          <p className="text-xs text-amber-200">
            Access link is shown once. Share only with this approved payer.
          </p>
          <input className={field} readOnly value={link} />
          <button className={button} onClick={() => void navigator.clipboard?.writeText(link)}>
            Copy secure link
          </button>
        </div>
      )}
      {rows.map((r) => (
        <div key={r.id} className="rounded border border-slate-700 p-3 text-xs text-slate-200">
          <p>
            {r.id} · {r.quote_ref} · {r.currency} {(r.amount_minor / 100).toFixed(2)} ·{' '}
            {r.status.replaceAll('_', ' ')}
          </p>
          {r.payer_ref && <p>Customer reference: {r.payer_ref}</p>}
          {r.signed_at && (
            <p>
              Owner verified bank receipt {r.bank_receipt_ref} · evidence {r.evidence_ref} · {r.signed_at}
            </p>
          )}
          {r.status === 'pending_review' && (
            <button
              className={button}
              onClick={() => {
                setSelected(r);
                setReceipt('');
                setEvidence('');
                setEvidenceHash('');
                setPosted('');
                setVerified(false);
                setMatched(false);
                setReviewSign('');
              }}
            >
              Review bank receipt
            </button>
          )}
        </div>
      ))}
      {selected && (
        <form
          className="space-y-2 rounded border border-slate-700 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p className="text-sm text-white">
            Verify {selected.currency} {(selected.amount_minor / 100).toFixed(2)} for{' '}
            {selected.approved_payer}
          </p>
          <label className="block text-xs text-slate-300">
            Unique posted bank receipt reference
            <input className={field} required value={receipt} onChange={(e) => setReceipt(e.target.value)} />
          </label>
          <label className="block text-xs text-slate-300">
            Restricted receipt/statement evidence reference
            <input
              className={field}
              required
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-300">
            Choose the independently reviewed bank receipt file to calculate its SHA-256 locally (file never
            uploaded)
            <input
              className={field}
              type="file"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                setEvidenceHash('');
                if (!file) return;
                if (file.size > 20 * 1024 * 1024) {
                  setInfo('Receipt too large for local hashing; enter verified SHA-256 instead.');
                  return;
                }
                try {
                  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
                  setEvidenceHash(
                    Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''),
                  );
                } catch {
                  setInfo('Could not hash receipt; enter verified SHA-256 instead.');
                }
              }}
            />
          </label>
          <label className="block text-xs text-slate-300">
            Verified receipt SHA-256 digest
            <input
              className={field}
              required
              pattern="[0-9a-f]{64}"
              value={evidenceHash}
              onChange={(e) => setEvidenceHash(e.target.value.toLowerCase())}
            />
          </label>
          <label className="block text-xs text-slate-300">
            Posted date/time
            <input
              className={field}
              type="datetime-local"
              required
              value={posted}
              onChange={(e) => setPosted(e.target.value)}
            />
          </label>
          <label className="block text-xs text-slate-300">
            <input
              type="checkbox"
              required
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />{' '}
            Independently verified cleared company bank credit and exact currency/amount
          </label>
          <label className="block text-xs text-slate-300">
            <input
              type="checkbox"
              required
              checked={matched}
              onChange={(e) => setMatched(e.target.checked)}
            />{' '}
            Bank remitter matches approved payer
          </label>
          <label className="block text-xs text-slate-300">
            Type owner email to sign
            <input
              className={field}
              required
              type="email"
              value={reviewSign}
              onChange={(e) => setReviewSign(e.target.value)}
            />
          </label>
          <button className={button}>Record owner-verified settlement</button>
        </form>
      )}
    </section>
  );
}
