# Key Split 安全与质量审查报告

**审查时间**：2026-01-24
**审查范围**：worker/src/ (proxy.ts, crypto.ts, auth.ts, api.ts, index.ts) + frontend/src/ (App.jsx, api.js, pages/) + schema.sql

---

## 🔴 P0 — 严重（需立即修复）

### BUG-KS-001 | crypto.ts 硬编码 Salt

- **文件**：`worker/src/crypto.ts:17`
- **问题**：PBKDF2 salt 硬编码为 `'key-split-salt'`，所有渠道共享同一 salt
- **影响**：相同明文每次加密产生相同密文（密文模式泄露）。攻击者获取一个渠道明文后可离线破解所有其他渠道的真实 API Key
- **修复**：每次加密生成随机 salt，输出改为 `base64(salt || iv || ciphertext)`

---

### BUG-KS-002 | auth.ts 缺少 OAuth state 校验（CSRF）

- **文件**：`worker/src/auth.ts` + `frontend/src/App.jsx:42`
- **问题**：`/api/oauth/callback` 不校验 `state` 参数。OAuth 授权流程无 CSRF 保护
- **影响**：攻击者可构造恶意链接诱骗用户访问，完成账户绑定劫持
- **修复**：
  1. 登录时生成随机 `state` token，存入 `sessionStorage`
  2. 回调时校验 `state` 是否匹配
  3. `frontend/src/App.jsx:42` 修正：`window.location.href` 使用固定 `callback` 路径而非 `/callback` 相对路径

---

### BUG-KS-003 | proxy.ts 流式响应永远不记录用量

- **文件**：`worker/src/proxy.ts:97`
- **问题**：当 `isStream === true` 时，`handleStreamResponse` 仅在流结束且解析到 usage 时才调用 `recordUsage`。若上游关闭连接、或 usage chunk 丢失、或最终 chunk 解析失败，`recordUsage` 永远不会被调用，子 Key 额度永不扣减
- **影响**：用户可以无限使用 API 而不消耗额度
- **修复**：在非 5xx 响应时（即使无法提取 usage）也以 `total_tokens=0` 记录一条日志；或在非流式模式下记录一次

---

### BUG-KS-004 | index.ts CORS 默认全允许（生产风险）

- **文件**：`worker/src/index.ts:9`
- **问题**：`cors(origin)` 函数中 `origin || '*'` 当 `FRONTEND_URL` 未设置时默认 `*`，且 `Access-Control-Allow-Credentials: 'true'` 配合 `*` 会导致浏览器拒绝凭证
- **影响**：生产环境配置失误时，认证请求可能被拒绝或跨域泄露
- **修复**：若 `FRONTEND_URL` 未设置，应拒绝请求而非返回 `*`

---

## 🟠 P1 — 功能/安全（尽快修复）

### BUG-KS-005 | crypto.ts PBKDF2 迭代次数仅 100,000

- **文件**：`worker/src/crypto.ts:17`
- **问题**：100,000 次迭代，低于 OWASP 2023 建议的 600,000 次（PBKDF2-SHA256）
- **影响**：低熵 API Key（如短格式 token）可能被离线暴力破解
- **修复**：提升至 600,000，或改用 Argon2id（CF Workers 支持）

---

### BUG-KS-006 | proxy.ts 额度扣减非原子（竞态）

- **文件**：`worker/src/proxy.ts:28-34`
- **问题**：检查 `used_tokens >= quota_tokens` 与后续 `UPDATE ... SET used_tokens = used_tokens + ?` 之间无事务锁。N 个并发请求可同时通过检查，每个都不超限地执行
- **影响**：额度限制可被并发请求绕过多达 N 倍
- **修复**：改用 `UPDATE sub_keys SET used_tokens = used_tokens + ? WHERE id = ? AND (quota_tokens = -1 OR used_tokens + ? <= quota_tokens)`，用 Affected Rows 判断是否超限

---

### BUG-KS-007 | index.ts `/api/oauth/callback` 硬编码路径

- **文件**：`worker/src/index.ts:63`
- **问题**：`redirect_uri: ${env.FRONTEND_URL}/callback` 硬编码固定路径，与前端 `App.jsx` 路由不一定匹配
- **影响**：若前后端路径不一致，OAuth 回调失败静默，用户无法登录
- **修复**：OAuth 回调路径应统一为环境变量 `OAUTH_CALLBACK_PATH`

---

### BUG-KS-008 | api.ts updateSubKey/updateChannel 动态 SET 列名无校验

- **文件**：`worker/src/api.ts:72,44`
- **问题**：`sets.push('name = ?')` 等动态构建，无白名单校验。恶意字段名（如 `__proto__`）可能被序列化后传入
- **影响**：低风险（D1 参数化查询），但若 D1 行为与预期不符可能导致意外列更新
- **修复**：添加字段白名单 `const ALLOWED_KEYS = ['name', 'base_url', ...]`

---

## 🟡 P2 — 体验/改进（计划修复）

### BUG-KS-009 | proxy.ts pickChannel 首次选择后重试重复

- **文件**：`worker/src/proxy.ts:65-76`
- **问题**：第 0 次 attempt 使用已有 `channel`，但 attempt loop 重新调用 `pickChannel`（结果相同），代码逻辑冗余且易混淆
- **修复**：重写为更清晰的"先选一个，失败则循环重试"结构

---

### BUG-KS-010 | crypto.ts decrypt 失败静默返回 null

