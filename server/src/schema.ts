// Drizzle schema for the C1S Offer Dashboard.
//
// offers: one row per Capital One Shopping email, keyed by the email's
// message_id (idempotent upsert from the AgentMail ingest cron).
// settings: singleton row (id = 1) holding the user's display preferences.

import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const offers = sqliteTable("offers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  messageId: text("message_id").notNull().unique(),
  brand: text("brand").notNull(),
  merchantDomain: text("merchant_domain"),
  offerPct: real("offer_pct").notNull(),
  regularPct: real("regular_pct"),
  maxRewardUsd: real("max_reward_usd"),
  singleUse: integer("single_use", { mode: "boolean" }).notNull().default(false),
  owner: text("owner", { enum: ["P1", "P2", "unknown"] })
    .notNull()
    .default("unknown"),
  ownerEmail: text("owner_email"),
  subject: text("subject"),
  sender: text("sender"),
  receivedAt: integer("received_at", { mode: "timestamp_ms" }).notNull(),
  expiresOn: text("expires_on"), // YYYY-MM-DD, as written in the email
  expiryText: text("expiry_text"), // verbatim expiry wording from the email
  publicMaxPct: real("public_max_pct"),
  portalCount: integer("portal_count"),
  portalAvgPct: real("portal_avg_pct"),
  blogCoverage: text("blog_coverage"), // JSON: [{name, url?, hot?, note?}]
  dealNotes: text("deal_notes"),
  sourceLinks: text("source_links"), // JSON: [{label, url}]
  hotScore: real("hot_score"),
  discountScore: real("discount_score"),
  compositeScore: real("composite_score"),
  enrichAsOf: text("enrich_as_of"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  minPct: real("min_pct").notNull().default(0),
  ignoredBrands: text("ignored_brands").notNull().default("[]"), // JSON string[]
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
