# 21 — T3 Code Server 能力与 Obsidian 包装可行方案

- 日期：2026-12-20 · 角色：T3 server 能力研究员（只读） · 分支：`feat/autonomous-dev` · 未改源码/测试/配置，未 commit/push，未触碰真实 Vault；未执行 `t3 up/connect/service install/auth pairing create/doctor/update` 等会改状态或触网命令。
- 证据等级：**[亲自验证]** 本机命令/端点实测；**[源码确认]** 上游源码 @commit；**[文档描述]** 官方文档；**[推测]** 未验证推断。

**关键结论（4 条）**
- T3 Code 是 MIT 开源、协议 v2 的 HTTP+WebSocket 服务器；配对码/会话/scope/wsTicket 是通用机制，Obsidian 插件可继续复用（[源码 S5][S1]）。但官方没有第三方 UI 客户端兼容承诺、无公开 SDK（`@t3tools/contracts` 为 private），nightly 可能改变客户端可见行为（[源码 S5][S7]）。
- 本机 `0.1.18-nightly.20261219.6491` 提供 `sessionKeyPairing`、`accessTokenRenewal`、`protocol 2` 等 101 项能力；官方远程路径是 `t3 up/serve`（LAN/Tailscale）+ `t3 pair` 或后台服务，T3 Connect 是 Clerk+relay 的一等云功能，不建议第三方插件嵌入（[亲自验证 S8][源码 S5][文档 S3]）。
- 推荐方案 A：保留 loopback 默认，新增“显式远程模式”——HTTPS/WSS + 配对码/配对 URL、`/oauth/token` 窄 scope 交换、`wsTicket`、显式 `projectId`，并明确“Agent 只能读写主机文件系统；本地 Vault 仅通过 Context Pack 文本与本地 `t3c-edit` 审批交互”。
- 先做低成本双机/Tailscale master spike（R1），再做远程连接 MVP（R4）；DPoP 续期（R5）作为远程令牌硬化；T3 Connect 原生接入不立项。

## 来源（访问日期均为 2026-12-20）
- **S1 上游仓库**：https://github.com/pingdotgg/t3code，`main` @ `5a7fa2fb0bced33260981008f58d6882847f3cd4`（2026-12-20T04:50:35Z，MIT，`private:false`）。
- **S2 内部文档**（同 S1 commit）：`docs/internals/04_environment-auth.md`、`05_remote.md`、`06_t3-connect.md`、`01_architecture.md`、`09_connection-runtime.md`、`docs/operations/02_connect-setup.md`。
- **S3 官方站点**：https://t3.codes/docs/remote-access 、https://t3.codes/docs/cli（实时抓取，与 S1 `docs/user/remote-access.md`、`cli.md` 一致）。
- **S4 用户文档**（同 S1 commit）：`docs/user/{outside-agents,custom-frontends,background-service,t3-connect-troubleshooting,diagnostics}.md`。
- **S5 上游源码**（同 S1 commit）：`apps/server/src/auth/{http,EnvironmentAuth,PairingGrantStore,SessionStore,dpop,EnvironmentAuthPolicy}.ts`、`apps/server/src/{startupAccess,cli/pair,cli/up,cli/serverFlags,httpCors,serverRuntimeState,cloud/alwaysOn,cloud/ConnectReachability}.ts`、`apps/server/src/auth/RpcAuthorization.ts`、`packages/contracts/src/{auth,environment,environmentHttp}.ts`、`packages/client-runtime/src/{authorization/remote,authorization/service,connection/onboarding,connection/compatibility}.ts`、`packages/shared/src/{remote,hostClassification,dpopCommon}.ts`、`SECURITY.md`。
- **S6 Releases**：https://github.com/pingdotgg/t3code/releases（最新稳定 `v0.1.17` 2026-12-19T03:06Z；最新 nightly `v0.1.18-nightly.20261220.6504`；本机 6491 对应 tag `v0.1.18-nightly.20261219.6491` = `fcd16695803e`）。
- **S7 Issues**：https://github.com/pingdotgg/t3code/issues/53591（第三方客户端读 descriptor 配对）、https://github.com/pingdotgg/t3code/issues/47523（非 T3 客户端受 nightly 行为变化影响）。
- **S8 本机实测**：`t3.cmd --version/--help/status --json/mcp url --json`（homes `%USERPROFILE%\.t3`，0.1.18-nightly.20261219.6491）；`127.0.0.1:3773/.well-known/t3/environment`、`/api/auth/session` 只读 GET；`server-runtime.json` 仅列字段名；`main.js` 274,338 B。
- **S9 本机插件源码**：`src/t3/{discovery,auth,rpc-backend,backend-manager,connection,workspace}.ts`、`src/settings-tab.ts`、`src/settings.ts`、`manifest.json`、`README.md`、`docs/autonomous-dev/{BACKLOG,DECISIONS}.md`。

