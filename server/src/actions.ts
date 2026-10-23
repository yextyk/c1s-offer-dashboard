// Actions for the C1S Offer Dashboard.
//
// Ingest path: the external AgentMail watch cron reads C1S emails from
// inbox@agentmail.to, enriches them against CashbackMonitor + deals blogs,
// and writes each offer here through `upsert_offer` (idempotent on
// message_id). The dashboard reads through `list_offers`; user display
// preferences live in the singleton settings row.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

// ---------- shared shapes ----------

const blogCoverageItem = z.object({
  name: z.string(),
  url: z.string().nullable().default(null),
  hot: z.boolean().default(false),
  note: z.string().nullable().default(null),
});

const sourceLinkItem = z.object({
  label: z.string(),
  url: z.string(),
});

const offerOut = z.object({
  id: z.number(),
  messageId: z.string(),
  brand: z.string(),
  merchantDomain: z.string().nullable(),
  offerPct: z.number(),
  regularPct: z.number().nullable(),
  maxRewardUsd: z.number().nullable(),
  singleUse: z.boolean(),
  owner: z.enum(["P1", "P2", "unknown"]),
  ownerEmail: z.string().nullable(),
  subject: z.string().nullable(),
  sender: z.string().nullable(),
  receivedAt: z.string(),
  expiresOn: z.string().nullable(),
  expiryText: z.string().nullable(),
  daysLeft: z.number().nullable(),
  expired: z.boolean(),
  publicMaxPct: z.number().nullable(),
  portalCount: z.number().nullable(),
  portalAvgPct: z.number().nullable(),
  blogCoverage: z.array(blogCoverageItem),
  dealNotes: z.string().nullable(),
  sourceLinks: z.array(sourceLinkItem),
  hotScore: z.number().nullable(),
  discountScore: z.number().nullable(),
  compositeScore: z.number().nullable(),
  enrichAsOf: z.string().nullable(),
});

type OfferRow = typeof schema.offers.$inferSelect;
type OfferOut = z.infer<typeof offerOut>;

// ---------- helpers ----------

function todayInLA(): string {
  // en-CA renders as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

function parseJsonArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

function hotFromCoverage(
  coverage: z.infer<typeof blogCoverageItem>[],
): number | null {
  if (coverage.length === 0) return null;
  const hotCount = coverage.filter((c) => c.hot).length;
  return Math.min(100, coverage.length * 18 + hotCount * 12);
}

function computeScores(input: {
  offerPct: number;
  regularPct: number | null;
  publicMaxPct: number | null;
  hotScore: number | null;
}): { discountScore: number; compositeScore: number } {
  let d = Math.min(30, input.offerPct);
  if (input.publicMaxPct != null && input.publicMaxPct > 0) {
    d += Math.min(40, Math.max(0, input.offerPct / input.publicMaxPct - 1) * 20);
  }
  if (input.regularPct != null && input.regularPct > 0) {
    d += Math.min(30, Math.max(0, input.offerPct / input.regularPct - 1) * 6);
  }
  const discountScore = Math.round(Math.min(100, d) * 10) / 10;
  const compositeScore =
    input.hotScore != null
      ? Math.round((0.6 * discountScore + 0.4 * input.hotScore) * 10) / 10
      : discountScore;
  return { discountScore, compositeScore };
}

function toOfferOut(row: OfferRow): OfferOut {
  const today = todayInLA();
  const expired = row.expiresOn != null && row.expiresOn < today;
  return {
    id: row.id,
    messageId: row.messageId,
    brand: row.brand,
    merchantDomain: row.merchantDomain,
    offerPct: row.offerPct,
    regularPct: row.regularPct,
    maxRewardUsd: row.maxRewardUsd,
    singleUse: row.singleUse,
    owner: row.owner,
    ownerEmail: row.ownerEmail,
    subject: row.subject,
    sender: row.sender,
    receivedAt: row.receivedAt.toISOString(),
    expiresOn: row.expiresOn,
    expiryText: row.expiryText,
    daysLeft: row.expiresOn != null ? daysBetween(today, row.expiresOn) : null,
    expired,
    publicMaxPct: row.publicMaxPct,
    portalCount: row.portalCount,
    portalAvgPct: row.portalAvgPct,
    blogCoverage: parseJsonArray<z.infer<typeof blogCoverageItem>>(
      row.blogCoverage,
    ),
    dealNotes: row.dealNotes,
    sourceLinks: parseJsonArray<z.infer<typeof sourceLinkItem>>(row.sourceLinks),
    hotScore: row.hotScore,
    discountScore: row.discountScore,
    compositeScore: row.compositeScore,
    enrichAsOf: row.enrichAsOf,
  };
}

type Db = ReturnType<Ctx["db"]>;

// Expired offers are removed automatically: any row whose expiry date is
// before today (America/Los_Angeles) is deleted. Called on every read and
// every write so the dashboard never shows an expired offer.
async function purgeExpired(db: Db): Promise<void> {
  const today = todayInLA();
  const rows = await db
    .select({ id: schema.offers.id, expiresOn: schema.offers.expiresOn })
    .from(schema.offers);
  const stale = rows.filter((r) => r.expiresOn != null && r.expiresOn < today);
  for (const r of stale) {
    await db.delete(schema.offers).where(eq(schema.offers.id, r.id));
  }
}

async function ensureSettings(db: Db) {
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.id, 1));
  const existing = rows[0];
  if (existing) return existing;
  await db.insert(schema.settings).values({ id: 1, minPct: 0, ignoredBrands: "[]" });
  return { id: 1, minPct: 0, ignoredBrands: "[]", updatedAt: new Date() };
}

