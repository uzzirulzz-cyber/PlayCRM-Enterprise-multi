// Scheduled only. Each of ten CRM lanes has ten independent review jobs.
// No external requests, dispatch rights, financial updates or automatic releases.
export const schema = `CREATE TABLE IF NOT EXISTS pb_enterprise_review_v1 (
 org_id TEXT NOT NULL, worker TEXT NOT NULL, tick INTEGER NOT NULL,
 checked INTEGER NOT NULL, flagged INTEGER NOT NULL, findings TEXT NOT NULL,
 completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(org_id,worker))`;
export const source = `SELECT c.lane,c.id,c.stage,c.stalled_cycles,c.platform,c.listing_id,
 c.proposal_id,c.won_ref,c.payment_id,c.settlement_json IS NOT NULL AS settlement,
 json_extract(c.payload_json,'$.title') title,json_extract(c.payload_json,'$.sku') sku,
 json_extract(c.payload_json,'$.fee') fee,json_extract(c.payload_json,'$.listingOpen') opened,
 json_extract(c.payload_json,'$.deadline') deadline,json_extract(c.payload_json,'$.channel') channel,
 json_extract(c.assessment_json,'$.ready') ready,
 json_extract(c.assessment_json,'$.blocker') blocker,
 json_extract(p.payload,'$.release') release
 FROM crm_opportunities c LEFT JOIN pb_s3_records p ON p.org_id=c.org_id
 AND p.kind='product' AND p.ref=json_extract(c.payload_json,'$.sku')
 WHERE c.org_id=? AND lower(c.payload_json) NOT LIKE '%shopify%'
 ORDER BY c.lane,c.id LIMIT 501`;
const key = (r) => [r.platform, r.listing_id].map((x) => String(x).trim().toLowerCase()).join('|');
const assigned = (r) => r.proposal_id || ['sent', 'won', 'settled'].includes(r.stage);
const enterprise = (r) =>
  /^PB0[1-7]$/.test(r.sku) || /\b(crm|inventory|saas|white.label|enterprise)\b/i.test(r.title);
const checks = {
  fit: (r) => enterprise(r) && (r.sku || 'validate enterprise requirements'),
  release: (r) => enterprise(r) && r.release !== 'approved' && 'hold for rights, demo and approval',
  duplicate: (r, ctx) =>
    (assigned(r) || ctx.counts.get(key(r)) > 1 || /\b(finsoul|upstreet|r50)\b/i.test(r.title)) &&
    'suppress new proposal',
  channel: (r) =>
    !assigned(r) && (!r.channel || !r.ready || r.blocker) && 'verify invitation and authorized channel',
  cost: (r) => !assigned(r) && r.fee !== 0 && 'confirm free submission',
  deadline: (r, ctx) =>
    !assigned(r) && (r.opened !== 1 || !(Date.parse(r.deadline) > ctx.tick)) && 'verify live deadline',
  stalled: (r) => !assigned(r) && r.stalled_cycles >= 3 && 'hold until evidence changes',
  replies: (r) => assigned(r) && !r.won_ref && 'check original inbox only',
  award: (r) => r.won_ref && !r.payment_id && 'check funding before work',
  receipt: (r) => (r.payment_id || r.settlement) && 'match sale, cleared net, fees and unique reference',
};
export function review(rows, tick) {
  if (rows.length > 500 || rows.some((r) => !Number.isInteger(r.lane) || r.lane < 0 || r.lane > 9))
    throw Error('invalid review partition');
  const counts = new Map();
  for (const r of rows) counts.set(key(r), (counts.get(key(r)) || 0) + 1);
  return Array.from({ length: 10 }, (_, lane) => {
    const batch = rows
      .filter((r) => r.lane === lane)
      .sort((a, b) => Number(enterprise(b)) - Number(enterprise(a)));
    return Object.entries(checks).map(([name, check]) => {
      const findings = [];
      for (const r of batch) {
        const action = check(r, { counts, tick });
        if (action) findings.push([r.id, action]);
      }
      return {
        worker: lane + '-' + name,
        checked: batch.length,
        flagged: findings.length,
        findings: findings.slice(0, 20),
      };
    });
  }).flat();
}
export const save = `INSERT INTO pb_enterprise_review_v1(org_id,worker,tick,checked,flagged,findings)
 SELECT ?1,json_extract(value,'$.worker'),?2,json_extract(value,'$.checked'),
 json_extract(value,'$.flagged'),json_extract(value,'$.findings') FROM json_each(?3)
 WHERE EXISTS(SELECT 1 FROM orgs WHERE id=?1 AND slug='default' AND status='active')
 ON CONFLICT(org_id,worker) DO UPDATE SET tick=excluded.tick,checked=excluded.checked,
 flagged=excluded.flagged,findings=excluded.findings,completed_at=CURRENT_TIMESTAMP
 WHERE excluded.tick>pb_enterprise_review_v1.tick`;
export default {
  async scheduled(event, { DB }) {
    const org = await DB.prepare("SELECT id FROM orgs WHERE slug='default' AND status='active'").first();
    if (!org) throw Error('inactive tenant');
    const { results } = await DB.prepare(source).bind(org.id).all();
    const jobs = review(results, event.scheduledTime);
    await DB.prepare(save).bind(org.id, event.scheduledTime, JSON.stringify(jobs)).run();
  },
};
