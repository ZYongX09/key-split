import type { Env, User } from './types';
import { encrypt, decrypt, sha256, generateSubKey } from './crypto';
import { requireAuth, requireAdmin, ensureUser } from './auth';

function json(data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ═══════════════ 渠道管理 ═══════════════

export async function listChannels(env: Env, request: Request) {
  const user = await requireAdmin(env, request);
  const { results } = await env.DB.prepare('SELECT * FROM channels ORDER BY id DESC').all();
  // 隐藏加密的 key
  return json(results.map((ch: any) => ({
    ...ch,
    api_key_enc: ch.api_key_enc ? '***' : '',
  })));
}

export async function createChannel(env: Env, request: Request) {
  const user = await requireAdmin(env, request);
  const body = await request.json() as any;
  const { name, base_url, api_key, models } = body;
  if (!name || !base_url || !api_key) return json({ error: 'name, base_url, api_key required' }, 400);

  const enc_key = await encrypt(api_key, env.ENCRYPT_KEY);
  const result = await env.DB.prepare(
    'INSERT INTO channels (name, base_url, api_key_enc, models) VALUES (?, ?, ?, ?)'
  ).bind(name, base_url.replace(/\/+$/, ''), enc_key, JSON.stringify(models || [])).run();

  return json({ id: result.meta.last_row_id, name, base_url, models }, 201);
}

export async function updateChannel(env: Env, request: Request, id: string) {
  const user = await requireAdmin(env, request);
  const body = await request.json() as any;
  const sets: string[] = [];
  const vals: any[] = [];

  if (body.name !== undefined) { sets.push('name = ?'); vals.push(body.name); }
  if (body.base_url !== undefined) { sets.push('base_url = ?'); vals.push(body.base_url.replace(/\/+$/, '')); }
  if (body.api_key !== undefined) { sets.push('api_key_enc = ?'); vals.push(await encrypt(body.api_key, env.ENCRYPT_KEY)); }
  if (body.models !== undefined) { sets.push('models = ?'); vals.push(JSON.stringify(body.models)); }
  if (body.enabled !== undefined) { sets.push('enabled = ?'); vals.push(body.enabled ? 1 : 0); }
  sets.push('updated_at = unixepoch()');

  if (sets.length === 1) return json({ error: 'No fields to update' }, 400);
  vals.push(id);
  await env.DB.prepare(`UPDATE channels SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
  return json({ ok: true });
}

export async function deleteChannel(env: Env, request: Request, id: string) {
  const user = await requireAdmin(env, request);
  await env.DB.prepare('DELETE FROM channels WHERE id = ?').bind(id).run();
  return json({ ok: true });
}

export async function testChannel(env: Env, request: Request, id: string) {
  const user = await requireAdmin(env, request);
  const ch = await env.DB.prepare('SELECT * FROM channels WHERE id = ?').bind(id).first() as any;
  if (!ch) return json({ error: 'Channel not found' }, 404);

  const apiKey = await decrypt(ch.api_key_enc, env.ENCRYPT_KEY);
  try {
    const res = await fetch(`${ch.base_url}/v1/models`, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    });
    return json({ status: res.status, ok: res.ok });
  } catch (e: any) {
    return json({ error: e.message }, 500);
  }
}

// ═══════════════ 子 Key 管理 ═══════════════

export async function listSubKeys(env: Env, request: Request) {
  const user = await requireAuth(env, request);
  const { results } = await env.DB.prepare(
    'SELECT * FROM sub_keys WHERE created_by = ? ORDER BY id DESC'
  ).bind(user.id).all();
  return json(results);
}

export async function createSubKey(env: Env, request: Request) {
  const user = await requireAuth(env, request);
  const body = await request.json() as any;
  const { name, channel_ids, quota_tokens } = body;

  const rawKey = generateSubKey();
  const keyHash = await sha256(rawKey);
  const keyPrefix = rawKey.slice(0, 11); // sk-xxxxxx

  await env.DB.prepare(
    'INSERT INTO sub_keys (key_hash, key_prefix, name, channel_ids, quota_tokens, created_by) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(keyHash, keyPrefix, name || '', JSON.stringify(channel_ids || []), quota_tokens ?? -1, user.id).run();

  return json({ key: rawKey, prefix: keyPrefix, name }, 201);
}

export async function updateSubKey(env: Env, request: Request, id: string) {
  const user = await requireAuth(env, request);
  const body = await request.json() as any;
  const sets: string[] = [];
  const vals: any[] = [];

  if (body.name !== undefined) { sets.push('name = ?'); vals.push(body.name); }
  if (body.channel_ids !== undefined) { sets.push('channel_ids = ?'); vals.push(JSON.stringify(body.channel_ids)); }
  if (body.quota_tokens !== undefined) { sets.push('quota_tokens = ?'); vals.push(body.quota_tokens); }
  if (body.enabled !== undefined) { sets.push('enabled = ?'); vals.push(body.enabled ? 1 : 0); }

  if (sets.length === 0) return json({ error: 'No fields to update' }, 400);
  vals.push(id, user.id);
  await env.DB.prepare(`UPDATE sub_keys SET ${sets.join(', ')} WHERE id = ? AND created_by = ?`).bind(...vals).run();
  return json({ ok: true });
}

export async function deleteSubKey(env: Env, request: Request, id: string) {
  const user = await requireAuth(env, request);
  await env.DB.prepare('DELETE FROM sub_keys WHERE id = ? AND created_by = ?').bind(id, user.id).run();
  return json({ ok: true });
}

export async function resetSubKeyQuota(env: Env, request: Request, id: string) {
  const user = await requireAuth(env, request);
  await env.DB.prepare('UPDATE sub_keys SET used_tokens = 0 WHERE id = ? AND created_by = ?').bind(id, user.id).run();
  return json({ ok: true });
}

// ═══════════════ 用量统计 ═══════════════

export async function getUsageStats(env: Env, request: Request) {
  const user = await requireAuth(env, request);
  const url = new URL(request.url);
  const days = parseInt(url.searchParams.get('days') || '7');
  const since = Math.floor(Date.now() / 1000) - days * 86400;

  // 总量
  const total = await env.DB.prepare(
    `SELECT SUM(prompt_tokens) as prompt, SUM(completion_tokens) as completion, SUM(total_tokens) as total, COUNT(*) as requests
     FROM usage_logs ul JOIN sub_keys sk ON ul.sub_key_id = sk.id
     WHERE sk.created_by = ? AND ul.request_at >= ?`
  ).bind(user.id, since).first();

  // 按天
  const daily = await env.DB.prepare(
    `SELECT date(ul.request_at, 'unixepoch') as date, SUM(ul.total_tokens) as tokens, COUNT(*) as requests
     FROM usage_logs ul JOIN sub_keys sk ON ul.sub_key_id = sk.id
     WHERE sk.created_by = ? AND ul.request_at >= ?
     GROUP BY date ORDER BY date`
  ).bind(user.id, since).all();

  // 按子 Key
  const byKey = await env.DB.prepare(
    `SELECT sk.name, sk.key_prefix, SUM(ul.total_tokens) as tokens, COUNT(*) as requests
     FROM usage_logs ul JOIN sub_keys sk ON ul.sub_key_id = sk.id
     WHERE sk.created_by = ? AND ul.request_at >= ?
     GROUP BY sk.id ORDER BY tokens DESC`
  ).bind(user.id, since).all();

  // 按模型
  const byModel = await env.DB.prepare(
    `SELECT ul.model, SUM(ul.total_tokens) as tokens, COUNT(*) as requests
     FROM usage_logs ul JOIN sub_keys sk ON ul.sub_key_id = sk.id
     WHERE sk.created_by = ? AND ul.request_at >= ?
     GROUP BY ul.model ORDER BY tokens DESC`
  ).bind(user.id, since).all();

  return json({ total, daily: daily.results, byKey: byKey.results, byModel: byModel.results });
}

export async function getUsageLogs(env: Env, request: Request) {
  const user = await requireAuth(env, request);
  const url = new URL(request.url);
  const page = parseInt(url.searchParams.get('page') || '1');
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '50'), 200);
  const offset = (page - 1) * limit;

  const { results } = await env.DB.prepare(
    `SELECT ul.*, sk.name as key_name, sk.key_prefix, ch.name as channel_name
     FROM usage_logs ul
     JOIN sub_keys sk ON ul.sub_key_id = sk.id
     JOIN channels ch ON ul.channel_id = ch.id
     WHERE sk.created_by = ?
     ORDER BY ul.request_at DESC LIMIT ? OFFSET ?`
  ).bind(user.id, limit, offset).all();

  const count = await env.DB.prepare(
    `SELECT COUNT(*) as total FROM usage_logs ul JOIN sub_keys sk ON ul.sub_key_id = sk.id WHERE sk.created_by = ?`
  ).bind(user.id).first();

  return json({ logs: results, total: (count as any)?.total || 0, page, limit });
}

// ═══════════════ 用户信息 ═══════════════

export async function getUserInfo(env: Env, request: Request) {
  const user = await requireAuth(env, request);
  await ensureUser(env, user);

  const keyCount = await env.DB.prepare(
    'SELECT COUNT(*) as count FROM sub_keys WHERE created_by = ?'
  ).bind(user.id).first();

  const totalTokens = await env.DB.prepare(
    `SELECT SUM(ul.total_tokens) as total FROM usage_logs ul
     JOIN sub_keys sk ON ul.sub_key_id = sk.id WHERE sk.created_by = ?`
  ).bind(user.id).first();

  return json({
    user,
    stats: {
      subKeys: (keyCount as any)?.count || 0,
      totalTokens: (totalTokens as any)?.total || 0,
    },
  });
}