- **文件**：`worker/src/crypto.ts:42`
- **问题**：`decrypt` 失败时返回 `null`（被 `crypto.subtle.decrypt` 抛出异常后捕获），调用方无法区分"密钥错误"和"格式错误"
- **影响**：调试困难；上线后若加密密钥变更，所有渠道静默失效
- **修复**：`decrypt` 应抛出具体错误而非返回 `null`

---

### BUG-KS-011 | proxy.ts 流式响应 usage 解析脆弱

- **文件**：`worker/src/proxy.ts:83-93`
- **问题**：从流 buffer 末尾反向查找 `data: {...usage...}` chunk，逻辑脆弱：
  1. 若上游返回 `[DONE]` 后附 usage（不标准但可能），会漏解析
  2. `JSON.parse(line.slice(6))` 无错误处理，失败则静默
  3. SSE 解析不规范（应解析 `data:` 前缀行，而非直接 `split('\n')`）
- **影响**：流式响应用量可能丢失

---

### BUG-KS-012 | Logs.jsx XSS 风险

- **文件**：`frontend/src/pages/Logs.jsx:27`
- **问题**：`{l.model || '-'}` 和 `{l.channel_name}` 未转义直接插入 HTML。若上游 API 返回恶意 model 名称（e.g. `<img src=x onerror=alert(1)>`），会执行 XSS
- **影响**：存储型 XSS（通过日志面板触发）
- **修复**：React 默认不转义 dangerouslySetInnerHTML，但普通文本插值 `{l.model}` 由 React 转义。若使用 dangerouslySetInnerHTML 才危险

---

### BUG-KS-013 | api.ts getUsageStats days 参数无上限

- **文件**：`worker/src/api.ts:127`
- **问题**：`days` 可为任意大正数（如 999999），导致查询全量数据压垮 D1
- **修复**：限制 `Math.min(days, 365)` 或更大上限

---

### BUG-KS-014 | api.ts 无全局子 Key 额度上限

- **文件**：`worker/src/api.ts` + `schema.sql`
- **问题**：每个 sub-key 独立额度，用户创建多个 sub-key 可绕过总额度限制
- **影响**：用户可通过多 key 绕过一个 key 的额度限制

---

### BUG-KS-015 | schema.sql channels.api_key_enc 无唯一约束

- **文件**：`worker/schema.sql`
- **问题**：两个渠道可用相同 API Key（无 UNIQUE 约束），但硬编码 salt 使相同 Key 产生相同密文
- **影响**：重复 key 无法被发现；加密优势被削弱

---

## 🔵 P3 — 代码质量

| Bug | 问题 | 文件 |
|-----|------|------|
| BUG-KS-016 | `decrypt` 异常被 `crypto.ts` 吞掉，应向上传递 | crypto.ts |
| BUG-KS-017 | `pickChannel` 用 `Math.random()` 非密码学安全（低风险） | proxy.ts:113 |
| BUG-KS-018 | `handleStreamResponse` buffer 截断于内存，持续大响应会 OOM | proxy.ts |
| BUG-KS-019 | 子 Key 创建后密钥明文显示一次后即消失，用户可能未保存 | Keys.jsx |
| BUG-KS-020 | `frontend/src/App.jsx:42` 登录跳转 URL 可能被截持（无 state） | App.jsx |

---

## ✅ 安全实现确认

- **SQL 注入防护**：全部使用 D1 参数化查询（`.bind()`），✅ 无注入风险
- **API Key 存储**：真实 Key 加密后存 D1，✅ 非明文
- **权限控制**：`requireAuth` / `requireAdmin` 正确实施，✅ 无越权
- **CORS 凭证**：正确使用 `credentials: 'include'`，✅
- **前端 XSS**：React 默认转义，✅ 无明显 XSS（除 Logs.jsx model name）
- **JWT/AES**：使用 `crypto.subtle`（CF Workers 兼容），✅
- **CSPRNG**：`generateSubKey` 使用 `crypto.getRandomValues`，✅

---

## 优先级排序

```
P0 — 立即修复
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
#1 BUG-KS-001   硬编码 salt → 每次随机 salt
#2 BUG-KS-002   OAuth state CSRF → 添加 state 校验
#3 BUG-KS-003   流式响应不记录用量 → 无论如何都记录
#4 BUG-KS-004   CORS 默认全允许 → 拒绝无 FRONTEND_URL

P1 — 尽快修复
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
#5 BUG-KS-005   PBKDF2 100000 → 600000
#6 BUG-KS-006   额度竞态 → 原子 UPDATE WHERE
#7 BUG-KS-007   callback 硬编码路径 → 环境变量
#8 BUG-KS-008   动态 SET 白名单 → 列名字段白名单

P2 — 计划修复
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
#9  BUG-KS-009   pickChannel 重写
#10 BUG-KS-011   流式 usage 解析健壮化
#11 BUG-KS-013   days 上限
#12 BUG-KS-014   全局额度上限
#13 BUG-KS-015   api_key_enc UNIQUE 约束
```

---

## 总结

**总计**：15 个 Bug（🔴4, 🟠4, 🟡6, 🔵1）
**最严重**：硬编码 salt（BUG-KS-001）+ OAuth CSRF（BUG-KS-002）+ 流式不记录用量（BUG-KS-003）
**无 SQL 注入**：全部使用参数化查询 ✅
**权限控制正确**：requireAuth/requireAdmin 实施正确 ✅
**建议**：优先修复 P0/P1，上线前必须解决 BUG-KS-001/002/003