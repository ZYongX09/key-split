# Key Split

API Key 代理与 Token 用量统计系统。

## 功能

- 🔑 生成多个子 API Key，分享给他人使用而不暴露真实 Key
- 📊 按子 Key / 模型 / 时间维度统计 Token 用量
- 🔗 支持多渠道（多个上游 API 服务商）
- ⚖️ 负载均衡 + 失败自动重试
- 🔒 真实 Key AES-GCM 加密存储
- 🚀 Cloudflare 全家桶，GitHub 推送自动部署

## 项目结构

```
key-split/
├── .github/workflows/deploy.yml   # GitHub Actions 自动部署
├── worker/                         # CF Worker 后端
│   ├── src/
│   │   ├── index.ts               # 路由 + OAuth 回调
│   │   ├── proxy.ts               # API 代理 + 负载均衡
│   │   ├── api.ts                 # CRUD API
│   │   ├── auth.ts                # ABDL Space OAuth
│   │   ├── crypto.ts              # AES-GCM 加密
│   │   └── types.ts
│   ├── schema.sql                 # D1 数据库表
│   ├── wrangler.toml
│   └── package.json
├── frontend/                       # CF Pages 前端
│   ├── src/
│   │   ├── App.jsx                # 路由 + OAuth 登录
│   │   ├── pages/                 # 仪表盘/Key管理/渠道/日志
│   │   └── lib/api.js
│   ├── .env                       # 环境变量（不提交）
│   ├── vite.config.js
│   └── package.json
└── README.md
```

## 部署

### 1. Fork 本仓库

### 2. 配置 GitHub Secrets

在仓库 Settings → Secrets and variables → Actions 中添加：

| Secret | 值 |
|--------|-----|
| `CF_API_TOKEN` | Cloudflare API Token（Workers + Pages 权限） |
| `CF_ACCOUNT_ID` | Cloudflare Account ID |

### 3. 创建 D1 数据库

在 CF Dashboard → D1 创建 `key-split` 数据库，执行 `worker/schema.sql`。

### 4. 配置 Worker 环境变量

在 CF Dashboard → Workers → key-split-api → Settings → Variables and Secrets：

**Variables：**
| 名称 | 值 |
|------|-----|
| `ABDL_SPACE_API_BASE` | `https://api.abdl-space.top` |
| `ADMIN_USER_IDS` | 你的 ABDL Space 用户 ID |
| `FRONTEND_URL` | `https://key.api.abdl-space.top` |

**Secrets：**
| 名称 | 值 |
|------|-----|
| `ABDL_SPACE_OAUTH_CLIENT_ID` | OAuth 应用 Client ID |
| `ABDL_SPACE_OAUTH_CLIENT_SECRET` | OAuth 应用 Client Secret |
| `ENCRYPT_KEY` | 随机加密密钥 |

### 5. 绑定 D1 数据库

Worker → Settings → Bindings → Add → D1 Database → 选 `key-split`

### 6. 配置前端环境变量

在 CF Dashboard → Pages → key-split-admin → Settings → Environment variables：

| 名称 | 值 |
|------|-----|
| `VITE_API_BASE` | `https://api.abdl-space.top`（或留空同域） |
| `VITE_OAUTH_CLIENT_ID` | OAuth 应用 Client ID |

### 7. 推送代码

```bash
git push origin main
```

GitHub Actions 自动部署 Worker + Pages。

### 8. 绑定域名

- Worker：Settings → Triggers → Routes → `api.abdl-space.top/v1/*`
- Pages：Custom domains → `key.api.abdl-space.top`

## 使用

```python
import openai

client = openai.OpenAI(
    api_key=***
    base_url="https://api.abdl-space.top/v1"
)

resp = client.chat.completions.create(
    model="deepseek-chat",
    messages=[{"role": "user", "content": "Hello!"}]
)
```
