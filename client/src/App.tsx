import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";

type OfferList = ApiResponse<typeof api, "list_offers">;
type Offer = OfferList["offers"][number];
type SortMode = "composite" | "discount" | "hot" | "expiry";
type OwnerFilter = "all" | "P1" | "P2";

const SORTS: { key: SortMode; label: string; heroLabel: string }[] = [
  { key: "composite", label: "Best match", heroLabel: "Top offer" },
  { key: "discount", label: "Discount", heroLabel: "Biggest discount" },
  { key: "hot", label: "Hot", heroLabel: "Hottest right now" },
  { key: "expiry", label: "Expiring", heroLabel: "Expiring soonest" },
];

function fmtPct(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
}

function fmtDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function fmtReceived(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function OwnerBadge({ owner }: { owner: Offer["owner"] }) {
  const styles =
    owner === "P1"
      ? "bg-[#0e6b5e] text-white"
      : owner === "P2"
        ? "bg-[#7a2e5d] text-white"
        : "bg-[#8a8178] text-white";
  const label = owner === "unknown" ? "Owner unknown" : `${owner}'s account`;
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold tracking-wide ${styles}`}
    >
      {label}
    </span>
  );
}

function DaysLeftChip({ offer }: { offer: Offer }) {
  if (offer.daysLeft == null) {
    return (
      <span className="text-sm text-[var(--dim)]">No expiry in email</span>
    );
  }
  const urgent = offer.daysLeft <= 3;
  const text =
    offer.daysLeft === 0
      ? "Last day"
      : offer.daysLeft === 1
        ? "1 day left"
        : `${offer.daysLeft} days left`;
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-bold ${
        urgent
          ? "bg-[var(--accent)] text-white"
          : "bg-[var(--bg)] text-[var(--text)] border border-[var(--border)]"
      }`}
    >
      {text}
    </span>
  );
}

function ScoreBar({ label, value }: { label: string; value: number | null }) {
  if (value == null) return null;
  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
        {label}
      </span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--border)]">
        <div
          className="h-full rounded-full bg-[var(--accent)]"
          style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        />
      </div>
      <span className="w-8 text-right text-sm font-bold">{Math.round(value)}</span>
    </div>
  );
}

