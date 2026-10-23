# C1S Offer Dashboard

A Muse web artifact that tracks targeted Capital One Shopping (C1S) offers.

- Offers arrive by email, forwarded from Gmail to an AgentMail inbox
  (`inbox@agentmail.to`). An external watch task reads new C1S mail via the
  AgentMail API, enriches each offer against CashbackMonitor-style portal
  comparisons and deals blogs (Slickdeals, Doctor of Credit, Frequent Miler,
  Hip2Save, ...), and writes it into this app through the `upsert_offer`
  action (idempotent on the email `message_id`).
- Each offer shows: cashback %, the account owner (P1 / P2, derived from
  the forwarding Gmail address in the mail headers), the expiry date exactly
  as written in the email plus days left, discount strength vs the public
  portal best and the merchant's regular rate, and a hotness score from
  deals-blog coverage.
- Sorting: Best match (composite) / Discount / Hot / Expiring.
- Settings (server-persisted): ignore brands, minimum cashback % to show.
- Expired offers are deleted automatically on every read and write
  (America/Los_Angeles date).

Code only — all offer data lives in the app's own database, never in this
repo. Sanitized for public release: owners appear only as P1 / P2, the
inbox address is a placeholder, and the worked example in DATA-PLAN.md
is fictional.

## Layout

- `client/` — React UI (`client/src/App.tsx`)
- `server/src/actions.ts` — actions: `list_offers`, `upsert_offer`,
  `get_settings`, `update_settings`, `enrich_offer`
- `server/src/schema.ts` + `drizzle/` — SQLite schema and migrations
