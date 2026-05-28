import { useState, useEffect } from 'react';
import { api } from '../lib/api';

export default function Dashboard({ user }) {
  const [stats, setStats] = useState(null);
  const [days, setDays] = useState(7);

  useEffect(() => { api.getStats(days).then(setStats).catch(() => {}); }, [days]);

  const t = stats?.total || {};

  return (
    <>
      <div className="page-header">
        <h1>仪表盘</h1>
        <p>欢迎回来，{user?.username}</p>
      </div>
      <div className="stat-grid">
        <div className="stat-card"><div className="stat-value">{(t.total || 0).toLocaleString()}</div><div className="stat-label">总 Token 用量</div></div>
        <div className="stat-card"><div className="stat-value">{(t.requests || 0).toLocaleString()}</div><div className="stat-label">总请求数</div></div>
        <div className="stat-card"><div className="stat-value">{(t.prompt || 0).toLocaleString()}</div><div className="stat-label">输入 Token</div></div>
        <div className="stat-card"><div className="stat-value">{(t.completion || 0).toLocaleString()}</div><div className="stat-label">输出 Token</div></div>
      </div>
      <div style={{ display: 'flex', gap: '.5rem', marginBottom: '1rem' }}>
        {[7, 30, 90].map(d => (
          <button key={d} className={`btn btn-sm ${days === d ? 'btn-primary' : ''}`} onClick={() => setDays(d)}>{d} 天</button>
        ))}
      </div>
      {stats?.byKey?.length > 0 && (
        <div className="card">
          <h3 style={{ marginBottom: '.75rem', fontSize: '.95rem' }}>按子 Key 分布</h3>
          <table className="table"><thead><tr><th>Key</th><th>名称</th><th>Token</th><th>请求</th></tr></thead>
            <tbody>{stats.byKey.map((k, i) => <tr key={i}><td><code>{k.key_prefix}</code></td><td>{k.name || '-'}</td><td>{(k.tokens||0).toLocaleString()}</td><td>{k.requests}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      {stats?.byModel?.length > 0 && (
        <div className="card">
          <h3 style={{ marginBottom: '.75rem', fontSize: '.95rem' }}>按模型分布</h3>
          <table className="table"><thead><tr><th>模型</th><th>Token</th><th>请求</th></tr></thead>
            <tbody>{stats.byModel.map((m, i) => <tr key={i}><td>{m.model || '-'}</td><td>{(m.tokens||0).toLocaleString()}</td><td>{m.requests}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
