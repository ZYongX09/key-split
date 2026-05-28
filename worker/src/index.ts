import type { Env } from './types';
import { getCurrentUser, requireAuth, ensureUser } from './auth';
import { sha256 } from './crypto';
import * as api from './api';
import { handleProxy } from './proxy';

function cors(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Credentials': 'true',
  };
}

async function handleOAuthCallback(env: Env, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  if (!code) return new Response(JSON.stringify({ error: 'Missing code' }), { status: 400, headers: { 'Content-Type': 'application/json' } });

  // 用 code 换 token
  const tokenRes = await fetch(`${env.ABDL_SPACE_API_BASE}/api/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'authorization_code',
      code,
      client_id: env.ABDL_SPACE_OAUTH_CLIENT_ID,
      client_secret: env.ABDL_SPACE_OAUTH_CLIENT_SECRET,
      redirect_uri: `${env.FRONTEND_URL}/callback`,
    }),
  });

  if (!tokenRes.ok) {
    return new Response(JSON.stringify({ error: 'Token exchange failed' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  const tokenData = await tokenRes.json() as any;
  const accessToken = tokenData.access_token;

  // 获取用户信息
  const userRes = await fetch(`${env.ABDL_SPACE_API_BASE}/api/oauth/userinfo`, {
    headers: { 'Authorization': `Bearer ${accessToken}` },
  });

  if (!userRes.ok) {
    return new Response(JSON.stringify({ error: 'Failed to get user info' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }

  const userData = await userRes.json() as any;
  const user = {
    id: String(userData.id || userData.sub),
    username: userData.username || userData.name || '',
    avatar: userData.avatar || '',
    role: userData.role || 'user',
  };

  await ensureUser(env, user);

  // 设置 cookie 并重定向
  const headers = new Headers();
  headers.set('Location', env.FRONTEND_URL || '/');
  headers.append('Set-Cookie', `token=${accessToken}; Path=/; HttpOnly; Secure; SameSite=None; Max-Age=604800`);
  return new Response(null, { status: 302, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = env.FRONTEND_URL || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: cors(origin) });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    try {
      let resp: Response;

      // ═══ 代理请求（OpenAI 兼容格式）═══
      if (path.startsWith('/v1/')) {
        resp = await handleProxy(env, request);
      }
      // ═══ 用户信息 ═══
      else if (path === '/api/user' && request.method === 'GET') {
        resp = await api.getUserInfo(env, request);
      }
      // ═══ 渠道管理 ═══
      else if (path === '/api/channels' && request.method === 'GET') {
        resp = await api.listChannels(env, request);
      } else if (path === '/api/channels' && request.method === 'POST') {
        resp = await api.createChannel(env, request);
      } else if (path.match(/^\/api\/channels\/\d+$/) && request.method === 'PUT') {
        resp = await api.updateChannel(env, request, path.split('/').pop()!);
      } else if (path.match(/^\/api\/channels\/\d+$/) && request.method === 'DELETE') {
        resp = await api.deleteChannel(env, request, path.split('/').pop()!);
      } else if (path.match(/^\/api\/channels\/\d+\/test$/) && request.method === 'POST') {
        resp = await api.testChannel(env, request, path.split('/')[3]);
      }
      // ═══ 子 Key 管理 ═══
      else if (path === '/api/keys' && request.method === 'GET') {
        resp = await api.listSubKeys(env, request);
      } else if (path === '/api/keys' && request.method === 'POST') {
        resp = await api.createSubKey(env, request);
      } else if (path.match(/^\/api\/keys\/\d+$/) && request.method === 'PUT') {
        resp = await api.updateSubKey(env, request, path.split('/').pop()!);
      } else if (path.match(/^\/api\/keys\/\d+$/) && request.method === 'DELETE') {
        resp = await api.deleteSubKey(env, request, path.split('/').pop()!);
      } else if (path.match(/^\/api\/keys\/\d+\/reset$/) && request.method === 'POST') {
        resp = await api.resetSubKeyQuota(env, request, path.split('/')[3]);
      }
      // ═══ 用量统计 ═══
      else if (path === '/api/usage/stats' && request.method === 'GET') {
        resp = await api.getUsageStats(env, request);
      } else if (path === '/api/usage/logs' && request.method === 'GET') {
        resp = await api.getUsageLogs(env, request);
      }
      // ═══ OAuth 回调 ═══
      else if (path === '/api/oauth/callback' && request.method === 'GET') {
        resp = await handleOAuthCallback(env, request);
      }
      // ═══ 健康检查 ═══
      else if (path === '/api/health') {
        resp = new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
      }
      // ═══ 404 ═══
      else {
        resp = new Response(JSON.stringify({ error: 'Not found' }), { status: 401 });
      }

      // 添加 CORS 头
      const headers = new Headers(resp.headers);
      Object.entries(cors(origin)).forEach(([k, v]) => headers.set(k, v));
      return new Response(resp.body, { status: resp.status, headers });

    } catch (e: any) {
      // requireAuth/requireAdmin 抛出的 Response
      if (e instanceof Response) {
        const headers = new Headers(e.headers);
        Object.entries(cors(origin)).forEach(([k, v]) => headers.set(k, v));
        return new Response(e.body, { status: e.status, headers });
      }
      return new Response(JSON.stringify({ error: e.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...cors(origin) },
      });
    }
  },
};
