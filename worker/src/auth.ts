import type { Env, User } from './types';

// 从请求中获取当前用户（Cookie 或 Bearer Token）
export async function getCurrentUser(env: Env, request: Request): Promise<User | null> {
  // 尝试从 Cookie 获取 token
  const cookie = request.headers.get('Cookie') || '';
  const tokenMatch = cookie.match(/token=([^;]+)/);
  const token = tokenMatch?.[1] || request.headers.get('Authorization')?.replace('Bearer ', '');

  if (!token) return null;

  try {
    const res = await fetch(`${env.ABDL_SPACE_API_BASE}/api/oauth/userinfo`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json() as any;
    return {
      id: String(data.id || data.sub),
      username: data.username || data.name || '',
      avatar: data.avatar || '',
      role: data.role || 'user',
    };
  } catch {
    return null;
  }
}

// 要求登录
export async function requireAuth(env: Env, request: Request): Promise<User> {
  const user = await getCurrentUser(env, request);
  if (!user) throw new Response(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
  return user;
}

// 要求管理员权限
export async function requireAdmin(env: Env, request: Request): Promise<User> {
  const user = await requireAuth(env, request);
  const adminIds = env.ADMIN_USER_IDS.split(',').map(s => s.trim());
  if (user.role !== 'admin' && !adminIds.includes(user.id)) {
    throw new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return user;
}

// 确保用户存在于本地数据库
export async function ensureUser(env: Env, user: User): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO users (id, username, avatar, last_login_at) VALUES (?, ?, ?, unixepoch())
     ON CONFLICT(id) DO UPDATE SET username=?, avatar=?, last_login_at=unixepoch()`
  ).bind(user.id, user.username, user.avatar, user.username, user.avatar).run();
}
