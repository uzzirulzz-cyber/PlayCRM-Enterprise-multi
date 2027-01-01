import sales from './sales.js';
import review from './review.js';

export default {
  fetch: sales.fetch,
  async scheduled(event, env, ctx) {
    await sales.scheduled(event, env, ctx);
    const slot = Math.floor(event.scheduledTime / 900000);
    const last = await env.DB.prepare(
      "SELECT max(tick) AS tick FROM pb_enterprise_review_v1 WHERE org_id=(SELECT id FROM orgs WHERE slug='default')",
    ).first();
    if (last?.tick == null || Math.floor(last.tick / 900000) < slot) {
      await review.scheduled(event, env);
    }
  },
};
