export interface Env {
  DB: D1Database;
  ABDL_SPACE_OAUTH_CLIENT_ID: string;
  ABDL_SPACE_OAUTH_CLIENT_SECRET: string;
  ABDL_SPACE_API_BASE: string;
  ENCRYPT_KEY: string;
  ADMIN_USER_IDS: string;
  FRONTEND_URL: string;
}

export interface User {
  id: string;
  username: string;
  avatar: string;
  role: string;
}

export interface Channel {
  id: number;
  name: string;
  base_url: string;
  api_key_enc: string;
  models: string;
  enabled: number;
  created_at: number;
  updated_at: number;
}

export interface SubKey {
  id: number;
  key_hash: string;
  key_prefix: string;
  name: string;
  channel_ids: string;
  quota_tokens: number;
  used_tokens: number;
  enabled: number;
  created_at: number;
  last_used_at: number | null;
  created_by: string;
}

export interface UsageLog {
  id: number;
  sub_key_id: number;
  channel_id: number;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  request_at: number;
  status: number;
  latency_ms: number;
}