## 1. 范围与方法
只读复核：本机 CLI 读只读 help/status；读本机 T3 运行时与 descriptor；用 `gh api`/`gh issue view`/`curl` 读取上游仓库 `main`（5a7fa2f）、官方文档、Release 与公开 Issue；未在远端或本机执行写入/配对/安装/更新命令。未验证项集中在 §8。

## 2. 本机 CLI / 服务 / 运行时事实
| 项 | 结果 | 证据 |
| --- | --- | --- |
| 版本与来源 | 本机 `0.1.18-nightly.20261219.6491`（release tag = `fcd16695803e`）；上游最新稳定 `v0.1.17`，最新 nightly `...20261220.6504`；`main` 比本机新约 1 天 | [亲自验证 S6,S8] |
| CLI 能力面 | `serve/up/connect/pair/auth/environment/mcp/service/status/install/uninstall/update/doctor/policy/triage` 等；`t3 pair` 默认 `--ttl 5m`、`--scope` 可重复、`--tailscale`；`t3 auth session issue` 支持 `--scope/--ttl/--json/--token-only`；`t3 mcp url --json` 存在 | [亲自验证 S8] |
| 本机状态 | `t3 status --json`：`service.installed=false`（supported=true）；`connect.enabled=true, revoked=false`；`lan.enabled=false, hostOverride=null`；`~/.t3/service.env` 不存在 | [亲自验证 S8] |
| 本机 server 形态 | `/api/auth/session` 未认证返回 `auth.policy="desktop-managed-local"`、`bootstrapMethods=["desktop-bootstrap"]`、`sessionMethods=["browser-session-cookie","bearer-access-token","dpop-access-token"]`、`serverUpdateScope="environment:maintain"`。`desktop-bootstrap` 只是公告值，一次性码实际可用（#53591） | [亲自验证 S8][源码 S5][S7] |
| 环境 descriptor | `environmentId`(string)、`label`、`platform{os:windows,arch:x64}`、`serverVersion=0.1.18-nightly.20261219.6491`、`orchestrationProtocolVersion=2`、`databaseMigration=168`、`alwaysOn=true`、`capabilities` 101 项（含 `sessionKeyPairing`、`accessTokenRenewal`、`connectionProbe`、`sideChats`、`wsAckWindow=4`、`shellOlderSettled`、`threadStop`、`modelCatalogRefresh` 均为真/4） | [亲自验证 S8] |
| 运行时文件 | Windows 位置 `%USERPROFILE%\.t3\userdata\server-runtime.json`（或 `$T3CODE_HOME/userdata/`）；本机字段：`version, pid, host, port, origin, startedAt, serverVersion, managedPolicy(null), connectTunnel{pid,hostname,unreachable}, ownerId`；**无任何 token/secret 字段**。`serviceManaged` 未出现（非后台服务管理，由 desktop-managed 服务产生） | [亲自验证 S8][源码 S5 serverRuntimeState.ts] |
| MCP 端点 | `t3 mcp url --json` 返回 `{"url":"https://<relay 分配主机>.t3coderelay.com/mcp","connect":true}`（T3 Connect 隧道 HTTPS 地址；不打印完整主机） | [亲自验证 S8] |
| 插件包体 | `manifest.json`：`isDesktopOnly:true`、`minAppVersion:1.7.2`、v0.3.2；`main.js` 研究时 274,338 B，第 2 轮修复后 274,387 B，288 KiB 门禁余量 20,525 B（约 20.0 KiB） | [亲自验证 S8][S9] |

