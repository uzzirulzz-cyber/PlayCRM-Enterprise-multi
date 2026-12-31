import {
  OPPORTUNITY_GATES,
  OPPORTUNITY_LANES,
  type OpportunityInput,
  type OpportunityAssessment,
  type SourceObservation,
} from '../../src/types/opportunities.ts';

const clean = (v: unknown, max = 500): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export function normalizeListingUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('A public HTTPS buyer listing URL is required.');
  url.hash = '';
  for (const key of [...url.searchParams.keys()])
    if (/^utm_/i.test(key) || ['fbclid', 'gclid', 'ref', 'source'].includes(key.toLowerCase()))
      url.searchParams.delete(key);
  url.searchParams.sort();
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.toString();
}
export function laneFor(key: string): number {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % OPPORTUNITY_LANES.length;
}
export function parseOpportunity(raw: unknown): OpportunityInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error('A single actual buyer opportunity is required.');
  const v = raw as Record<string, unknown>;
  const platform = clean(v.platform, 80).toLowerCase(),
    listingId = clean(v.listingId, 180).toLowerCase();
  const url = normalizeListingUrl(clean(v.url, 2000)),
    title = clean(v.title, 180);
  if (!platform || !listingId || !title)
    throw new Error('Platform, original listing ID, source URL and title are required.');
  if (v.kind !== 'marketplace' && v.kind !== 'rfp' && v.kind !== 'invitation')
    throw new Error('Choose marketplace, RFP or explicit invitation.');
  const fee = typeof v.fee === 'number' && Number.isFinite(v.fee) && v.fee >= 0 ? v.fee : null;
  const date = (x: unknown) => {
    const s = clean(x, 32);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) &&
      !Number.isNaN(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s
      ? s
      : '';
  };
  const gates = Array.from({ length: 9 }, (_, i) => {
    const g = Array.isArray(v.gates) ? v.gates[i] : undefined;
    const status =
      g?.status === 'pass' || g?.status === 'fail'
        ? g.status
        : g?.status === 'na' && i === 8 && v.kind === 'marketplace'
          ? 'na'
          : 'unknown';
    return {
      status,
      pass: status === 'pass' || status === 'na',
      evidence: clean(g?.evidence, 1000),
      checkedAt: clean(g?.checkedAt, 40),
    };
  });
  const channel = v.channel === 'platform' || v.channel === 'official-rfp' ? v.channel : 'none';
  let sourceObservation: SourceObservation | undefined;
  if (v.sourceObservation !== undefined) {
    if (!v.sourceObservation || typeof v.sourceObservation !== 'object' || Array.isArray(v.sourceObservation))
      throw new Error('Source observation must be an object.');
    const o = v.sourceObservation as Record<string, unknown>;
    const sourceKind = o.sourceKind;
    if (
      (sourceKind !== 'official-rfp' || v.kind !== 'rfp' || channel !== 'official-rfp') &&
      (sourceKind !== 'authorized-platform-feed' || v.kind !== 'marketplace' || channel !== 'platform') &&
      (sourceKind !== 'buyer-invitation' || v.kind !== 'invitation' || channel === 'none')
    )
      throw new Error('Source type must match the permitted buyer channel.');
    const authorizationRef = clean(o.authorizationRef, 300),
      evidenceRef = clean(o.evidenceRef, 500),
      observedAt = clean(o.observedAt, 40),
      expiresAt = clean(o.expiresAt, 40);
    if (
      !authorizationRef ||
      !evidenceRef ||
      !Number.isFinite(Date.parse(observedAt)) ||
      !Number.isFinite(Date.parse(expiresAt)) ||
      Date.parse(expiresAt) <= Date.parse(observedAt) ||
      Date.parse(expiresAt) - Date.parse(observedAt) > 7 * 86400000
    )
      throw new Error('Source authorization, evidence and a bounded observation expiry are required.');
    sourceObservation = {
      sourceKind: sourceKind as SourceObservation['sourceKind'],
      authorizationRef,
      evidenceRef,
      observedAt: new Date(observedAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }
  return {
    ...(sourceObservation ? { sourceObservation } : {}),
    platform,
    listingId,
    url,
    title,
    kind: v.kind,
    account: clean(v.account, 180),
    listingOpen: typeof v.listingOpen === 'boolean' ? v.listingOpen : null,
    fee,
    feeUnit: clean(v.feeUnit, 40),
    personnel: clean(v.personnel, 180),
    channel,
    deadline: date(v.deadline),
    deadlineDetail: clean(v.deadlineDetail, 500),
    owner: clean(v.owner, 180),
    gates,
    scope: clean(v.scope, 2000),
    milestones: clean(v.milestones, 2000),
    proposedPrice: clean(v.proposedPrice, 180),
    nextAction: clean(v.nextAction, 500),
    nextActionDate: date(v.nextActionDate),
  };
}
export function validateFreshSource(v: OpportunityInput, now = new Date(), allowClosed = false) {
  const o = v.sourceObservation;
  if (
    !o ||
    (v.listingOpen !== true && !(allowClosed && v.listingOpen === false)) ||
    Date.parse(o.observedAt) > +now ||
    +now - Date.parse(o.observedAt) > 86400000 ||
    Date.parse(o.expiresAt) <= +now ||
    (v.listingOpen === true && v.deadline && v.deadline < now.toISOString().slice(0, 10))
  )
    throw new Error('A recent, open, authorized listing observation with unexpired evidence is required.');
}
export function sameOpportunityEvidence(a: OpportunityInput, b: OpportunityInput) {
  const semantic = (v: OpportunityInput) =>
    JSON.stringify({ ...v, gates: v.gates.map((g) => ({ ...g, checkedAt: g.pass ? g.checkedAt : '' })) });
  return semantic(a) === semantic(b);
}
export function assessOpportunity(v: OpportunityInput, now = new Date()): OpportunityAssessment {
  const today = now.toISOString().slice(0, 10),
    horizon = new Date(+now + 7 * 86400000).toISOString().slice(0, 10);
  const gates = OPPORTUNITY_GATES.map((gate, i) => {
    const g = v.gates[i],
      checked = Date.parse(g?.checkedAt || '');
    const continuousRule = i === 5 || i === 6 || (i === 8 && g?.status === 'na' && v.kind === 'marketplace');
    let blocker = !g?.pass
      ? g?.status === 'fail'
        ? 'Evidence fails this gate'
        : 'Not confirmed (unknown)'
      : !g.evidence
        ? 'Evidence reference missing'
        : !continuousRule &&
            (!Number.isFinite(checked) ||
              checked > +now ||
              new Date(checked).toISOString().slice(0, 13) !== now.toISOString().slice(0, 13))
          ? 'Recheck evidence in this UTC hourly cycle'
          : '';
    if (!blocker && i === 0 && !v.account) blocker = 'Name the authorized account';
    if (!blocker && i === 1 && (v.fee === null || !v.feeUnit))
      blocker = 'Enter exact fee or Connects (0 if free), with unit';
    if (!blocker && i === 2 && v.listingOpen !== true)
      blocker = 'Confirm buyer listing is still open and eligible';
    if (!blocker && i === 3 && !v.personnel) blocker = 'Name personnel matched to the requested proof';
    if (
      !blocker &&
      i === 4 &&
      (v.channel === 'none' ||
        (v.kind === 'marketplace' && v.channel !== 'platform') ||
        (v.kind === 'rfp' && v.channel !== 'official-rfp'))
    )
      blocker = 'Only platform or official RFP submission channel allowed';
    if (!blocker && i === 7 && !v.personnel) blocker = 'Named personnel must answer personally';
    if (blocker && !g?.pass && g?.evidence) blocker += ': ' + g.evidence;
    return { gate, pass: !blocker, blocker };
  });
  const first = gates.find((g) => !g.pass);
  const observationBlocker =
    v.sourceObservation && v.listingOpen !== true
      ? 'Authorized source confirms buyer listing closed or unavailable'
      : v.sourceObservation &&
          (Date.parse(v.sourceObservation.expiresAt) <= +now ||
            Date.parse(v.sourceObservation.observedAt) > +now)
        ? 'Authorized source observation expired — capture fresh source evidence'
        : '';
  const blocker =
    observationBlocker ||
    (first
      ? first.gate + ': ' + first.blocker
      : !v.owner
        ? 'Named human owner missing'
        : !v.scope || !v.milestones || !v.proposedPrice || !v.nextAction || !v.nextActionDate
          ? 'Prepare scope, milestones, price and dated next action'
          : v.nextActionDate < today
            ? 'Next action date expired'
            : v.deadline && v.deadline < today
              ? 'Buyer deadline expired'
              : '');
  return {
    gates,
    ready: !blocker,
    blocker,
    owner: v.owner || v.personnel || 'Workspace owner (assign a named person)',
    nextAction: v.nextAction,
    nextActionDate: v.nextActionDate,
    dueSoon: Boolean(v.deadline && v.deadline >= today && v.deadline <= horizon),
  };
}
