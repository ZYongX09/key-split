# Key Split

API Key 代理与 Token 用量统计系统。通过 Cloudflare Pages + Worker + D1 一键部署。

## 功能

- 🔑 生成多个子 API Key，分享给他人使用而不暴露真实 Key
- 📊 按子 Key / 模型 / 时间维度统计 Token 用量
- 🔗 支持多渠道（多个上游 API 服务商）
- 🔒 真实 Key AES-GCM 加密存储
- 🚀 Cloudflare 全家桶，免费部署

## 部署

### 1. 创建 D1 数据库

```bash
cd worker
wrangler d1 create key-split
# 将输出的 database_id 填入 wrangler.toml
wrangler d1 execute key-split --file=./schema.sql
```

### 2. 配置环境变量

编辑 `worker/wrangler.toml`：

```toml
[vars]
ABDL_SPACE_OAUTH_CLIENT_ID = "你的 OAuth Client ID"
ABDL_SPACE_OAUTH_CLIENT_SECRET = "你的 OAuth Client Secret"
ABDL_SPACE_API_BASE = "https://api.abdl-space.top"
ENCRYPT_KEY = "一个随机密钥用于加密 API Key"
ADMIN_USER_IDS = "你的 ABDL Space 用户 ID"
FRONTEND_URL = "https://your-pages-domain.pages.dev"
```

### 3. 部署 Worker

```bash
cd worker
npm install
npm run deploy
```

### 4. 部署前端

```bash
cd frontend
npm install
# 创建 .env 文件
echo "VITE_API_BASE=https://your-worker.workers.dev" > .env
echo "VITE_OAUTH_CLIENT_ID=你的OAuth Client ID" >> .env
npm run build
# 将 dist 目录部署到 Cloudflare Pages
```

## 使用

1. 访问前端页面，通过 ABDL Space OAuth 登录
2. 在「渠道管理」中添加上游 API（如 OpenAI、DeepSeek）
3. 在「子 Key 管理」中创建子 Key
4. 使用子 Key 调用 API：

```python
import openai

client = openai.OpenAI(
    api_key="sk-你的子Key",
    base_url="https://your-worker.workers.dev/v1"
)

response = client.chat.completions.create(
    model="gpt-4",
    messages=[{"role": "user", "content": "Hello!"}]
)
```

## 技术栈

- **前端**: React 18 + Vite + React Router
- **后端**: Cloudflare Worker (TypeScript)
- **数据库**: Cloudflare D1 (SQLite)
- **认证**: ABDL Space OAuth 2.0
- **加密**: AES-GCM (Web Crypto API)