## 3. 上游 server / remote / Connect 能力
### 3.1 HTTP / WS 接口（协议 v2）
- 发现与鉴权：`GET /.well-known/t3/environment`（descriptor，无鉴权）；`GET /api/auth/session`（返回 `authenticated/auth.policy/scopes/permissions/expiresAt`）；`POST /oauth/token`（RFC 8693 token exchange）；`POST /api/auth/websocket-ticket[/:use]`（`use=rpc` 等）；`POST /api/auth/browser-session`；`/api/auth/clients/revoke*`、`pairing-token`、`pairing-links/revoke`、`connect-devices/approve|revoke` [源码 S5 environmentHttp.ts:624-708, http.ts:389-560]。
- 业务 HTTP v2：`/api/orchestration/shell`、`/api/orchestration/threads/:id[/transcript|bounded|history]`、`/api/projects[/mutate]` 等；WebSocket `GET /ws?orchestrationProtocol=2&wsTicket=...`（Effect RPC，命令 `thread.create`/`message.dispatch`/... 与订阅）（[源码 S5][S9 rpc-backend.ts:236-262,1005-1055][亲自验证 S8 本机插件在用]）。
- `/mcp` 是面向外部 Agent 的 OAuth MCP 网关（PKCE、`/.well-known/oauth-protected-resource/mcp`、`/oauth/mcp/*`）；`mcp-client` 会话只能访问 `/mcp`，其他 HTTP/WS 路由拒绝（[源码 S5 environmentHttp.ts:717-765][文档 S2 04_environment-auth.md]）。
- CORS：环境 API 使用 `access-control-allow-origin: *`（无凭证），允许 `authorization`、`dpop`、`content-type`、`x-t3-orchestration-protocol` 等头；cookie 会话仅接受同源/受信 origin；`/mcp` 拒绝浏览器 Origin（[源码 S5 httpCors.ts, http.ts:630-670][源码 S5 SECURITY.md]）。
- 协议兼容：客户端与服务端按 `orchestrationProtocolVersion===2` 精确匹配，否则阻断；更新能力靠 descriptor `capabilities` 协商（[源码 S5 compatibility.ts][文档 S2 05_remote.md]）。

### 3.2 配对 / 令牌 / scope（第三方客户端可复用的核心）
- 一次性配对码：12 位、字符集 `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`，默认 TTL **5 分钟**、单次使用；`t3 pair` 打印二维码 + 配对 URL `https://<host>/pair#token=<code>` + App link `t3code://pair?pairingUrl=...`；`t3 auth pairing create` 可 `--scope/--ttl/--base-url`（[源码 S5 auth.ts:293-294, PairingGrantStore.ts:326,469-499, cli/pair.ts, shared/remote.ts][亲自验证 S8 help]）。
- 兑换：`POST /oauth/token`，`grant_type=urn:ietf:params:oauth:grant-type:token-exchange`，`subject_token=<code>`，`subject_token_type=urn:t3:params:oauth:token-type:environment-bootstrap`，`requested_token_type=urn:ietf:params:oauth:token-type:access_token`，可选 `scope`（空格分隔）。**只能收窄、不能放大**；请求 scope 为空/全被过滤会失败（[源码 S5 EnvironmentAuth.ts:1140-1235, auth/http.ts:389-478]）。
- 结果两种：
  1. **Bearer**（不附 DPoP proof）：`token_type:"Bearer"`，会话默认 TTL **30 天**，无自助续期（固定到期需重配）[源码 S5 EnvironmentAuth.ts:1201-1225, SessionStore.ts:492]。
  2. **DPoP**（附 `DPoP` header proof）：`token_type:"DPoP"`，access token TTL **1 小时**、会话续期窗 **30 天**；续期仍调 `POST /oauth/token`，`subject_token_type=access_token`、不带 `scope`、附新 DPoP proof；`/api/auth/websocket-ticket/rpc` 也要 `Authorization: DPoP <token>` + `DPoP` 头，WS 升级带 `?wsTicket=...&dpop=<proof>`。官方客户端在 descriptor 声明 `accessTokenRenewal` 且能签名时优先走 DPoP，否则回退 Bearer（[源码 S5 EnvironmentAuth.ts:97-98,1198-1235, client-runtime/onboarding.ts:150-235, authorization/remote.ts:120-380]）。
  - DPoP = RFC 9449：ES256 P-256、header `dpop+jwt`、claims `htm/htu(去 query/hash)/jti/iat/ath`；服务端以 `thumbprint:jti` 防重放；未见 nonce 要求（[源码 S5 dpop.ts, dpopProof.ts, dpopCommon.ts]）。
- WebSocket ticket：`/api/auth/websocket-ticket/rpc`（旧服务端 404 时回退 `/api/auth/websocket-ticket`），ticket TTL **5 分钟**；Bearer ticket 直接升级，DPoP ticket 绑定 key 且需 `dpop` query [源码 S5 SessionStore.ts:493, EnvironmentAuth.ts:1598-1677]。
- Scope：18 个环境 scope（`t3 pair --scope` 可授 17 个，内部 `review:write` 不可授：`orchestration:read/operate`、`settings:write`、`providers:manage`、`environment:maintain`、`preview:operate`、`diagnostics:read`、`terminal:read/operate`、`source-control:write`、`filesystem:read/write`、`access:read/write`、`relay:read/write/configure`）。`t3 pair`/`t3 auth session issue` 默认给 `AuthStandardClientScopes`（含 terminal:operate、access:write、filesystem:write 等广义权限）；默认 grant 含 `access:write`，可再签发配对码（[源码 S5 contracts/auth.ts:31-179][亲自验证 S8 help]）。本机插件只请求 `orchestration:read orchestration:operate`，兑换时会把 12 位码的广义授权收窄到这两项（[源码 S9 auth.ts:9,261-268]）。
- 安全模型：拿到全量 scope 会话≈服务器 OS 用户 shell；`filesystem:read` 覆盖服务器账户可读的所有路径；`orchestration:operate` 可启动 full-access agent；`providers:manage` 保护 secret 引用；WebSocket 握手本身不授予方法权限，每个 RPC 单独校验 scope（[源码 S5 SECURITY.md, RpcAuthorization.ts][文档 S2 04]）。