function OfferDetails({ offer }: { offer: Offer }) {
  const vsPublic =
    offer.publicMaxPct != null && offer.publicMaxPct > 0
      ? offer.offerPct / offer.publicMaxPct
      : null;
  const vsRegular =
    offer.regularPct != null && offer.regularPct > 0
      ? offer.offerPct / offer.regularPct
      : null;
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[var(--dim)]">
        {offer.regularPct != null && (
          <span>
            Usually {fmtPct(offer.regularPct)}
            {vsRegular != null && (
              <strong className="text-[var(--text)]">
                {" "}
                · {vsRegular.toFixed(1)}× normal
              </strong>
            )}
          </span>
        )}
        {offer.publicMaxPct != null && (
          <span>
            Public best {fmtPct(offer.publicMaxPct)}
            {vsPublic != null && (
              <strong className="text-[var(--text)]">
                {" "}
                · {vsPublic.toFixed(1)}× public
              </strong>
            )}
          </span>
        )}
        {offer.portalAvgPct != null && (
          <span>Portal avg {fmtPct(offer.portalAvgPct)}</span>
        )}
        {offer.portalCount != null && (
          <span>{offer.portalCount} portals tracked</span>
        )}
      </div>

      <ScoreBar label="Discount" value={offer.discountScore} />
      <ScoreBar label="Hot" value={offer.hotScore} />

      {offer.dealNotes && (
        <p className="text-sm leading-snug">
          <span className="font-semibold">Stackable sale: </span>
          {offer.dealNotes}
        </p>
      )}

      {offer.blogCoverage.length > 0 && (
        <p className="text-sm leading-snug text-[var(--dim)]">
          <span className="font-semibold text-[var(--text)]">Blog buzz: </span>
          {offer.blogCoverage.map((b, i) => (
            <span key={`${b.name}-${i}`}>
              {i > 0 && ", "}
              {b.url ? (
                <a
                  href={b.url}
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-dotted underline-offset-2"
                >
                  {b.name}
                </a>
              ) : (
                b.name
              )}
              {b.hot && (
                <span className="ml-1 font-bold text-[var(--accent)]">HOT</span>
              )}
            </span>
          ))}
        </p>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dim)]">
        {offer.maxRewardUsd != null && (
          <span>Up to ${offer.maxRewardUsd.toLocaleString()} in rewards</span>
        )}
        {offer.singleUse && <span>Single-use</span>}
        <span>Received {fmtReceived(offer.receivedAt)}</span>
        {offer.sourceLinks.map((l) => (
          <a
            key={l.url}
            href={l.url}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-dotted underline-offset-2"
          >
            {l.label}
          </a>
        ))}
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [sort, setSort] = useState<SortMode>("composite");
  const [owner, setOwner] = useState<OwnerFilter>("all");
  const [showHidden, setShowHidden] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState<Record<number, string>>({});

  const list = useQuery({
    queryKey: ["offers", sort, owner, showHidden],
    queryFn: () =>
      api.list_offers({ sort, owner, includeHidden: showHidden }),
  });

  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api.get_settings({}),
  });

  // Settings form drafts (persisted only on Save).
  const [minPctDraft, setMinPctDraft] = useState("0");
  const [ignoredDraft, setIgnoredDraft] = useState<string[]>([]);
  const [newBrand, setNewBrand] = useState("");
  const [dirty, setDirty] = useState(false);
  const [savedNote, setSavedNote] = useState("");

  useEffect(() => {
    if (settings.data && !dirty) {
      setMinPctDraft(String(settings.data.minPct));
      setIgnoredDraft(settings.data.ignoredBrands);
    }
  }, [settings.data, dirty]);

  const saveSettings = useMutation({
    mutationFn: () =>
      api.update_settings({
        minPct: Math.max(0, Math.min(100, Number(minPctDraft) || 0)),
        ignoredBrands: ignoredDraft,
      }),
    onSuccess: () => {
      setDirty(false);
      setSavedNote("Settings saved");
      queryClient.invalidateQueries({ queryKey: ["offers"] });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
  });

  const enrich = useMutation({
    mutationFn: (id: number) => api.enrich_offer({ id }),
    onSuccess: (res, id) => {
      setEnrichMsg((m) => ({ ...m, [id]: res.message }));
      if (res.ok) queryClient.invalidateQueries({ queryKey: ["offers"] });
    },
    onError: (_e, id) =>
      setEnrichMsg((m) => ({ ...m, [id]: "Refresh failed" })),
  });

  const offers = list.data?.offers ?? [];
  const hero = offers[0];
  const rest = offers.slice(1);
  const heroLabel = SORTS.find((s) => s.key === sort)?.heroLabel ?? "Top offer";

  const renderCard = (offer: Offer, isHero: boolean) => (
    <article
      key={offer.id}
      className={`rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] ${
        isHero ? "p-5 shadow-sm" : "p-4"
      }`}
    >
      {isHero && (
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent)]">
          {heroLabel}
        </p>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            className={`font-display font-bold leading-tight ${
              isHero ? "text-3xl" : "text-2xl"
            }`}
          >
            {offer.brand}
          </h2>
          {offer.merchantDomain && (
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {offer.merchantDomain}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div
            className={`font-display font-black leading-none text-[var(--accent)] ${
              isHero ? "text-6xl" : "text-5xl"
            }`}
          >
            {fmtPct(offer.offerPct)}
          </div>
          <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
            back
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <OwnerBadge owner={offer.owner} />
        <DaysLeftChip offer={offer} />
        {offer.expiresOn && (
          <span className="text-sm text-[var(--dim)]">
            Expires {fmtDate(offer.expiresOn)}
            {offer.expiryText && (
              <span className="italic"> · “{offer.expiryText}”</span>
            )}
          </span>
        )}
      </div>

      <OfferDetails offer={offer} />

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          aria-label={`Re-check reference data for ${offer.brand}`}
          disabled={enrich.isPending && enrich.variables === offer.id}
          onClick={() => enrich.mutate(offer.id)}
          className="min-h-12 rounded-full border border-[var(--border)] px-5 text-sm font-semibold active:bg-[var(--bg)] disabled:opacity-50"
        >
          {enrich.isPending && enrich.variables === offer.id
            ? "Checking…"
            : "Re-check portals & blogs"}
        </button>
        {enrichMsg[offer.id] && (
          <span className="text-sm text-[var(--dim)]">{enrichMsg[offer.id]}</span>
        )}
      </div>
    </article>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-3xl px-4 pb-10 pt-4">
        {/* Sort + owner controls */}
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          role="group"
          aria-label="Sort offers"
        >
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={sort === s.key}
              onClick={() => setSort(s.key)}
              className={`min-h-12 shrink-0 rounded-full px-5 text-base font-semibold ${
                sort === s.key
                  ? "bg-[var(--text)] text-[var(--bg)]"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div
          className="mt-2 flex gap-2"
          role="group"
          aria-label="Filter by account owner"
        >
          {(["all", "P1", "P2"] as OwnerFilter[]).map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={owner === o}
              onClick={() => setOwner(o)}
              className={`min-h-12 flex-1 rounded-full px-4 text-base font-semibold ${
                owner === o
                  ? o === "P1"
                    ? "bg-[#0e6b5e] text-white"
                    : o === "P2"
                      ? "bg-[#7a2e5d] text-white"
                      : "bg-[var(--text)] text-[var(--bg)]"
                  : "border border-[var(--border)] bg-[var(--surface)]"
              }`}
            >
              {o === "all" ? "All accounts" : `${o}'s offers`}
            </button>
          ))}
        </div>

        {/* Offer list */}
        <div className="mt-5 space-y-4">
          {list.isPending && (
            <p className="py-10 text-center text-[var(--dim)]">Loading offers…</p>
          )}
          {list.error && (
            <p className="py-10 text-center text-[var(--accent)]">
              Could not load offers. Pull to retry from the sort buttons above.
            </p>
          )}
          {list.data && offers.length === 0 && (
            <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center">
              <p className="font-display text-xl font-bold">No offers to show</p>
              <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
                {list.data.hiddenCount > 0
                  ? `${list.data.hiddenCount} offer(s) are hidden by your settings below.`
                  : "New Capital One Shopping emails forwarded to inbox@agentmail.to will appear here automatically. Expired offers are cleaned up on their own."}
              </p>
            </div>
          )}
          {hero && renderCard(hero, true)}
          {rest.map((o) => renderCard(o, false))}
        </div>

        {list.data && list.data.hiddenCount > 0 && (
          <button
            type="button"
            aria-pressed={showHidden}
            onClick={() => setShowHidden((v) => !v)}
            className="mt-4 min-h-12 w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 text-base font-semibold"
          >
            {showHidden
              ? "Hide filtered offers again"
              : `Show ${list.data.hiddenCount} filtered offer(s) anyway`}
          </button>
        )}

        {/* Settings */}
        <section className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="font-display text-2xl font-bold">Settings</h2>

          <label
            htmlFor="min-pct"
            className="mt-4 block text-sm font-semibold"
          >
            Minimum cashback to show (%)
          </label>
          <div className="mt-2 flex items-center gap-3">
            <input
              id="min-pct"
              type="number"
              inputMode="decimal"
              min={0}
              max={100}
              value={minPctDraft}
              onChange={(e) => {
                setMinPctDraft(e.target.value);
                setDirty(true);
                setSavedNote("");
              }}
              className="min-h-12 w-28 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-lg font-bold"
            />
            <span className="text-sm text-[var(--dim)]">
              Offers below this % stay hidden
            </span>
          </div>

          <p className="mt-5 text-sm font-semibold">Ignored brands</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {ignoredDraft.length === 0 && (
              <span className="text-sm text-[var(--dim)]">None</span>
            )}
            {ignoredDraft.map((b) => (
              <span
                key={b}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg)] py-1 pl-4 pr-1 text-sm font-semibold border border-[var(--border)]"
              >
                {b}
                <button
                  type="button"
                  aria-label={`Remove ${b} from ignored brands`}
                  onClick={() => {
                    setIgnoredDraft((list) => list.filter((x) => x !== b));
                    setDirty(true);
                    setSavedNote("");
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-lg text-[var(--accent)]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              aria-label="Brand name to ignore"
              placeholder="Brand to ignore, e.g. Nike"
              value={newBrand}
              onChange={(e) => setNewBrand(e.target.value)}
              className="min-h-12 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-base"
            />
            <button
              type="button"
              aria-label="Add ignored brand"
              disabled={newBrand.trim().length === 0}
              onClick={() => {
                const name = newBrand.trim();
                if (!name) return;
                setIgnoredDraft((list) =>
                  list.some((x) => x.toLowerCase() === name.toLowerCase())
                    ? list
                    : [...list, name],
                );
                setNewBrand("");
                setDirty(true);
                setSavedNote("");
              }}
              className="min-h-12 shrink-0 rounded-full bg-[var(--text)] px-5 text-base font-semibold text-[var(--bg)] disabled:opacity-40"
            >
              Add
            </button>
          </div>

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              aria-label="Save settings"
              disabled={!dirty || saveSettings.isPending}
              onClick={() => saveSettings.mutate()}
              className="min-h-12 rounded-full bg-[var(--accent)] px-6 text-base font-bold text-white disabled:opacity-40"
            >
              {saveSettings.isPending ? "Saving…" : "Save settings"}
            </button>
            {savedNote && (
              <span className="text-sm font-semibold text-[#0e6b5e]">
                {savedNote}
              </span>
            )}
            {saveSettings.error && (
              <span className="text-sm text-[var(--accent)]">Save failed</span>
            )}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
            Hidden offers are kept in the database — only the display is
            filtered. Expired offers are deleted automatically.
          </p>
        </section>

        <p className="mt-6 text-center text-xs text-[var(--dim)]">
          Offers arrive from Capital One Shopping emails forwarded to
          inbox@agentmail.to. Portal rates via CashbackMonitor-style
          comparisons; buzz from deals blogs.
        </p>
      </main>
    </div>
  );
}