function brandIgnored(brand: string, ignored: string[]): boolean {
  const b = brand.toLowerCase();
  return ignored.some((ig) => {
    const needle = ig.trim().toLowerCase();
    return needle.length > 0 && (b.includes(needle) || needle.includes(b));
  });
}

// ---------- actions ----------

export const Actions = {
  list_offers: defineAction({
    request: z.object({
      sort: z
        .enum(["composite", "discount", "hot", "expiry"])
        .default("composite"),
      owner: z.enum(["all", "P1", "P2", "unknown"]).default("all"),
      includeHidden: z.boolean().default(false),
    }),
    response: z.object({
      offers: z.array(offerOut),
      totalCount: z.number(),
      hiddenCount: z.number(),
      minPct: z.number(),
      ignoredBrands: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await purgeExpired(db);
      const s = await ensureSettings(db);
      const ignored = parseJsonArray<string>(s.ignoredBrands);
      const rows = await db
        .select()
        .from(schema.offers)
        .orderBy(asc(schema.offers.receivedAt));
      let offers = rows.map(toOfferOut);
      if (args.owner !== "all") {
        offers = offers.filter((o) => o.owner === args.owner);
      }
      const totalCount = offers.length;
      if (!args.includeHidden) {
        offers = offers.filter(
          (o) => o.offerPct >= s.minPct && !brandIgnored(o.brand, ignored),
        );
      }
      const hiddenCount = totalCount - offers.length;
      const key = (o: OfferOut): number => {
        switch (args.sort) {
          case "discount":
            return o.discountScore ?? o.offerPct;
          case "hot":
            return o.hotScore ?? -1;
          case "expiry":
            return o.daysLeft != null ? -o.daysLeft : -9999;
          default:
            return o.compositeScore ?? o.offerPct;
        }
      };
      offers.sort((a, b) => {
        if (a.expired !== b.expired) return a.expired ? 1 : -1;
        const diff = key(b) - key(a);
        if (diff !== 0) return diff;
        return b.receivedAt.localeCompare(a.receivedAt);
      });
      return {
        offers,
        totalCount,
        hiddenCount,
        minPct: s.minPct,
        ignoredBrands: ignored,
      };
    },
  }),

  upsert_offer: defineAction({
    request: z.object({
      messageId: z.string().min(1),
      brand: z.string().min(1),
      merchantDomain: z.string().nullable().optional(),
      offerPct: z.number().positive(),
      regularPct: z.number().nullable().optional(),
      maxRewardUsd: z.number().nullable().optional(),
      singleUse: z.boolean().default(false),
      owner: z.enum(["P1", "P2", "unknown"]).default("unknown"),
      ownerEmail: z.string().nullable().optional(),
      subject: z.string().nullable().optional(),
      sender: z.string().nullable().optional(),
      receivedAt: z.string(), // ISO instant
      expiresOn: z.string().nullable().optional(), // YYYY-MM-DD
      expiryText: z.string().nullable().optional(),
      publicMaxPct: z.number().nullable().optional(),
      portalCount: z.number().int().nullable().optional(),
      portalAvgPct: z.number().nullable().optional(),
      blogCoverage: z.array(blogCoverageItem).optional(),
      dealNotes: z.string().nullable().optional(),
      sourceLinks: z.array(sourceLinkItem).optional(),
      hotScore: z.number().nullable().optional(),
      enrichAsOf: z.string().nullable().optional(),
    }),
    response: z.object({ id: z.number(), created: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await purgeExpired(db);
      const coverage = args.blogCoverage ?? [];
      const hotScore = args.hotScore ?? hotFromCoverage(coverage);
      const { discountScore, compositeScore } = computeScores({
        offerPct: args.offerPct,
        regularPct: args.regularPct ?? null,
        publicMaxPct: args.publicMaxPct ?? null,
        hotScore,
      });
      const values = {
        messageId: args.messageId,
        brand: args.brand,
        merchantDomain: args.merchantDomain ?? null,
        offerPct: args.offerPct,
        regularPct: args.regularPct ?? null,
        maxRewardUsd: args.maxRewardUsd ?? null,
        singleUse: args.singleUse,
        owner: args.owner,
        ownerEmail: args.ownerEmail ?? null,
        subject: args.subject ?? null,
        sender: args.sender ?? null,
        receivedAt: new Date(args.receivedAt),
        expiresOn: args.expiresOn ?? null,
        expiryText: args.expiryText ?? null,
        publicMaxPct: args.publicMaxPct ?? null,
        portalCount: args.portalCount ?? null,
        portalAvgPct: args.portalAvgPct ?? null,
        blogCoverage: JSON.stringify(coverage),
        dealNotes: args.dealNotes ?? null,
        sourceLinks: JSON.stringify(args.sourceLinks ?? []),
        hotScore,
        discountScore,
        compositeScore,
        enrichAsOf: args.enrichAsOf ?? null,
        updatedAt: new Date(),
      };
      const existing = await db
        .select({ id: schema.offers.id })
        .from(schema.offers)
        .where(eq(schema.offers.messageId, args.messageId));
      const found = existing[0];
      if (found) {
        await db
          .update(schema.offers)
          .set(values)
          .where(eq(schema.offers.id, found.id));
        ctx.invalidateQueries();
        return { id: found.id, created: false };
      }
      const inserted = await db
        .insert(schema.offers)
        .values(values)
        .returning({ id: schema.offers.id });
      const row = inserted[0];
      if (!row) throw new Error("upsert_offer: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, created: true };
    },
  }),

  get_settings: defineAction({
    request: z.object({}),
    response: z.object({
      minPct: z.number(),
      ignoredBrands: z.array(z.string()),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const s = await ensureSettings(db);
      return {
        minPct: s.minPct,
        ignoredBrands: parseJsonArray<string>(s.ignoredBrands),
      };
    },
  }),

  update_settings: defineAction({
    request: z.object({
      minPct: z.number().min(0).max(100),
      ignoredBrands: z.array(z.string().min(1)).max(100),
    }),
    response: z.object({
      minPct: z.number(),
      ignoredBrands: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await ensureSettings(db);
      const cleaned = [
        ...new Set(args.ignoredBrands.map((b) => b.trim()).filter(Boolean)),
      ];
      await db
        .update(schema.settings)
        .set({
          minPct: args.minPct,
          ignoredBrands: JSON.stringify(cleaned),
          updatedAt: new Date(),
        })
        .where(eq(schema.settings.id, 1));
      ctx.invalidateQueries();
      return { minPct: args.minPct, ignoredBrands: cleaned };
    },
  }),

  enrich_offer: defineAction({
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await purgeExpired(db);
      const rows = await db
        .select()
        .from(schema.offers)
        .where(eq(schema.offers.id, args.id));
      const row = rows[0];
      if (!row)
        return { ok: false, message: "Offer not found (it may have expired and been cleaned up)" };
      try {
        const [portalHits, blogHits] = await Promise.all([
          ctx.tool.web_search(
            `${row.brand} cashback portal rates cashbackmonitor highest cashback`,
          ),
          ctx.tool.web_search(
            `${row.brand} sale deal Slickdeals Doctor of Credit Frequent Miler Hip2Save`,
          ),
        ]);
        const distilled = await ctx.inference.complete(
          [
            `Merchant: ${row.brand}. Our targeted Capital One Shopping offer is ${row.offerPct}% back.`,
            "From the search results below, extract the current public cashback picture and deals-blog coverage for this merchant.",
            "publicMaxPct: the highest publicly available portal cashback % for this merchant (null if the results do not state one).",
            "portalCount: how many portals list this merchant (null if not stated). portalAvgPct: average portal % if stated (null otherwise).",
            "blogCoverage: deals blogs / deal sites that recently covered a sale or deal at this merchant; hot=true only when the coverage marks it hot / very popular.",
            "dealNotes: one short sentence on any current stackable store sale (null if none found).",
            "",
            "Portal search results:",
            JSON.stringify(portalHits).slice(0, 7000),
            "",
            "Blog search results:",
            JSON.stringify(blogHits).slice(0, 7000),
          ].join("\n"),
          {
            schema: z.object({
              publicMaxPct: z.number().nullable(),
              portalCount: z.number().nullable(),
              portalAvgPct: z.number().nullable(),
              blogCoverage: z.array(
                z.object({
                  name: z.string(),
                  url: z.string().nullable(),
                  hot: z.boolean(),
                }),
              ),
              dealNotes: z.string().nullable(),
            }),
          },
        );
        const coverage = distilled.blogCoverage.map((c) => ({
          name: c.name,
          url: c.url,
          hot: c.hot,
          note: null,
        }));
        const hotScore = hotFromCoverage(coverage) ?? row.hotScore;
        const { discountScore, compositeScore } = computeScores({
          offerPct: row.offerPct,
          regularPct: row.regularPct,
          publicMaxPct: distilled.publicMaxPct ?? row.publicMaxPct,
          hotScore,
        });
        await db
          .update(schema.offers)
          .set({
            publicMaxPct: distilled.publicMaxPct ?? row.publicMaxPct,
            portalCount:
              distilled.portalCount != null
                ? Math.round(distilled.portalCount)
                : row.portalCount,
            portalAvgPct: distilled.portalAvgPct ?? row.portalAvgPct,
            blogCoverage:
              coverage.length > 0
                ? JSON.stringify(coverage)
                : row.blogCoverage,
            dealNotes: distilled.dealNotes ?? row.dealNotes,
            hotScore,
            discountScore,
            compositeScore,
            enrichAsOf: new Date().toISOString(),
            updatedAt: new Date(),
          })
          .where(eq(schema.offers.id, row.id));
        ctx.invalidateQueries();
        return { ok: true, message: "Reference data updated" };
      } catch (e) {
        return {
          ok: false,
          message: `Refresh failed: ${String(e).slice(0, 160)}`,
        };
      }
    },
  }),
} satisfies ActionsModule;