### 3.3 远程访问模式与后台服务
| 模式 | 工作方式 | 客户端要求/边界 | 证据 |
| --- | --- | --- | --- |
| 本机 loopback（默认） | 仅 127.0.0.1/localhost/[::1]；desktop 关闭最后窗口即停本地服务 | 无 TLS；可走 `t3 auth session issue`（本机 CLI 短期 session）或配对码 | [文档 S3,S4][源码 S5][亲自验证 S8] |
| LAN / tailnet（`--lan` 或 `T3CODE_LAN=true`） | 监听局域网/尾网接口；`t3 up --lan` 写入 `service.env` 并装后台服务；`t3 serve --lan` 前台 | 明文 HTTP；**配对码是唯一锁**；`t3 serve` 对非回环 HTTP 打印“任何同网段的人可读 token 并控制该机器”的警告；路由器/防火墙需可达 | [亲自验证 S8 help][文档 S3,S4][源码 S5 startupAccess.ts:275-282] |
| Tailscale Serve（`--tailscale-serve` / `t3 pair --tailscale`） | `tailscale serve --https=<port>` 映射本地 HTTP；MagicDNS+HTTPS 证书由 Tailscale 提供；映射跨重启存在 | 客户端用 `https://<host>.<tailnet>.ts.net` + 配对 URL；`t3 pair --tailscale` 在 managed policy 禁止远程客户端时拒绝；iOS/Android/浏览器需信任系统 CA | [源码 S5 cli/pair.ts:173-215,379-480][文档 S3][亲自验证 S8 help] |
| T3 Connect | Clerk 账号 + relay（Cloudflare Worker）+ 主机 `cloudflared` 隧道，暴露到 `https://<relay 分配主机>.t3coderelay.com`；relay 不出现在 HTTP/WS 数据路径；设备审批码 10 分钟有效；免费 3 台主机（Pro 10 / Premier 100） | 官方 desktop/web/mobile/CLI 登录 T3 账号；relay mint 的 DPoP-bound bootstrap credential 在环境端兑换；OAuth 重定向 URI 为官方 `t3code://app`、`http://127.0.0.1:34338/callback`；**无第三方客户端接入文档/客户端注册**；主机需保持在线 | [文档 S2 06][文档 S3,S4][源码 S5 cloud/ConnectReachability.ts, authorization/service.ts:371-457] |
| 后台服务 | `t3 service install/status/restart/uninstall`；`t3 up` 同时选择远程路由并装服务。Windows：计划任务 `t3code-<domain>-<user>`，登录态常驻、退自动重启，锁屏可用/注销不可；Linux systemd user+linger；macOS LaunchAgent 登录启动 | 不需要打开桌面端；`service.env` 保存 `T3CODE_LAN/T3CODE_HOST` 等；`t3 status --json` 只读状态 | [文档 S4 background-service.md][源码 S5 cli/up.ts][亲自验证 S8] |
| `alwaysOn` 含义 | 由服务器自身 uptime（近 3 天中 ≥2 天每 5 分钟槽位在线 ≥264/288≈22h）推断；未满 2 天为 undefined；用于官方客户端跳过“常离线机器” | **不等于**“已安装后台服务”或“已开启远程”；本机 `alwaysOn=true` 但 `service.installed=false` 即例证 | [源码 S5 cloud/alwaysOn.ts, contracts/environment.ts:283-291][亲自验证 S8] |

