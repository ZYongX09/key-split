const API_BASE = import.meta.env.VITE_API_BASE || '';

async function request(method, path, body) {
  const opts = { method, credentials: 'include', headers: {} };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${API_BASE}${path}`, opts);
  if (res.status === 401) { window.location.href = '/login'; throw new Error('Unauthorized'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export const api = {
  // 用户
  getUser: () => request('GET', '/api/user'),
  // 渠道
  listChannels: () => request('GET', '/api/channels'),
  createChannel: (data) => request('POST', '/api/channels', data),
  updateChannel: (id, data) => request('PUT', `/api/channels/${id}`, data),
  deleteChannel: (id) => request('DELETE', `/api/channels/${id}`),
  testChannel: (id) => request('POST', `/api/channels/${id}/test`),
  // 子 Key
  listKeys: () => request('GET', '/api/keys'),
  createKey: (data) => request('POST', '/api/keys', data),
  updateKey: (id, data) => request('PUT', `/api/keys/${id}`, data),
  deleteKey: (id) => request('DELETE', `/api/keys/${id}`),
  resetQuota: (id) => request('POST', `/api/keys/${id}/reset`),
  // 用量
  getStats: (days = 7) => request('GET', `/api/usage/stats?days=${days}`),
  getLogs: (page = 1, limit = 50) => request('GET', `/api/usage/logs?page=${page}&limit=${limit}`),
};
