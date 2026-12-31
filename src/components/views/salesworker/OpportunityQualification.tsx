import React, { useEffect, useState, useCallback } from 'react';
import {
  OPPORTUNITY_GATES,
  type OpportunityBoard,
  type OpportunityRow,
  type OpportunityStage,
} from '../../../types/opportunities';
import { request } from '../../../lib/http';
import { errorMessage } from '../../../lib/errorMessage';
import { btnCls, inputCls, InlineError } from './common';

const label: Record<OpportunityStage, string> = {
  queued: 'Awaiting screen',
  screened: 'Screened',
  ready: 'Ready for owner',
  sent: 'Sent (owner)',
  won: 'Won (owner)',
  settled: 'Settled (owner)',
};
const endpoint = '/api/flow/opportunities';
const post = <T,>(path: string, body: unknown, method = 'POST') =>
  request<T>(endpoint + path, { method, body: JSON.stringify(body) });
type ImportResult = {
  provided: number;
  newCandidates?: number;
  inserted?: number;
  refreshed?: number;
  duplicates: number;
  dryRun: boolean;
};
const example = {
  platform: '',
  listingId: '',
  url: '',
  title: '',
  kind: 'marketplace',
  account: '',
  listingOpen: null,
  fee: null,
  feeUnit: '',
  personnel: '',
  channel: 'none',
  deadline: '',
  deadlineDetail: '',
  owner: '',
  gates: OPPORTUNITY_GATES.map((_, i) => ({
    gate: i + 1,
    status: 'unknown',
    pass: false,
    evidence: '',
    checkedAt: '',
  })),
  scope: '',
  milestones: '',
  proposedPrice: '',
  nextAction: '',
  nextActionDate: '',
};
export const OpportunityQualification: React.FC = () => {
  const [board, setBoard] = useState<OpportunityBoard | null>(null),
    [canRecord, setCanRecord] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState('');
  const [source, setSource] = useState(''),
    [concurrency, setConcurrency] = useState('10'),
    [perLane, setPerLane] = useState('5');
  const [selected, setSelected] = useState<OpportunityRow | null>(null),
    [edit, setEdit] = useState('');
  const [evidence, setEvidence] = useState(''),
    [proposal, setProposal] = useState(''),
    [award, setAward] = useState(''),
    [payment, setPayment] = useState(''),
    [receipt, setReceipt] = useState(''),
    [dealId, setDealId] = useState(''),
    [ledgerRef, setLedgerRef] = useState(''),
    [confirm, setConfirm] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await request<{ board: OpportunityBoard; ownerCanRecord: boolean }>(endpoint);
      setBoard(res.board);
      setCanRecord(res.ownerCanRecord);
      setError('');
    } catch (e) {
      setError(errorMessage(e, 'Unable to load qualification lanes.'));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError('');
    setResult('');
    try {
      setResult(await fn());
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const importRows = (dryRun: boolean) =>
    act(async () => {
      const items = JSON.parse(source);
      const path =
        Array.isArray(items) && items.every((i) => i?.sourceObservation) ? '/source-intake' : '/import';
      const response = await post<ImportResult>(path, {
        items,
        dryRun,
        confirmation: dryRun ? undefined : 'IMPORT_VERIFIED_SOURCE_LISTINGS',
      });
      return dryRun
        ? `Dry-run: ${response.provided} supplied · ${response.newCandidates} new · ${response.duplicates} duplicates. No opportunity records written.`
        : `Imported ${response.inserted} actual source listings; refreshed ${response.refreshed ?? 0} source observations; skipped ${response.duplicates} duplicates.`;
    });
  const choose = (item: OpportunityRow) => {
    setSelected(item);
    setEdit(JSON.stringify(item.input, null, 2));
    setEvidence('');
    setProposal('');
    setAward('');
    setPayment('');
    setReceipt('');
    setDealId('');
    setLedgerRef('');
    setConfirm(false);
  };
  const nextStage =
    selected?.stage === 'screened'
      ? 'ready'
      : selected?.stage === 'ready'
        ? 'sent'
        : selected?.stage === 'sent'
          ? 'won'
          : selected?.stage === 'won'
            ? 'settled'
            : null;
  const r = board?.report;
  return (
    <section className="pb-card rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <h2 className="font-bold text-white">10 qualification lanes</h2>
          <p className="text-xs text-slate-400">
            Actual buyer listings only. Parallel evidence checks, not fake reps. No outreach, bid submission,
            commercial acceptance or payment actions are automated.
          </p>
        </div>
        <button type="button" className={btnCls} onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {error && <InlineError message={error} />}
      {result && (
        <p className="text-sm text-sky-200" role="status">
          {result}
        </p>
      )}
      {board && r ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {board.lanes.map((l) => (
              <div className="pb-subtile rounded-lg p-2 text-xs" key={l.index}>
                <b className="text-slate-100">{l.name}</b>
                <p className="text-slate-400">
                  Screened {l.screened} total · {l.screenedThisCycle} this UTC hour · pending {l.pending}
                </p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
            {[
              ['Screened total', r.screened],
              ['Screened this UTC hour', r.screenedThisCycle],
              ['Owner-submitted', r.submitted.length],
              ['Owner-recorded won', r.won.length],
              ['Settled receipts', r.settled.length],
              ['Blocked (await evidence)', r.stalled.length],
              ['Draft work queue', r.draftQueue.length],
            ].map(([k, v]) => (
              <div className="pb-subtile rounded-lg p-2 text-slate-300" key={k}>
                {k}: <b>{v}</b>
              </div>
            ))}
          </div>
          <p className="text-sm text-emerald-200">
            Owner-confirmed settled receipts only:{' '}
            {r.settled.length
              ? r.settled
                  .map(
                    (x) =>
                      `${x.settlement.currency} ${x.settlement.amount} · receipt ${x.settlement.receipt}`,
                  )
                  .join(' | ')
              : 'No verified settled receipts'}
          </p>
          {r.submitted.length > 0 && (
            <p className="text-xs text-slate-300">
              Submitted IDs: {r.submitted.map((x) => x.id + ' / ' + x.proposalId).join(', ')}
            </p>
          )}
          {r.won.length > 0 && (
            <p className="text-xs text-slate-300">
              Won IDs: {r.won.map((x) => x.id + ' / ' + x.wonRef).join(', ')}
            </p>
          )}
          {r.stalled.map((x) => (
            <p className="text-xs text-amber-200" key={x.id}>
              Await changed evidence {x.id} · {x.cycles} assessment attempts · {x.blocker} · owner {x.owner}
            </p>
          ))}
          {r.draftQueue.map((x) => (
            <p className="text-xs text-emerald-200" key={x.id}>
              {x.action === 'prepare_draft' ? 'Prepare draft' : 'Owner review'} ·{' '}
              <a href={x.url} target="_blank" rel="noopener noreferrer">
                {x.title}
              </a>{' '}
              · {x.owner} · {x.deadline || 'Deadline not published'}
            </p>
          ))}
          {r.deadlines.map((x) => (
            <p className="text-xs text-amber-200" key={x.id}>
              Due within seven days: {x.deadline} · {x.title} · {x.detail}
            </p>
          ))}
          <div className="flex flex-wrap gap-2 items-center">
            <label className="text-xs text-slate-300">
              Parallel lanes{' '}
              <select
                className={inputCls}
                value={concurrency}
                onChange={(e) => setConcurrency(e.target.value)}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-300">
              Items per lane{' '}
              <select className={inputCls} value={perLane} onChange={(e) => setPerLane(e.target.value)}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy}
              className={btnCls}
              onClick={() =>
                void act(async () => {
                  const res = await post<{ lanes: { screened: number }[] }>('/screen', {
                    concurrency: Number(concurrency),
                    perLane: Number(perLane),
                  });
                  return `Screened ${res.lanes.reduce((sum, l) => sum + l.screened, 0)} opportunity records this UTC hourly cycle.`;
                })
              }
            >
              Run qualification cycle
            </button>
          </div>
          <details>
            <summary className="cursor-pointer text-slate-100 text-sm">
              Import buyer opportunities (up to 50; dry-run first)
            </summary>
            <p className="text-xs text-slate-400">
              Paste actual platform/RFP records. The blank schema is not a buyer record. Unknown evidence must
              remain unknown. For authorized source intake, attach sourceObservation (sourceKind,
              authorizationRef, evidenceRef, observedAt, expiresAt); no platform scraping, spending or
              sending. Legacy imports remain on Hold until evidence is refreshed.
            </p>
            <button
              type="button"
              className={btnCls}
              onClick={() => setSource(JSON.stringify([example], null, 2))}
            >
              Show blank schema
            </button>
            <button
              type="button"
              className={btnCls}
              onClick={() =>
                setSource(
                  JSON.stringify(
                    [
                      {
                        ...example,
                        sourceObservation: {
                          sourceKind: 'authorized-platform-feed',
                          authorizationRef: '',
                          evidenceRef: '',
                          observedAt: '',
                          expiresAt: '',
                        },
                      },
                    ],
                    null,
                    2,
                  ),
                )
              }
            >
              Show authorized source schema
            </button>
            <textarea
              aria-label="Buyer opportunity input JSON"
              className={inputCls + ' w-full min-h-40 font-mono text-xs'}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy || !source}
                className={btnCls}
                onClick={() => void importRows(true)}
              >
                Dry-run
              </button>
              <button
                type="button"
                disabled={busy || !source}
                className={btnCls}
                onClick={() => void importRows(false)}
              >
                Import actual listings
              </button>
            </div>
          </details>
          <div className="space-y-2">
            {board.items.map((item) => (
              <div key={item.id} className="pb-subtile p-2 rounded-lg text-xs text-slate-300">
                <div className="flex justify-between gap-2">
                  <div>
                    <a
                      className="text-sky-200 font-semibold"
                      href={item.input.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {item.input.title}
                    </a>{' '}
                    · {board.lanes[item.lane]?.name} · {label[item.stage]}
                    {item.stage === 'ready' && !item.assessment?.ready ? ' (stale; Hold)' : ''}
                    <p>
                      {item.assessment?.ready
                        ? 'Evidence gates pass; awaiting human action'
                        : item.assessment?.blocker || 'Awaiting evidence screening'}
                    </p>
                    <p>
                      Owner: {item.assessment?.owner || item.input.owner || 'Unassigned'}
                      {item.input.deadline ? ' · Deadline ' + item.input.deadline : ''}
                    </p>
                  </div>
                  <button type="button" className={btnCls} onClick={() => choose(item)}>
                    Review evidence
                  </button>
                </div>
                {item.assessment && (
                  <details>
                    <summary className="cursor-pointer">Nine gate results</summary>
                    <ol className="ml-4 list-decimal">
                      {item.assessment.gates.map((g) => (
                        <li key={g.gate}>
                          {g.pass ? 'PASS' : 'BLOCKED'} · {g.gate} {g.blocker && ' — ' + g.blocker}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            ))}
          </div>
          {selected && (
            <div className="pb-subtile p-3 rounded-lg space-y-2">
              <h3 className="font-bold text-slate-100">{selected.input.title} · review</h3>
              {['queued', 'screened', 'ready'].includes(selected.stage) && (
                <>
                  <p className="text-xs text-slate-400">
                    Set each gate status to pass, fail, or unknown (NA only for marketplace RFP gate) with
                    actual evidence reference and checked timestamp. Revise only from verified sources.
                  </p>
                  <textarea
                    aria-label="Opportunity evidence JSON"
                    className={inputCls + ' w-full min-h-52 font-mono text-xs'}
                    value={edit}
                    onChange={(e) => setEdit(e.target.value)}
                  />
                  <button
                    type="button"
                    className={btnCls}
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await post(
                          '/' + selected.id + '/evidence',
                          { version: selected.version, item: JSON.parse(edit) },
                          'PATCH',
                        );
                        setSelected(null);
                        return 'Evidence saved. Recheck all gates before human approval.';
                      })
                    }
                  >
                    Save evidence
                  </button>
                </>
              )}
              {canRecord && nextStage && (
                <div className="space-y-2">
                  <h4 className="text-xs text-amber-200">
                    Owner-only record: {label[nextStage]} (does not perform external action)
                  </h4>
                  <textarea
                    aria-label="Owner evidence"
                    placeholder="Evidence reference of human action or approval"
                    className={inputCls + ' w-full'}
                    value={evidence}
                    onChange={(e) => setEvidence(e.target.value)}
                  />
                  {nextStage === 'sent' && (
                    <input
                      aria-label="Actual submitted proposal ID"
                      placeholder="Actual submitted proposal ID"
                      className={inputCls}
                      value={proposal}
                      onChange={(e) => setProposal(e.target.value)}
                    />
                  )}
                  {nextStage === 'won' && (
                    <>
                      <p className="text-xs text-amber-200">
                        Link an existing genuine CRM deal. Its lead notes must include separate exact lines
                        opportunity:{selected.input.url} and award:&lt;accepted award reference&gt;.
                      </p>
                      <input
                        aria-label="Existing genuine CRM deal ID"
                        placeholder="Matching CRM deal ID"
                        type="number"
                        className={inputCls}
                        value={dealId}
                        onChange={(e) => setDealId(e.target.value)}
                      />
                      <input
                        aria-label="Award reference"
                        placeholder="Actual buyer award / accepted contract"
                        className={inputCls}
                        value={award}
                        onChange={(e) => setAward(e.target.value)}
                      />
                    </>
                  )}
                  {nextStage === 'settled' && (
                    <>
                      <input
                        aria-label="Existing confirmed payment ID"
                        placeholder="Existing confirmed payment ID"
                        type="number"
                        className={inputCls}
                        value={payment}
                        onChange={(e) => setPayment(e.target.value)}
                      />
                      <input
                        aria-label="Matching CRM deal ID"
                        placeholder="Matching CRM deal ID"
                        type="number"
                        className={inputCls}
                        value={dealId}
                        onChange={(e) => setDealId(e.target.value)}
                      />
                      <input
                        aria-label="Receipt evidence reference"
                        placeholder="Receipt reference already recorded in ledger note"
                        className={inputCls}
                        value={receipt}
                        onChange={(e) => setReceipt(e.target.value)}
                      />
                      <input
                        aria-label="Exact ledger payment external/reference ID"
                        placeholder="Exact ledger payment reference"
                        className={inputCls}
                        value={ledgerRef}
                        onChange={(e) => setLedgerRef(e.target.value)}
                      />
                    </>
                  )}
                  <label className="flex gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />{' '}
                    I personally verified this evidence/action. For Ready or Sent I rechecked all nine gates
                    now; no automatic submission or money movement.
                  </label>
                  <button
                    type="button"
                    className={btnCls}
                    disabled={busy || !confirm || !evidence}
                    onClick={() =>
                      void act(async () => {
                        await post('/' + selected.id + '/owner-record', {
                          version: selected.version,
                          stage: nextStage,
                          confirmation: 'OWNER_RECORDED_EVIDENCE',
                          gateAttestation: 'ALL_NINE_GATES_RECHECKED_NOW',
                          evidence,
                          proposalId: proposal,
                          wonRef: award,
                          paymentId: Number(payment),
                          dealId: Number(dealId),
                          receipt,
                          ledgerReference: ledgerRef,
                        });
                        setSelected(null);
                        return 'Human evidence recorded.';
                      })
                    }
                  >
                    Record {label[nextStage]}
                  </button>
                </div>
              )}
              <button type="button" className={btnCls} onClick={() => setSelected(null)}>
                Close review
              </button>
            </div>
          )}
        </>
      ) : (
        !error && <p className="text-xs text-slate-400">Loading qualification queue…</p>
      )}
    </section>
  );
};
