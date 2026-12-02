# Data Plan

> Sanitized for public release: account owners are anonymized as P1 / P2,
> the inbox address is a placeholder (`inbox@agentmail.to`), and every
> concrete offer shown below is a fictional illustrative example, not a
> real received offer.

## Design requirements (paraphrased from the original build request)

- Ingest targeted Capital One Shopping (C1S) offers from email; for each
  offer, look up public portal rates (CashbackMonitor-style comparisons)
  and deals-blog coverage, and rank by discount strength and hotness.
- Every email states when the deal expires; the dashboard shows that
  expiry per offer.
- Settings: ignore specific brands, and set a minimum cashback % to show.
- Every offer card prominently shows which account owner it belongs to
  (P1 or P2). Owners forward their C1S mail from their own mailboxes into
  one shared API-accessible inbox; the owner is derived at ingest time
  from the forwarding headers (`X-Forwarded-For` / `Delivered-To`):
  the first forwarding address maps to the owner (e.g. `p1@example.com`
  = P1, `p2@example.com` = P2), and that derivation is stored on the row.

## Illustrative example (fictional)

- Sample offer: "Example Outlet" at 34% back for P1, expiring three days
  after receipt, up from a regular 5%, max $1,000 in rewards, single-use
  exclusive — written once through the idempotent `upsert_offer` action
  to prove the pipeline end to end.
- Reference rates for the example: public portal best ~10%, ~30 portals
  listed, 30-day public average ~20% — stored on the row as
  `public_max_pct` / `portal_count` / `portal_avg_pct` with an as-of date.
- Hotness inputs for the example: several deals blogs covered the sale
  within 48 hours, some flagging it HOT — stored as a blog coverage list
  plus hotness inputs on the row.

## Tested sources

### AgentMail API (via a small CLI helper)

**Used by**: an external watch task (ingest) -> `upsert_offer` action;
the dashboard itself only reads its own DB.

**Test command**: `<agentmail-helper> inboxes` and
`<agentmail-helper> messages inbox@agentmail.to --limit 10`

**Sample output (fictionalized)**: status 200; inbox
`inbox@agentmail.to`; newest message is from Capital One Shopping
<hello@capitaloneshopping.com>, subject "Your 34% Reward at Example
Outlet", addressed to `p1@example.com`, preview "Single-use offers
exclusively for you. Expiring soon or as noted. Get up to $1,000 in
rewards per offer.", headers `X-Forwarded-For: 'p1@example.com
inbox@agentmail.to'`, `X-Forwarded-To: inbox@agentmail.to` — confirms
the owner=P1 derivation works on a real message shape.

**Processing**: the watch task parses subject/preview/body for brand,
offer %, was %, expiry text/date, max reward, single-use flag; derives
owner from the first `X-Forwarded-For` address; enriches via portal
comparisons + deals blogs; calls `upsert_offer` keyed by `message_id`
(idempotent).

### CashbackMonitor-style comparisons / deals blogs (reference + enrichment)

**Used by**: `enrich_offer` action (manual re-check per offer) and the
ingest enrichment step.

**Test command**: portal comparison page for the brand (e.g.
`https://cashbackstacks.com/stores/<brand-slug>`); runtime re-check uses
web-search queries `'<brand> cashbackmonitor'` and `'<brand> deal
site:slickdeals.net OR Doctor of Credit OR Frequent Miler OR Hip2Save'`
— snippets are distilled into `public_max_pct` + blog coverage count.

**Sample output (fictionalized)**: Example Outlet — public max ~10%,
~30 portals listed, 30-day avg ~20%; several deals blogs covered the
sale within 48 hours, some flagging it HOT.

**Processing**: discount strength = offer_pct vs public_max_pct multiple
and vs regular (was) % multiple; hotness = weighted blog coverage
(count + source quality tier). Both are stored on the row with a sources
JSON so sorting is deterministic and auditable, never recomputed from
invented numbers.

## Web-search sources

### Portal rates + deals-blog coverage per brand

**Delivered by**: `enrich_offer` action (web_search -> inference distill
-> update offer row). The verified example values above prove the query
shape returns usable portal multiples and blog coverage; web_search is
the runtime channel, so no direct-fetch hosts are declared.

## Long-term data behavior

- **Refresh policy**: No artifact-owned cron (renders on open only). New
  offers arrive when the external watch task (or the user via chat) calls
  `upsert_offer`; `list_offers` reads the DB on open. `enrich_offer` is a
  manual per-card re-check button.
- **Growth**: One row per C1S email `message_id`; upsert is idempotent so
  re-delivery updates enrichment in place. Rows are never deleted by
  filters — ignored brands / min % only hide them in `list_offers`
  display filtering.
- **Ordering**: Default composite score (discount strength + hotness);
  switchable to Discount / Hot / Expiring soonest. Expired offers are
  never shown: they are auto-deleted server-side on every read and write
  once their expiry date is before today (America/Los_Angeles). All UI
  text and code are in English.
- **Time semantics**: `received_at` and `expires_at` stored as instants;
  `expires_at` is a date rendered in America/Los_Angeles with
  remaining-days computed against the viewer's current date; the original
  expiry text from the email (e.g. "Expiring Oct 25 or as noted") is
  shown verbatim alongside. One exception: a "Today's Top Offer" is not
  valid for the printed multi-day window — that slot rotates daily, so
  its `expires_at` is stored as the email's arrival date
  (America/Los_Angeles) even when the email prints a later date; the
  printed text is still shown verbatim.

## Imagery

Imagery not needed: this is a data-forward deal sheet — the hero is the
offer percentage itself in oversized type; brand logos/photos would be
unverifiable hotlinks and add no decision value. Owner identity is
carried by P1/P2 color badges, not photos.

## Rejected approaches

- **Tried**: Dashboard polling the mail API directly from a server action
  on every open.
  **Why rejected**: The credential lives in the connector surrogate flow,
  not the artifact runtime; the established architecture is the external
  watch task reading via API and writing through `upsert_offer`. Keeps
  one ingest path, one dedupe key (`message_id`).
- **Tried**: Client-side-only settings (localStorage).
  **Why rejected**: Settings must be server-persisted and shared across
  devices; `get_settings`/`update_settings` store a singleton settings
  row in the app database.
