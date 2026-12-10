# DDSEO delivery agents (customer side)

DDSEO never writes to your site. You approve a change on the **Changes** page; a small agent you install fetches approved changes with a delivery token and applies them.

Rules every agent follows:
1. **Pull only.** The agent calls `GET /api/delivery/manifest` with `Authorization: Bearer <token>`.
2. **Hash check.** Each change carries `expectCurrentHash`: the SHA-256 of the normalised current value (whitespace collapsed, trimmed; absent = empty). If your live value hashes differently, the agent applies nothing and reports `conflict` (or `rollback_conflict` on a rollback). Later manual edits are never overwritten.
3. **Acknowledge.** `POST /api/delivery/ack { changeId, result }` with `applied`, `conflict`, `rolled_back` or `rollback_conflict`. DDSEO then re-fetches your page ("Check the live page") and marks it verified or not.

Channels:
- `cloudflare-worker/worker.js` — set variables `DDSEO_URL` and `DDSEO_TOKEN`, route it in front of your site. Unit-tested (tests/acceptance/09-delivery-agents.test.ts).
- `wordpress-plugin/ddseo-delivery.php` — copy to `wp-content/plugins/`, then save the option `ddseo_delivery` = `{url, token}`. Written to the same rules; not yet executed on a live WordPress here (docs/BLOCKERS.md).
- API — any system can implement the three calls above.
