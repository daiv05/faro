CREATE TABLE requests (
  ray_id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,
  host TEXT,
  path TEXT,
  method TEXT,
  status INTEGER,
  country TEXT,
  city TEXT,
  lat REAL,
  lon REAL,
  asn INTEGER,
  ip TEXT,
  device TEXT,
  ua TEXT,
  referer TEXT,
  source TEXT,
  cache_status TEXT,
  security_action TEXT,
  waf_score INTEGER,
  bot_verified_category TEXT,
  ttfb_ms INTEGER,
  origin_ms INTEGER,
  origin_status INTEGER,
  edge_colo TEXT,
  bytes_out INTEGER,
  raw TEXT NOT NULL
);

CREATE INDEX idx_requests_ts ON requests (ts);
CREATE INDEX idx_requests_host_ts ON requests (host, ts);
CREATE INDEX idx_requests_status_ts ON requests (status, ts);
CREATE INDEX idx_requests_country_ts ON requests (country, ts);

CREATE TABLE ingested_objects (
  key TEXT PRIMARY KEY,
  processed_at INTEGER NOT NULL
);
