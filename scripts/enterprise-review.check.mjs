import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import runner, { schema, review } from './enterprise-review.mjs';
const db = new DatabaseSync(':memory:');
db.exec(schema);
db.exec(`CREATE TABLE orgs(id,slug,status);
INSERT INTO orgs VALUES('x','default','active');
CREATE TABLE pb_s3_records(org_id,kind,ref,payload);
CREATE TABLE crm_opportunities(org_id,lane,id,stage,stalled_cycles,platform,listing_id,proposal_id,won_ref,payment_id,settlement_json,payload_json,assessment_json);
INSERT INTO crm_opportunities VALUES
 ('x',1,'a','sent',0,'market','1','p',null,null,null,'{"title":"CRM"}','{}'),
 ('x',2,'b','screened',7,'market','1',null,null,null,null,'{"title":"CRM"}','{}'),
 ('x',3,'c','screened',2,'market','2',null,null,null,null,'{"title":"Shopify"}','{}'),
 ('y',4,'d','screened',2,'market','3',null,null,null,null,'{}','{}');`);
const DB = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return {
      first: () => stmt.get(),
      bind: (...args) => ({ all: () => ({ results: stmt.all(...args) }), run: () => stmt.run(...args) }),
    };
  },
};
for (const scheduledTime of [100, 100, 99]) await runner.scheduled({ scheduledTime }, { DB });
const rows = db.prepare('SELECT * FROM pb_enterprise_review_v1').all();
assert.equal(rows.length, 100);
assert.equal(
  rows.reduce((n, r) => n + r.checked, 0),
  20,
);
assert.ok(rows.every((r) => r.tick === 100));
for (const worker of ['1-replies', '2-stalled', '2-duplicate', '2-release', '2-channel', '2-cost'])
  assert.equal(rows.find((r) => r.worker === worker).flagged, 1);
assert.equal(rows.find((r) => r.worker === '1-receipt').flagged, 0);
assert.throws(() => review([{ lane: 10 }], 100));
db.exec("UPDATE orgs SET status='inactive'");
await assert.rejects(runner.scheduled({ scheduledTime: 101 }, { DB }));
console.log('100 review workers passed tenant, exclusion, replay, hold and duplicate checks');