## 4. 第三方客户端接入路径与限制
官方生态：桌面/Web（`app.t3.codes`）/iOS/Android 都通过同一环境协议连接（T3 Connect 或配对链接 + 可选的 route 自动学习），但公开文档只覆盖 remote access、outside-agents（MCP）与 CLI，**没有第三方 UI 客户端接入文档或 SDK**。
| 路径 | 是否官方支持第三方 | 能力/限制 | 证据 |
| --- | --- | --- | --- |
| HTTP+WS 协议 v2（本插件现路径） | 事实上可用，**非公开契约** | 官方架构称 contracts 是“independently versioned clients and servers”的 typed wire boundary；但 contracts 包 `private:true`，无发布 SDK/兼容承诺，能力靠 `capabilities` 协商。Issue #53591 提到第三方（终端）客户端读 descriptor 配对；#47523 显示 nightly 变更会改变非 T3 客户端可见行为。本插件 0.1.18-nightly 实测可用 | [源码 S5][文档 S2 01_architecture.md][S7][亲自验证 S8] |
| 外部 Agent 走 `/mcp` | **官方支持**（outside agents） | OAuth PKCE（`https://` 或 `localhost` 才能完成 OAuth）；用 T3 Connect 账号、已授权浏览器或一次性配对码批准；权限为只读 / Supervised→Full access；登录 30 天；工具面偏 Agent（`t3_thread_launch/wait/read`、事件 webhook 等），不是 UI 级事件流/审批卡替代；`t3 mcp url [--json]` 获取 URL；云端助手要求主机启用 T3 Connect | [文档 S4 outside-agents.md][源码 S5 environmentHttp.ts:717-765][亲自验证 S8] |
| `t3 thread` host scripts | 官方支持（本机） | `t3 thread start/send/show/configure/list`，仅能在服务器所在机器通过本地 runtime state 调用，不支持远程；本插件 CLI 降级即用它 | [文档 S4 outside-agents.md][亲自验证 S8][源码 S9] |
| Desktop custom frontend | 官方支持（桌面应用内） | 仅 T3 desktop 的“View → Use Custom Frontend…”加载自有 web 构建/Vite dev server；面向 T3 自身 fork/开发，不是外部 Obsidian 客户端协议 | [文档 S4 custom-frontends.md] |
| Guest links | 官方支持（受限） | 单线程只读分享给浏览器访客，需 T3 Connect 在线；HMAC token 只能读该线程并提议消息，不接受 RPC/WS/MCP | [文档 S2 04][源码 S5 environmentHttp.ts] |
| T3 Connect 原生接入 | **未公开给第三方** | 需 Clerk 云身份、relay 内部 API（mint/recovery/health）、DPoP key、设备审批；官方 OAuth client 重定向白名单（`t3code://app`、`http://127.0.0.1:34338/callback`）未对插件开放；把 T3 账号登录嵌进 Obsidian 会扩大凭据面、增加云依赖与包体 | [文档 S2 06_t3-connect.md / 02_connect-setup.md][源码 S5 authorization/service.ts:371-457；§3.3] |

