-- 渠道（上游 API 配置）
CREATE TABLE IF NOT EXISTS channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  api_key_enc TEXT NOT NULL,           -- AES-GCM 加密后的真实 Key
  models TEXT DEFAULT '[]',            -- 支持的模型列表 JSON
  enabled INTEGER DEFAULT 1,
  created_at INTEGER DEFAULT (unixepoch()),
  updated_at INTEGER DEFAULT (unixepoch())
);

-- 子 API Key
CREATE TABLE IF NOT EXISTS sub_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash TEXT NOT NULL UNIQUE,       -- SHA-256(sk-xxx)
  key_prefix TEXT NOT NULL,            -- sk-xxx 前 8 位（用于显示）
  name TEXT DEFAULT '',
  channel_ids TEXT DEFAULT '[]',       -- 可用渠道 ID 列表（空=全部）
  quota_tokens INTEGER DEFAULT -1,     -1=无限
  used_tokens INTEGER DEFAULT 0,
  enabled INTEGER DEFAULT 1,
  created_at INTEGER DEFAULT (unixepoch()),
  last_used_at INTEGER,
  created_by TEXT DEFAULT ''           -- 创建者 OAuth ID
);

-- 用量日志
CREATE TABLE IF NOT EXISTS usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sub_key_id INTEGER NOT NULL,
  channel_id INTEGER NOT NULL,
  model TEXT DEFAULT '',
  prompt_tokens INTEGER DEFAULT 0,
  completion_tokens INTEGER DEFAULT 0,
  total_tokens INTEGER DEFAULT 0,
  request_at INTEGER DEFAULT (unixepoch()),
  status INTEGER DEFAULT 200,
  latency_ms INTEGER DEFAULT 0,
  FOREIGN KEY (sub_key_id) REFERENCES sub_keys(id),
  FOREIGN KEY (channel_id) REFERENCES channels(id)
);

-- 用户（OAuth 登录）
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,                 -- ABDL Space OAuth user ID
  username TEXT NOT NULL,
  avatar TEXT DEFAULT '',
  role TEXT DEFAULT 'user',            -- admin / user
  created_at INTEGER DEFAULT (unixepoch()),
  last_login_at INTEGER DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_usage_logs_sub_key ON usage_logs(sub_key_id);
CREATE INDEX IF NOT EXISTS idx_usage_logs_request_at ON usage_logs(request_at);
CREATE INDEX IF NOT EXISTS idx_sub_keys_key_hash ON sub_keys(key_hash);
