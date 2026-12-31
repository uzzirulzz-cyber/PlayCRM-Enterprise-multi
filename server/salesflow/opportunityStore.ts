import type { RelationalDb } from '../db/relational.ts';
import type { EcosystemState } from '../../src/types.ts';
import {
  OPPORTUNITY_LANES,
  type OpportunityInput,
  type OpportunityRow,
  type OwnerEvent,
  type OpportunityBoard,
} from '../../src/types/opportunities.ts';
import { assessOpportunity, laneFor, sameOpportunityEvidence } from './opportunityRules.ts';
import type { RequestPrincipal } from '../tenant/context.ts';

type DbRow = {
  id: string;
  lane: number;
  payload_json: string;
  stage: OpportunityRow['stage'];
  assessment_json: string | null;
  last_cycle_slot: string | null;
  stalled_cycles: number;
  proposal_id: string | null;
  won_ref: string | null;
  linked_deal_id: number | null;
  settlement_json: string | null;
  owner_events_json: string;
  version: number;
};
const parse = (r: DbRow): OpportunityRow => ({
  id: r.id,
  lane: r.lane,
  input: JSON.parse(r.payload_json),
  stage: r.stage,
  assessment: r.assessment_json ? JSON.parse(r.assessment_json) : null,
  lastCycleSlot: r.last_cycle_slot,
  stalledCycles: r.stalled_cycles,
  proposalId: r.proposal_id,
  wonRef: r.won_ref,
  linkedDealId: r.linked_deal_id,
  settlement: r.settlement_json ? JSON.parse(r.settlement_json) : null,
  ownerEvents: JSON.parse(r.owner_events_json),
  version: r.version,
});
const find = async (db: RelationalDb, org: string, id: string) => {
  const row = await db
    .prepare('SELECT * FROM crm_opportunities WHERE org_id=? AND id=?')
    .bind(org, id)
    .first<DbRow>();
  return row ? parse(row) : null;
};
export async function intakeOpportunity(
  db: RelationalDb,
  org: string,
  input: OpportunityInput,
): Promise<{ item: OpportunityRow; duplicate: boolean }> {
  const id = crypto.randomUUID(),
    now = new Date().toISOString();
  const result = await db
    .prepare(
      `WITH lanes(lane) AS (VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9)), choice AS (
        SELECT l.lane FROM lanes l LEFT JOIN crm_opportunities o ON o.org_id=? AND o.lane=l.lane AND o.stage IN ('queued','screened','ready')
        GROUP BY l.lane ORDER BY count(o.id), ((l.lane-?+10)%10) LIMIT 1
      ) INSERT INTO crm_opportunities(org_id,id,platform,listing_id,canonical_url,lane,payload_json,created_at,updated_at)
      SELECT ?,?,?,?,?,lane,?,?,? FROM choice WHERE true ON CONFLICT DO NOTHING`,
    )
    .bind(
      org,
      laneFor(input.platform + ':' + input.listingId),
      org,
      id,
      input.platform,
      input.listingId,
      input.url,
      JSON.stringify(input),
      now,
      now,
    )
    .run();
  if (!result.success) throw new Error('Opportunity intake failed.');
  const row = await db
    .prepare(
      'SELECT * FROM crm_opportunities WHERE org_id=? AND ((platform=? AND listing_id=?) OR canonical_url=?) ORDER BY id LIMIT 1',
    )
    .bind(org, input.platform, input.listingId, input.url)
    .first<DbRow>();
  if (!row) throw new Error('Opportunity intake could not be read back.');
  return { item: parse(row), duplicate: result.meta.changes === 0 };
}
/** Refresh only observed listing facts; never overwrite the human gate evidence/draft. */
export async function refreshSourceObservation(
  db: RelationalDb,
  org: string,
  current: OpportunityRow,
  incoming: OpportunityInput,
  now = new Date(),
) {
  const before = current.input.sourceObservation,
    after = incoming.sourceObservation;
  if (
    !after ||
    !['queued', 'screened', 'ready'].includes(current.stage) ||
    current.input.platform !== incoming.platform ||
    current.input.listingId !== incoming.listingId ||
    current.input.url !== incoming.url ||
    current.input.kind !== incoming.kind ||
    current.input.channel !== incoming.channel
  )
    return false;
  if (before && Date.parse(after.observedAt) <= Date.parse(before.observedAt)) return false;
  const changed =
    !before ||
    before.evidenceRef !== after.evidenceRef ||
    before.authorizationRef !== after.authorizationRef ||
    before.sourceKind !== after.sourceKind ||
    Date.parse(before.expiresAt) <= +now ||
    current.input.listingOpen !== incoming.listingOpen ||
    current.input.deadline !== incoming.deadline ||
    current.input.deadlineDetail !== incoming.deadlineDetail ||
    current.input.title !== incoming.title;
  const merged = {
    ...current.input,
    title: incoming.title,
    listingOpen: incoming.listingOpen,
    deadline: incoming.deadline,
    deadlineDetail: incoming.deadlineDetail,
    sourceObservation: after,
  };
  const result = await db
    .prepare(
      "UPDATE crm_opportunities SET payload_json=?, stage=CASE WHEN stage='ready' AND ?=1 THEN 'screened' ELSE stage END, assessment_json=CASE WHEN ?=1 THEN NULL ELSE assessment_json END, updated_at=?,version=version+1 WHERE org_id=? AND id=? AND version=? AND stage IN ('queued','screened','ready')",
    )
    .bind(
      JSON.stringify(merged),
      changed ? 1 : 0,
      changed ? 1 : 0,
      now.toISOString(),
      org,
      current.id,
      current.version,
    )
    .run();
  return result.success && result.meta.changes === 1;
}
export async function reviseOpportunity(
  db: RelationalDb,
  org: string,
  id: string,
  version: number,
  input: OpportunityInput,
) {
  const current = await find(db, org, id);
  if (!current) return false;
  if (current.stage !== 'queued' && current.stage !== 'screened' && current.stage !== 'ready') return false;
  if (
    current.input.platform !== input.platform ||
    current.input.listingId !== input.listingId ||
    current.input.url !== input.url
  )
    return false;
  if (version !== current.version) return false;
  // Only the authorized source-intake route may change observation provenance.
  if (JSON.stringify(current.input.sourceObservation) !== JSON.stringify(input.sourceObservation))
    return false;
  if (sameOpportunityEvidence(current.input, input)) return true;
  const result = await db
    .prepare(
      "UPDATE crm_opportunities SET payload_json=?, stage=CASE WHEN stage='ready' THEN 'screened' ELSE stage END, assessment_json=NULL, updated_at=?, version=version+1 WHERE org_id=? AND id=? AND version=? AND stage IN ('queued','screened','ready')",
    )
    .bind(JSON.stringify(input), new Date().toISOString(), org, id, version)
    .run();
  return result.success && result.meta.changes === 1;
}
export async function runOpportunityCycle(
  db: RelationalDb,
  org: string,
  concurrency: number,
  perLane: number,
  now = new Date(),
) {
  const slot = now.toISOString().slice(0, 13);
  const laneResults = Array.from({ length: 10 }, (_, lane) => ({ lane, screened: 0 }));
  const screenLane = async (lane: number) => {
    const rows = (
      await db
        .prepare(
          "SELECT * FROM crm_opportunities WHERE org_id=? AND lane=? AND stage IN ('queued','screened','ready') AND (assessment_json IS NULL OR (json_extract(assessment_json,'$.ready')=1 AND last_cycle_slot<?)) ORDER BY COALESCE(last_cycle_slot,''),created_at,id LIMIT ?",
        )
        .bind(org, lane, slot, perLane)
        .all<DbRow>()
    ).results;
    for (const raw of rows) {
      const item = parse(raw),
        assessment = assessOpportunity(item.input, now);
      const stalls = assessment.ready ? 0 : item.stalledCycles + 1;
      const result = await db
        .prepare(
          "UPDATE crm_opportunities SET stage=CASE WHEN stage='queued' OR (stage='ready' AND ?=0) THEN 'screened' ELSE stage END,assessment_json=?,last_cycle_slot=?,stalled_cycles=?,updated_at=?,version=version+1 WHERE org_id=? AND id=? AND version=?",
        )
        .bind(
          assessment.ready ? 1 : 0,
          JSON.stringify(assessment),
          slot,
          stalls,
          now.toISOString(),
          org,
          item.id,
          item.version,
        )
        .run();
      if (result.success && result.meta.changes === 1) laneResults[lane].screened++;
    }
  };
  const bounded = Math.max(1, Math.min(10, Math.floor(concurrency) || 1)),
    batch = Math.max(1, Math.min(10, Math.floor(perLane) || 1));
  // At most ten shards and ten records per shard; each wave completes before scheduling another.
  perLane = batch;
  for (let start = 0; start < 10; start += bounded)
    await Promise.all(Array.from({ length: Math.min(bounded, 10 - start) }, (_, i) => screenLane(start + i)));
  return laneResults;
}
export function interactiveOwner(p: Pick<RequestPrincipal, 'role' | 'via'>) {
  return p.role === 'owner' && (p.via === 'workspace-session' || p.via === 'oauth-session');
}
function linkedDealMatches(
  state: EcosystemState,
  dealId: number | null,
  url: string,
  award: string | null,
): boolean {
  if (!dealId || !award) return false;
  const deal = state.flowDeals?.find((d) => d.id === dealId && !d.demo);
  const lead = deal && state.leads.find((l) => l.id === deal.leadId && !l.demo);
  if (!lead) return false;
  const lines = (lead.notes || '').split(/\r?\n/).map((l) => l.trim());
  return lines.includes('opportunity:' + url) && lines.includes('award:' + award);
}
const freshHumanGates = (input: OpportunityInput, now: Date) =>
  input.gates.every((g, i) => {
    const checked = Date.parse(g.checkedAt);
    const continuousRule =
      i === 5 || i === 6 || (i === 8 && g.status === 'na' && input.kind === 'marketplace');
    return (
      g.pass &&
      Boolean(g.evidence) &&
      (continuousRule || (Number.isFinite(checked) && checked <= +now && +now - checked <= 15 * 60000))
    );
  });