## 5. 对 Obsidian 的包装方案与差距（方案 A / B 对比）
| 维度 | **方案 A（推荐）：显式远程配对（LAN/Tailscale HTTPS），loopback 保持现状** | **方案 B（不推荐）：把插件做成 T3 Connect 原生客户端** |
| --- | --- | --- |
| 连接方式 | 用户在设置填 `https://` 远程 origin（或直接粘贴 `t3 pair`/`t3 pair --tailscale` 的配对 URL、`t3code://pair?pairingUrl=...` 或 12 位码）；先探测 descriptor 校验 environmentId，再 `POST /oauth/token` 收窄 scope 兑换；WS 走 `wss://.../ws?wsTicket=...` | 插件内嵌 Clerk 登录 → 调 relay `connectEnvironment` 取 DPoP-bound bootstrap → 环境端 DPoP 兑换；需实现设备审批码 UI、DPoP ES256、relay 证书/错误码 |
| 主机准备 | 单机：保持现状（桌面端运行本地服务，或 `t3 service install` 后台常驻）。跨机常驻：`t3 up --lan`（同时开 LAN 并装后台服务）或 Tailscale（桌面设置开启，或 `t3 pair --tailscale`/`t3 serve --tailscale-serve`），再 `t3 pair`/`t3 pair --tailscale` 出示配对 URL/码 | 主机必须 `t3 connect` 登录 T3 账号并常开隧道；受免费 3 台主机限制 |
| 安全 | 复用环境自有鉴权；非回环强制 HTTPS/WSS（禁明文 HTTP 降级）、environmentId 固定、scope 最小化、token 仅内存、redirect 禁止、可加 DPoP 1h 短时令牌 | 依赖 T3 relay 信任假设（Clerk 会话/JWT、relay 签名密钥、Cloudflare 隧道）；第三方插件需保存/刷新 Clerk 会话，凭据暴露面更大 |
| 实现量/包体 | 改造 origin 校验、URL 解析、远程鉴权与错误分类、projectId 绑定；无新依赖（DPoP 用 WebCrypto 可选）；预计增量数 KB～十余 KB，288 KiB 内可控 | 需引入或自写 Clerk/relay 协议客户端、DPoP、审批码；包体与维护量显著超出剩余约 20.1 KiB 预算，且上游无公开契约 |
| 上游稳定性 | 使用公开文档化端点与 `capabilities` 协商；风险是 nightly 协议漂移（[S7 #47523]） | relay/Clerk 内部协议无兼容承诺，变更即断；还可能违反官方客户端身份边界 |
| 用户价值 | 覆盖“同一局域网/尾网的台式机→另一台机器”“Vault 在本地、Agent 在主机”的场景；不要求 T3 账号 | 覆盖“跨广域网免组网”，但用户可直接用 T3 官方手机/桌面/Web 客户端配合 T3 Connect；插件重复实现收益低 |
| **结论** | **采纳**；Tailscale Serve HTTPS 为首选，LAN 明文仅显式高风险开关/警告；T3 Connect 用户引导到官方客户端，隧道 host+配对码作为 spike 可选项 [推测] | **否决**；用设置说明解释边界并记录 ADR |

**跨机取舍（必须向用户讲清）**：同机 loopback 时 T3 Agent 直接读写 Vault 目录，插件还能基于路径做重叠保护；跨机时插件仍可发 Context Pack 文本、消费流式回复/审批、并在本地审批 `t3c-edit` 写入，但 T3 Agent 的 read/write/shell 只能看到**主机**文件系统，无法直接读本机 Vault。若需 Agent 自主读写笔记，应把 T3 Server 与 Obsidian 放在同一台机器，或由用户自行在主机部署 Vault 同步副本（两份副本有冲突、隐私与边界判断风险，插件不替代同步）。

**插件现状差距清单（方案 A）**
1. **Origin 校验只允许回环**：`validateLoopbackOrigin` 与 `connection.ts` 的 `loopbackOrigin` 拒绝 `https://host`；`settings-tab.ts` 描述写“仅允许本机回环”，`serverUrl` 留空读 `server-runtime.json`；需支持 `https` 非回环 + 拒绝明文 `http` 非回环 + 禁 URL 内嵌用户名/密码（[S9 discovery.ts:34-48,233-261; connection.ts:3-11; settings-tab.ts:33-36]）。
2. **鉴权仅本机 CLI 签发**：`ensureSession` 调本机 `t3 auth session issue`（30m）并校验 `/api/auth/session`，401 时 `renewOnUnauthorized` 又回到本机 CLI；远程主机时绝不能调本机 CLI 或把本机 token 发给远程 origin。手动配对 `pairWithCode` 硬编码 `token_type==='Bearer'`、只请求两个 scope、不续期、只留内存；无 DPoP（[S9 auth.ts:188-301; rpc-backend.ts:180-226]）。
3. **远程发现与身份固定缺失**：目前只有回环探测/版本匹配；远程需 `https://` descriptor 探测、证书校验（不可绕过）、环境 `environmentId` 固定与切换告警、URL 重定向禁止、超时与错误分层（DNS/TLS/401/403/404/协议不匹配/配对码过期/已使用/环境已变）（[S9 discovery.ts:263-298; rpc-backend.ts:236-262]）。
4. **项目绑定跨机失效且可能泄露本机路径**：`resolveEffectiveProjectId` 用本地 `realpath(workspacePath)` 匹配服务端 `workspaceRoot`，远程主机路径必不相等 → 必须填 `projectId`；`refreshProviders` 把 `workspacePath` 作为 `cwd` 发送；远程不应发本机绝对 Vault 路径，也不应拿本机 `VaultSafetyGuard` 对远程 `workspaceRoot` 做重叠判断（结论不可靠）。远程模式应只读展示服务端 `workspaceRoot`（[S9 rpc-backend.ts:302-323,846-855,765-786,1001-1020; backend-manager.ts:150-170]）。
5. **CLI 降级/服务检测未区分模式**：远程失败会尝试本机 `t3 thread` CLI 降级，语义错误；`server-runtime.json` 的 `serviceManaged`/`connectTunnel` 未消费，无后台服务/T3 Connect/LAN 状态只读展示与引导（[S9 backend-manager.ts:150-238; discovery.ts 未读这些字段]）。
6. **文档与安全披露**：README/设置仍写“本地”；未披露配对 URL/码等同于密码、明文 LAN 风险、远程 Agent 文件系统边界、T3 Connect 仅官方客户端（`BL-048`/D-006 已按用户 2026-12-20 确认更新为方向 A：坚持 T3 Code 后端 + 适配层；远程连接的 README/设置披露待 R4 实施时同步）。
7. **测试**：需补远程 URL 校验、配对 URL/`t3code://pair` 解析、`environmentId` 不匹配、远程 401/403/404、禁止本机 CLI 签发、token 不落盘/脱敏、显式 projectId 匹配、DPoP（若上）单测与隔离夹具。

## 6. 安全建议
- **默认 loopback**；远程连接必须用户显式输入/粘贴并确认；非回环默认只收 `https://`/`wss://`，拒绝 `http://`（如提供 LAN 明文开关，必须默认关、显式 `-AllowInsecureLan` 类开关/提示 `t3 serve` 同款警告，且永不从 HTTPS 自动降级）[源码 S2 05_remote.md: “Routes are untrusted hints…never let a token paired over HTTPS downgrade to plain HTTP”]。
- **先验身份后发凭据**：兑换配对码/令牌前 GET descriptor 验 `environmentId`、`orchestrationProtocolVersion===2`；之后固定 `environmentId`，地址变化/重启换环境必须重新确认；`redirect:'error'`、限超时；不跟随重定向 [源码 S5 onboarding.ts:150-187]。
- **配对材料按密码处理**：配对 URL fragment/12 位码不写日志、不入库、不进错误信息；扩展 `redactSensitiveText` 覆盖 `dpop`、`wsTicket`、pairingUrl、`token`；`t3 pair` 后立即用、默认 5 分钟过期；建议用户 `t3 pair --scope orchestration:read --scope orchestration:operate`（即使默认码很宽，兑换时仍收窄到这两个 scope）。注意 `orchestration:operate` 可让 remote agent 以允许的模式执行，Vault 重叠保护依赖用户把项目默认模式设 `approval-required`（远程无法由插件核验）。
- **凭据仅内存**：Bearer 令牌 30 天绝对过期、DPoP 1h（30 天续期窗）；Obsidian 重启需重新配对/签发（现行为）；断开/切换服务器即清空并尽量 revoke（本机 CLI `t3 auth session revoke`；远程提示用户在主机 `t3 auth session list/revoke`）；不要把 token 写进 `data.json`/Vault/localStorage；不用 cookie，保持 `credentials:'omit'`。
- **传输与证书/重放**：依赖系统信任库（Tailscale HTTPS 有公共证书）；禁用自签名校验绕过；自签 CA 需用户先导入系统信任。CORS 通配符是有意设计（Bearer header 鉴权，SECURITY.md 明示），前提是插件不带 cookie——不用 cookie 会话可规避 CSRF；长时令牌只进 `Authorization` 头，WS 只带 5 分钟 `wsTicket`，DPoP 以 `jti` 防重放，且所有请求设超时与 `redirect:'error'`。
- **远程模式功能边界**：远程 Agent 的 shell/文件工具只作用于**主机文件系统**；插件本地 Vault 只通过发送的 Context Pack 文本（及用户确认后的提示词）暴露；`t3c-edit` 提案仍在本地 Diff 审批后写 Vault。必须显式警告：跨机时不要让用户误以为 Agent 能直接读本机笔记；不要向远程发送本机绝对路径或 `cwd`；不要把远程 `workspaceRoot` 当作本地路径做重叠检查。
- **服务管理边界**：插件只读检测（`t3 status --json`、runtime `serviceManaged/connectTunnel`、`manifest` 兼容版本）并给出可复制命令（`t3 up --lan`、`t3 service install`、`t3 pair`）与风险说明；**不自动执行** `t3 up/connect/service install/update`，不修改防火墙/Tailscale 配置。
- **T3 Connect**：不在插件内嵌 T3 账号登录或 Clerk/relay；说明 T3 Connect 流量经 Cloudflare 隧道且需 T3 账号，引导到官方客户端；如未来 spike 证实隧道 URL + 配对码可用，也只作为通用 HTTPS 地址输入并注明可能随重连变化 [推测]。

## 7. 建议 BACKLOG 任务（7 项评分；Priority = U×I×E×F / (D+M+R)，E∈[0,1]）
| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R1 | **双机/Tailscale 隔离 spike**：在 test-vault 夹具外，用第二台/尾网与 `t3 serve --lan`/`--tailscale-serve` 实测配对 URL、descriptor、`/oauth/token`、wss ticket、Obsidian 渲染层 HTTPS/WSS 与后台服务；另做“T3 Connect 隧道 host + `t3 pair` 码”只读可行性验证 | 4 | 4 | 0.85 | 5 | 2 | 1 | 1 | **17.00** | 低成本消除全部远程未知项；未实测前不写死架构 |
| R2 | **方向/ADR 与安全披露更新**：关闭 BL-048/D-006（确认 T3 backend + 适配层），写 ADR 记录方案 A/否决 B、跨机文件系统边界、配对码/明文 LAN/T3 Connect 安全说明与 README/设置文案 | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 低成本消除产品与文档歧义，为 R4 固定验收口径 |
| R3 | **只读状态检测与引导**：读 `t3 status --json` 与 `server-runtime.json` 的 `serviceManaged/connectTunnel`，在设置/侧栏显示“桌面服务/后台服务/未运行、Connect、LAN、alwaysOn 与 service 区别”，只给可复制命令，不代管安装/启动 | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **10.80** | 直接解决“后台常驻/无人值守”认知与排障；不触碰系统变更 |
| R4 | **远程连接 MVP（方案 A）**：显式 `https` origin/配对 URL/`t3code://pair`/码解析；先验 descriptor 与 `environmentId` 固定；`/oauth/token` 收窄 `orchestration:read orchestration:operate`；wss+wsTicket；远程禁本机 CLI 签发/CLI 降级；显式 `projectId`、禁发本机路径、跳过本机重叠假设；跨机限制提示；错误分类并入 BL-014 | 5 | 4 | 0.9 | 5 | 4 | 2 | 3 | **10.00** | 核心新能力；开发/风险高但价值与契合度最高，须按 R1 结果收敛 |
| R5 | **DPoP 配对/续期硬化**：WebCrypto P-256 内存密钥；支持 `token_type:"DPoP"`、1h token 自动续期（`subject_token_type=access_token` + `DPoP` proof）、DPoP ticket 与 WS `dpop` query；旧服务端/无 WebCrypto 回退 Bearer；仅远程/高风险时启用 | 3 | 3 | 0.9 | 4 | 3 | 2 | 2 | **4.63** | 安全硬化（短时令牌+可撤销），但 bearer 30 天在内存模式已可用，非首版阻塞 |
| R6 | **`t3 mcp url` 外部 Agent 引导（可选）**：设置页展示本机 MCP 端点与 outside-agent 说明（T3 Connect 开启时显示隧道 URL 来源），提示 OAuth/配对码批准与只读/权限范围 | 2 | 2 | 0.9 | 3 | 2 | 1 | 1 | **2.70** | 官方支持的外部 Agent 生态小入口，与本插件 RPC 主线弱相关 |
| — | **否决：原生 T3 Connect 客户端**（Clerk 登录、relay mint、设备审批 UI） | — | — | — | — | — | — | — | 不立项 | 无公开第三方契约、账号/包体/维护成本高，收益可由官方客户端覆盖 |

> 排序：R1 → R2 → R3/R4（主线）→ R5 → R6。R4 的 Priority 低于 R2/R3 是因为开发/风险分母大，不代表价值低；R4 应在 R1 通过后再进入实现排期。远程错误分类不单列分，作为 R4 验收项并入 BL-014。

## 8. 未验证问题
1. **远程链路未实机验证**：本机只有 desktop-managed-local 服务，未在第二台设备/尾网实测 `t3 pair --tailscale` 输出解析、Tailscale Serve wss 升级、Obsidian Electron 渲染层对 `https://*.ts.net` 的混合内容/CORS/证书表现；明文 LAN `http://` 在 Obsidian 渲染层是否被拦截未测。
2. **T3 Connect 隧道 host + 配对码**：推测可工作（隧道转发环境 loopback origin，鉴权仍由环境做主；`t3 mcp url` 已暴露隧道 URL），但未对隧道发起配对/兑换请求；重连/解绑后 hostname 是否变化、是否有额外 relay 限制待 spike 确认。
3. **DPoP 在插件内的可行性**：WebCrypto 非导出 P-256 key、`DPoP` header 预检（服务端已允许 `dpop` 头）、WS `dpop` proof 的 `htu` 归一化与 `ath` 计算未在 Obsidian 环境实测；需验证与 0.1.18 的 `accessTokenRenewal` 对齐。
4. **官方对第三方客户端兼容性的持续承诺**：文档无正式 SDK/API 稳定性声明；是否会在未来协议版本或 `bootstrapMethods` 收紧中影响第三方需持续观察 #53591/#47523 类 issue 与 Release Notes。
5. **后台服务细节**：未运行 `t3 service status`/`t3 service install`（避免改系统状态）；Windows 计划任务在锁屏/注销/多用户下的行为、`t3 status --json` 在服务模式下的完整字段只按文档与源码判断。
6. **稳定版 `v0.1.17` 兼容**：本机只验证 nightly 0.1.18-6491；稳定版是否同样带 `accessTokenRenewal/sessionKeyPairing` 及配对码流程未实测（descriptor 能力协商设计上兼容）。
7. **`alwaysOn` 与 `service` 的混淆风险**：本机 `alwaysOn=true` 且 `service.installed=false`，确认二者独立；官方客户端仅把它用于重试/负载均衡，插件不应把 `alwaysOn` 当作远程或后台服务可用信号。
8. **Obsidian 移动端**：`manifest.json` 为 `isDesktopOnly:true`，本轮不覆盖 Obsidian 手机端连接 T3；若未来扩展，需另评移动端网络/证书/后台限制。
