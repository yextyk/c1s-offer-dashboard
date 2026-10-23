CREATE TABLE offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  brand TEXT NOT NULL,
  merchant_domain TEXT,
  offer_pct REAL NOT NULL,
  regular_pct REAL,
  max_reward_usd REAL,
  single_use INTEGER NOT NULL DEFAULT 0,
  owner TEXT NOT NULL DEFAULT 'unknown',
  owner_email TEXT,
  subject TEXT,
  sender TEXT,
  received_at INTEGER NOT NULL,
  expires_on TEXT,
  expiry_text TEXT,
  public_max_pct REAL,
  portal_count INTEGER,
  portal_avg_pct REAL,
  blog_coverage TEXT,
  deal_notes TEXT,
  source_links TEXT,
  hot_score REAL,
  discount_score REAL,
  composite_score REAL,
  enrich_as_of TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  min_pct REAL NOT NULL DEFAULT 0,
  ignored_brands TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);