function applicablePayment(state: EcosystemState, id: number) {
  const payment = state.flowPayments?.find(
    (p) => p.id === id && !p.demo && p.provider !== 'demo' && p.status === 'confirmed' && p.amount > 0,
  );
  if (!payment || state.flowRefunds?.some((r) => r.paymentId === payment.id)) return undefined;
  const deal = state.flowDeals?.find((d) => d.id === payment.dealId && !d.demo);
  return deal ? payment : undefined;
}
export async function ownerTransition(
  db: RelationalDb,
  org: string,
  principal: RequestPrincipal,
  state: EcosystemState,
  id: string,
  raw: Record<string, unknown>,
  now = new Date(),
) {
  if (!interactiveOwner(principal))
    return {
      status: 403,
      error: 'Authenticated interactive owner required; no machine or delegated submission.',
    };
  const current = await find(db, org, id);
  const stage = raw.stage,
    evidence = typeof raw.evidence === 'string' ? raw.evidence.trim().slice(0, 1000) : '';
  if (!current) return { status: 404, error: 'Opportunity not found.' };
  if (raw.version !== current.version)
    return { status: 409, error: 'Opportunity changed; refresh and review again.' };
  if (!evidence || raw.confirmation !== 'OWNER_RECORDED_EVIDENCE')
    return { status: 400, error: 'Human owner must attest to evidence already obtained.' };
  let proposalId = current.proposalId,
    wonRef = current.wonRef,
    linkedDealId = current.linkedDealId,
    settlement = current.settlement;
  if (stage === 'ready' || stage === 'sent') {
    const predecessor = stage === 'ready' ? 'screened' : 'ready';
    const assessment = assessOpportunity(current.input, now);
    if (
      current.stage !== predecessor ||
      current.lastCycleSlot !== now.toISOString().slice(0, 13) ||
      !current.assessment?.ready ||
      !assessment.ready ||
      !freshHumanGates(current.input, now) ||
      raw.gateAttestation !== 'ALL_NINE_GATES_RECHECKED_NOW'
    )
      return {
        status: 400,
        error:
          'Prior stage, same-hour completed screen, evidence checked within 15 minutes and fresh owner nine-gate attestation required.',
      };
    if (stage === 'sent') {
      if (
        !current.ownerEvents.some(
          (e) => e.stage === 'ready' && e.at.slice(0, 13) === now.toISOString().slice(0, 13),
        )
      )
        return {
          status: 400,
          error: 'Current-hour human Ready approval required before recording submission.',
        };
      proposalId = typeof raw.proposalId === 'string' ? raw.proposalId.trim().slice(0, 180) : '';
      if (!proposalId) return { status: 400, error: 'Actual owner-submitted platform proposal ID required.' };
    }
  } else if (stage === 'won') {
    if (current.stage !== 'sent' || !current.proposalId)
      return {
        status: 400,
        error: 'Only an owner-submitted proposal with buyer award evidence can be recorded Won.',
      };
    wonRef = typeof raw.wonRef === 'string' ? raw.wonRef.trim().slice(0, 180) : '';
    if (!wonRef) return { status: 400, error: 'Actual buyer award or accepted contract reference required.' };
    linkedDealId = Number(raw.dealId);
    if (
      !Number.isSafeInteger(linkedDealId) ||
      !linkedDealMatches(state, linkedDealId, current.input.url, wonRef)
    )
      return {
        status: 400,
        error:
          'Matching genuine CRM deal required; its lead notes must contain exact separate opportunity:<canonical URL> and award:<accepted award reference> lines.',
      };
  } else if (stage === 'settled') {
    if (current.stage !== 'won' || !current.wonRef)
      return { status: 400, error: 'Owner-recorded Won must precede settlement.' };
    const payment = applicablePayment(state, Number(raw.paymentId));
    const receipt = typeof raw.receipt === 'string' ? raw.receipt.trim().slice(0, 180) : '';
    const ledgerReference =
      typeof raw.ledgerReference === 'string' ? raw.ledgerReference.trim().slice(0, 180) : '';
    if (
      !payment ||
      !receipt ||
      !ledgerReference ||
      Number(raw.dealId) !== payment.dealId ||
      payment.dealId !== linkedDealId ||
      !linkedDealMatches(state, linkedDealId, current.input.url, wonRef) ||
      !payment.note?.includes('receipt:' + receipt) ||
      ![payment.externalId, payment.reference, payment.idempotencyKey].includes(ledgerReference)
    )
      return {
        status: 400,
        error:
          'Existing non-demo confirmed payment and attached receipt reference required. Escrow is not cash.',
      };
    // The owner must explicitly associate a real ledger payment with this exact opportunity.
    settlement = {
      paymentId: payment.id,
      dealId: payment.dealId,
      receipt,
      ledgerReference,
      amount: payment.amount,
      currency: payment.currency,
      confirmedBy: principal.userId,
    };
  } else return { status: 400, error: 'Invalid owner stage.' };
  const event: OwnerEvent = { stage, actor: principal.userId, at: now.toISOString(), evidence };
  // Unique proposal/payment keys prevent double reporting; conflicts leave existing records untouched.
  const duplicate = await db
    .prepare(
      'SELECT id FROM crm_opportunities WHERE org_id=? AND id<>? AND ((platform=? AND proposal_id=?) OR payment_id=? OR linked_deal_id=?)',
    )
    .bind(org, id, current.input.platform, proposalId, settlement?.paymentId ?? null, linkedDealId)
    .first();
  if (duplicate)
    return { status: 409, error: 'Proposal, deal or payment already recorded against another opportunity.' };
  try {
    const result = await db
      .prepare(
        'UPDATE crm_opportunities SET stage=?,proposal_id=?,won_ref=?,linked_deal_id=?,payment_id=?,settlement_json=?,owner_events_json=?,updated_at=?,version=version+1 WHERE org_id=? AND id=? AND version=?',
      )
      .bind(
        stage,
        proposalId,
        wonRef,
        linkedDealId,
        settlement?.paymentId ?? null,
        settlement ? JSON.stringify(settlement) : null,
        JSON.stringify([...current.ownerEvents, event]),
        now.toISOString(),
        org,
        id,
        current.version,
      )
      .run();
    if (!result.success || result.meta.changes !== 1)
      return { status: 409, error: 'Opportunity changed; refresh and recheck evidence.' };
  } catch {
    return { status: 409, error: 'Owner event conflicted with existing evidence; no change recorded.' };
  }
  return { status: 200, item: await find(db, org, id) };
}
export async function opportunityBoard(
  db: RelationalDb,
  org: string,
  state: EcosystemState,
  now = new Date(),
): Promise<OpportunityBoard> {
  const items = (
    await db
      .prepare('SELECT * FROM crm_opportunities WHERE org_id=? ORDER BY created_at,id')
      .bind(org)
      .all<DbRow>()
  ).results
    .map(parse)
    .map((item) =>
      item.assessment?.ready && item.lastCycleSlot !== now.toISOString().slice(0, 13)
        ? { ...item, assessment: assessOpportunity(item.input, now) }
        : item,
    );
  const today = now.toISOString().slice(0, 10),
    horizon = new Date(+now + 7 * 86400000).toISOString().slice(0, 10);
  const open = items.filter((i) => ['queued', 'screened', 'ready'].includes(i.stage));
  return {
    items,
    lanes: OPPORTUNITY_LANES.map((name, index) => ({
      name,
      index,
      screened: items.filter((i) => i.lane === index && i.lastCycleSlot).length,
      screenedThisCycle: items.filter(
        (i) => i.lane === index && i.lastCycleSlot === now.toISOString().slice(0, 13),
      ).length,
      pending: open.filter(
        (i) =>
          i.lane === index &&
          (!i.assessment || (i.assessment.ready && i.lastCycleSlot !== now.toISOString().slice(0, 13))),
      ).length,
    })),
    report: {
      screened: items.filter((i) => i.lastCycleSlot).length,
      screenedThisCycle: items.filter((i) => i.lastCycleSlot === now.toISOString().slice(0, 13)).length,
      draftQueue: open.flatMap((i) => {
        if (
          !i.assessment ||
          !i.input.sourceObservation ||
          Date.parse(i.input.sourceObservation.expiresAt) <= +now ||
          i.input.listingOpen !== true ||
          !i.input.owner
        )
          return [];
        const assessment = assessOpportunity(i.input, now);
        if (!assessment.gates.every((g) => g.pass) || (i.input.deadline && i.input.deadline < today))
          return [];
        if (
          assessment.ready ||
          assessment.blocker === 'Prepare scope, milestones, price and dated next action'
        )
          return [
            {
              id: i.id,
              title: i.input.title,
              url: i.input.url,
              owner: i.input.owner,
              action: assessment.ready ? ('owner_review' as const) : ('prepare_draft' as const),
              deadline: i.input.deadline,
            },
          ];
        return [];
      }),
      submitted: items.flatMap((i) => (i.proposalId ? [{ id: i.id, proposalId: i.proposalId }] : [])),
      won: items.flatMap((i) => (i.wonRef ? [{ id: i.id, wonRef: i.wonRef }] : [])),
      settled: items.flatMap((i) => {
        const payment = i.settlement && applicablePayment(state, i.settlement.paymentId);
        return i.stage === 'settled' &&
          i.settlement &&
          payment &&
          payment.dealId === i.settlement.dealId &&
          i.linkedDealId === payment.dealId &&
          linkedDealMatches(state, i.linkedDealId, i.input.url, i.wonRef) &&
          payment.note?.includes('receipt:' + i.settlement.receipt) &&
          payment.amount === i.settlement.amount &&
          payment.currency === i.settlement.currency &&
          [payment.externalId, payment.reference, payment.idempotencyKey].includes(
            i.settlement.ledgerReference,
          )
          ? [{ id: i.id, settlement: i.settlement }]
          : [];
      }),
      stalled: open
        .filter((i) => Boolean(i.assessment && !i.assessment.ready))
        .map((i) => ({
          id: i.id,
          cycles: i.stalledCycles,
          blocker: i.assessment?.blocker || 'Evidence recheck overdue — escalate',
          owner: i.assessment?.owner || i.input.owner || 'Workspace owner (assign a named person)',
        })),
      deadlines: open
        .filter((i) => i.input.deadline >= today && i.input.deadline <= horizon)
        .map((i) => ({
          id: i.id,
          deadline: i.input.deadline,
          title: i.input.title,
          detail: i.input.deadlineDetail,
        })),
    },
  };
}
