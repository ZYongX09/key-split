import { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { api } from './lib/api';
import Dashboard from './pages/Dashboard';
import Keys from './pages/Keys';
import Channels from './pages/Channels';
import Logs from './pages/Logs';

function Layout() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    api.getUser().then(d => { setUser(d.user); setLoading(false); }).catch(() => { setLoading(false); });
  }, []);

  if (loading) return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}><div className="spinner" /></div>;
  if (!user) return <Login />;

  return (
    <div className="layout">
      <aside className="sidebar">
        <h2>🔑 Key Split</h2>
        <NavLink to="/" end className={({ isActive }) => isActive ? 'active' : ''}>📊 仪表盘</NavLink>
        <NavLink to="/keys" className={({ isActive }) => isActive ? 'active' : ''}>🗝️ 子 Key 管理</NavLink>
        <NavLink to="/channels" className={({ isActive }) => isActive ? 'active' : ''}>🔗 渠道管理</NavLink>
        <NavLink to="/logs" className={({ isActive }) => isActive ? 'active' : ''}>📋 用量日志</NavLink>
      </aside>
      <main className="main">
        <Routes>
          <Route path="/" element={<Dashboard user={user} />} />
          <Route path="/keys" element={<Keys />} />
          <Route path="/channels" element={<Channels />} />
          <Route path="/logs" element={<Logs />} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </main>
    </div>
  );
}

function Login() {
  const handleLogin = () => {
    const clientId = import.meta.env.VITE_OAUTH_CLIENT_ID || '';
    const redirect = encodeURIComponent(window.location.origin + '/callback');
    const scope = encodeURIComponent('profile');
    window.location.href = `https://abdl-space.top/oauth/authorize?client_id=${clientId}&redirect_uri=${redirect}&scope=${scope}&response_type=code`;
  };
  return (
    <div className="login-page">
      <div className="login-card">
        <h1>🔑 Key Split</h1>
        <p>API Key 代理与统计</p>
        <button className="btn btn-primary" style={{ width: '100%' }} onClick={handleLogin}>
          使用 ABDL Space 登录
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/callback" element={<Callback />} />
        <Route path="/*" element={<Layout />} />
      </Routes>
    </BrowserRouter>
  );
}

function Callback() {
  const navigate = useNavigate();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (code) {
      fetch(`${import.meta.env.VITE_API_BASE || ''}/api/oauth/callback?code=${code}`, { credentials: 'include' })
        .then(r => r.json())
        .then(() => navigate('/'))
        .catch(() => navigate('/'));
    }
  }, []);
  return <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh' }}>登录中...</div>;
}
