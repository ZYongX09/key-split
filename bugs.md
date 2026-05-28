---

### Key Split 全面排查

| Bug ID | 文件路径 | 描述 | 严重度 |
|--------|----------|------|--------|
| BUG-001 | worker/src/index.ts | 404 路由返回 `status: 401`（Unauthorized）而非 `404`（Not Found），语义错误，误导客户端 | P1 |
| BUG-002 | worker/src/index.ts | CORS 配置当 `origin` 为空时回退为 `*`，但同时设置了 `Access-Control-Allow-Credentials: true`。浏览器规范禁止 `*` 与 credentials 组合使用，导致带 Cookie 的跨域请求被浏览器拒绝 | P0 |
| BUG-003 | worker/src/index.ts `handleOAuthCallback` | OAuth 回调不验证 `state` 参数，存在 CSRF 攻击风险——攻击者可构造恶意 callback URL 劫持用户会话 | P0 |
| BUG-004 | worker/src/crypto.ts `encrypt` | `btoa(String.fromCharCode(...combined))` 对 `combined` 数组做参数展开，当密文较大时（>~100KB）会因超过 JS 引擎最大调用栈而抛出 `RangeError` | P1 |
| BUG-005 | worker/src/crypto.ts | PBKDF2 使用硬编码盐值 `'key-split-salt'`，所有部署实例共享相同盐值，降低了密钥派生的安全强度 | P2 |
| BUG-006 | worker/wrangler.toml | `ABDL_SPACE_OAUTH_CLIENT_SECRET` 和 `ENCRYPT_KEY` 以明文定义在 `[vars]` 中，提交到 Git 即泄露密钥。应使用 `wrangler secret put` 管理 | P0 |
| BUG-007 | frontend/src/lib/api.js | 401 响应时跳转 `/login`，但前端路由不存在 `/login` 路径（`Layout` 在未登录时渲染内联 `<Login />`），导致跳转后用户看到空白页 | P1 |
| BUG-008 | worker/src/proxy.ts | 响应构建时只保留 `Content-Type`，丢弃了上游响应的其他 HTTP 头（如 `x-request-id`、`x-ratelimit-*`、`openai-*` 等），客户端无法获取限流和追踪信息 | P2 |
| BUG-009 | worker/src/api.ts `getUsageStats` | `days` 参数仅做 `parseInt` 无上界校验，恶意请求可传入极大值（如 `999999`），导致 SQL 查询扫描大量数据，D1 性能问题 | P2 |
| BUG-010 | worker/src/api.ts `createSubKey` | `quota_tokens` 后端未校验范围，前端也允许负数输入（`parseInt(e.target.value) || -1`），可创建 `quota_tokens = -999` 等无意义值 | P2 |
| BUG-011 | frontend/src/pages/Channels.jsx | 渠道表单未校验 `base_url` 是否为合法 URL、`name` 是否为空。用户可提交空表单或无效 URL，后端存储后代理请求将失败 | P2 |
| BUG-012 | frontend/src/App.jsx `Callback` | OAuth 回调中 `catch(() => navigate('/'))` 吞掉所有错误，用户登录失败时无任何提示，直接跳回首页 | P2 |
| BUG-013 | frontend/src/pages/Keys.jsx | 创建子 Key 表单缺少渠道多选组件，`form` 中无 `channel_ids` 字段，所有新建子 Key 的 `channel_ids` 始终为 `[]`（全部渠道可用），无法限制子 Key 的渠道范围 | P2 |
| BUG-014 | worker/src/index.ts | 路由匹配中 `/api/channels/\d+/test` 使用 `path.split('/')[3]` 提取 ID，而其他路由使用 `path.split('/').pop()!`，风格不一致，维护时容易引入错误 | P3 |
| BUG-015 | worker/src/index.ts | `testChannel` 路由必须排在 `updateChannel`/`deleteChannel` 之后定义，否则 `path.match(/^\/api\/channels\/\d+$/)` 会先匹配。当前代码顺序正确但缺少防御性注释 | P3 |
| BUG-016 | worker/src/proxy.ts | 重试逻辑中首次 `pickChannel` 与后续重试查询是两次独立 DB 查询，存在极低概率的竞态条件（渠道在两次查询间被禁用/删除） | P3 |
| BUG-017 | frontend/src/pages/Dashboard.jsx | `days` 切换按钮无 loading 状态，切换后表格短暂显示旧数据直到新请求完成，用户体验不佳 | P3 |
| BUG-018 | worker/schema.sql | `sub_keys` 表 `quota_tokens INTEGER DEFAULT -1` 行内注释 `-1=无限` 格式与 SQL 注释符 `--` 混淆，可读性差 | P3 |
| BUG-019 | worker/src/api.ts `updateSubKey` / `updateChannel` | PUT 更新接口不检查目标记录是否存在，更新不存在的 ID 时静默返回 `{ ok: true }`，无法区分"更新成功"和"记录不存在" | P2 |

**统计：** 共发现 19 个 Bug — P0: 3 | P1: 3 | P2: 8 | P3: 5
