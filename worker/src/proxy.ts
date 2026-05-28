import type { Env } from './types';
import { sha256, decrypt } from './crypto';

export async function handleProxy(env: Env, request: Request): Promise<Response> {
  const startTime = Date.now();
  const url = new URL(request.url);
  const path = url.pathname; // e.g. /v1/chat/completions

  // 1. 提取子 Key
  const authHeader = request.headers.get('Authorization') || '';
  const subKeyRaw = authHeader.replace('Bearer ', '');
  if (!subKeyRaw || subKeyRaw.length < 10) {
    return new Response(JSON.stringify({ error: 'Missing API key' }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }

  const keyHash = await sha256(subKeyRaw);
  const subKey = await env.DB.prepare(
    'SELECT * FROM sub_keys WHERE key_hash = ? AND enabled = 1'
  ).bind(keyHash).first() as any;

  if (!subKey) {
    return new Response(JSON.stringify({ error: 'Invalid API key' }), {
      status: 401, headers: { 'Content-Type': 'application/json' },
    });
  }

  // 2. 检查额度
  if (subKey.quota_tokens > 0 && subKey.used_tokens >= subKey.quota_tokens) {
    return new Response(JSON.stringify({ error: 'Quota exceeded' }), {
      status: 429, headers: { 'Content-Type': 'application/json' },
    });
  }

  // 3. 负载均衡选择渠道
  let channelIds: number[] = [];
  try { channelIds = JSON.parse(subKey.channel_ids || '[]'); } catch {}

  let channel: any;
  if (channelIds.length > 0) {
    const placeholders = channelIds.map(() => '?').join(',');
    const { results } = await env.DB.prepare(
      `SELECT * FROM channels WHERE id IN (${placeholders}) AND enabled = 1`
    ).bind(...channelIds).all();
    channel = pickChannel(results);
  } else {
    const { results } = await env.DB.prepare(
      'SELECT * FROM channels WHERE enabled = 1'
    ).all();
    channel = pickChannel(results);
  }

  if (!channel) {
    return new Response(JSON.stringify({ error: 'No available channel' }), {
      status: 503, headers: { 'Content-Type': 'application/json' },
    });
  }

  // 4. 解密真实 Key 并转发
  const bodyText = await request.text();
  let body: any;
  try { body = JSON.parse(bodyText); } catch { body = null; }

  const isStream = body?.stream === true;

  // 4.5 失败重试：如果渠道返回 5xx，尝试下一个
  const allChannels = channelIds.length > 0
    ? (await env.DB.prepare(`SELECT * FROM channels WHERE id IN (${channelIds.map(()=>'?').join(',')}) AND enabled = 1`).bind(...channelIds).all()).results
    : (await env.DB.prepare('SELECT * FROM channels WHERE enabled = 1').all()).results;

  const tried = new Set<number>();
  let upstreamResp: Response | null = null;
  let usedChannel = channel;

  for (let attempt = 0; attempt < Math.min(allChannels.length, 3); attempt++) {
    const ch = attempt === 0 ? channel : pickChannel((allChannels as any[]).filter(c => !tried.has(c.id)));
    if (!ch) break;
    tried.add(ch.id);

    const realKey = await decrypt(ch.api_key_enc, env.ENCRYPT_KEY);
    const upstreamUrl = `${ch.base_url}${path}`;
    const h = new Headers();
    h.set('Authorization', `Bearer ${realKey}`);
    h.set('Content-Type', request.headers.get('Content-Type') || 'application/json');
    for (const [key, value] of request.headers) {
      if (!['authorization', 'content-type', 'host'].includes(key.toLowerCase())) h.set(key, value);
    }

    upstreamResp = await fetch(upstreamUrl, { method: request.method, headers: h, body: bodyText });
    if (upstreamResp.status < 500) { usedChannel = ch; break; }
    // 5xx 重试下一个
  }

  if (!upstreamResp) {
    return new Response(JSON.stringify({ error: 'All channels failed' }), {
      status: 502, headers: { 'Content-Type': 'application/json' },
    });
  }

  // 5. 处理响应
  if (isStream) {
    // 流式模式：透传并从最后的 chunk 提取 usage
    return handleStreamResponse(env, upstreamResp, subKey.id, usedChannel.id, body?.model || '', startTime);
  }

  // 非流式：直接提取 usage
  const respText = await upstreamResp.text();
  let usage: any = null;
  let model = '';
  try {
    const respJson = JSON.parse(respText);
    usage = respJson.usage;
    model = respJson.model || '';
  } catch {}

  // 记录用量
  if (usage) {
    await recordUsage(env, subKey.id, usedChannel.id, model, usage, upstreamResp.status, Date.now() - startTime);
  }

  return new Response(respText, {
    status: upstreamResp.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function handleStreamResponse(
  env: Env, upstreamResp: Response, subKeyId: number, channelId: number, model: string, startTime: number
): Response {
  const reader = upstreamResp.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let usage: any = null;

  const stream = new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        // 尝试从 buffer 提取 usage
        try {
          const lines = buffer.split('\n');
          for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i].trim();
            if (line.startsWith('data: ') && line !== 'data: [DONE]') {
              const json = JSON.parse(line.slice(6));
              if (json.usage) { usage = json.usage; break; }
            }
          }
        } catch {}
        if (usage) {
          await recordUsage(env, subKeyId, channelId, model, usage, 200, Date.now() - startTime);
        }
        controller.close();
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      controller.enqueue(value);
    },
  });

  return new Response(stream, {
    status: upstreamResp.status,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

async function recordUsage(
  env: Env, subKeyId: number, channelId: number, model: string, usage: any, status: number, latencyMs: number
) {
  const prompt = usage.prompt_tokens || 0;
  const completion = usage.completion_tokens || 0;
  const total = usage.total_tokens || (prompt + completion);

  await env.DB.prepare(
    'INSERT INTO usage_logs (sub_key_id, channel_id, model, prompt_tokens, completion_tokens, total_tokens, status, latency_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(subKeyId, channelId, model, prompt, completion, total, status, latencyMs).run();

  // 更新子 Key 已用额度
  await env.DB.prepare(
    'UPDATE sub_keys SET used_tokens = used_tokens + ?, last_used_at = unixepoch() WHERE id = ?'
  ).bind(total, subKeyId).run();
}

/**
 * 负载均衡：从可用渠道中随机选择
 * 未来可扩展为加权轮询（基于响应延迟/成功率）
 */
function pickChannel(channels: any[]): any | null {
  if (channels.length === 0) return null;
  if (channels.length === 1) return channels[0];
  const idx = Math.floor(Math.random() * channels.length);
  return channels[idx];
}
