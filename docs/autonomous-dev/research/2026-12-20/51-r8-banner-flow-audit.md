# 51 — R8 横幅状态流与配置类错误审计（BL-004 设计依据）

- 角色/日期：`r8-banner-flow-auditor`（只写本报告；未改源码/测试/配置，未运行应用或测试套件）；2026-12-20；分支 `feat/autonomous-dev`，HEAD `6212f80`。
- 范围：`src/ui/sidebar-model.ts`、`src/ui/ObsidianT3CodeView.ts`、`src/t3/{backend-manager,discovery,remote,auth,rpc-backend,cli,cli-backend,rpc,vault-guard,connection,workspace}.ts`、`src/settings-tab.ts`、`src/main.ts`、`src/skills/install.ts`、`styles.css` 与相关测试；对照 `BACKLOG.md:26`（BL-004）与 `05-ux-accessibility-audit.md:20-23`（F2）。
- 方法：逐行静态追踪；Python 3.11（`-I`）只读扫描 `src/**/*.ts`（38 文件）中的 284 条消息类字符串字面量，对候选分类正则做正/负样本验证（不写文件、不调用 T3）。`[亲自验证 + 源码确认]`
- 证据等级：`[亲自验证]` 扫描/校验输出；`[源码确认]` 文件:行号；`[文档描述]`；`[推测]`。

## 1. 现状：横幅如何计算

- 类型与判定：`StatusBanner { tone, message, showRetry, link? }`（`sidebar-model.ts:53-58`）；`resolveStatusBanner`（`sidebar-model.ts:380-461`）按固定顺序短路：`reconnecting`(394-400) → `!ready` 错误(401-407) → `hasUncertainDispatch`(408-414) → `input.error`(415-421) → `threadError`(422-428) → `blocksVaultSend`(429-436) → `!supportsApprovals` 等待(437-444) → `failed`(445-452) → `fallback-cli`(453-459) → `null`(460)。`[源码确认]`
- 视图入参（`ObsidianT3CodeView.ts:4599-4642`）：`fallbackReason = connectionPhase==='fallback-cli' ? connectionError : undefined`（4604-4606）；`displayError = reconnecting ? (connectionError ?? actionError) : (actionError ?? (disconnected ? connectionError : undefined))`（4607-4609）；`cliVaultBlock = blocksVault && !tab.thread && activeMode==='cli'`（4610），`cliOnlyMode = backendPreference==='cli'`（4611），两条 `blocksVaultMessage`（4622-4628）。`refreshControls()` 调 `refreshBanner()`（4752）；输入时清 `actionError` 并刷新（857-860）。仅 CLI 模式也把 `connectionPhase` 设为 `'fallback-cli'` 但无 `fallbackReason`（`backend-manager.ts:203-210,236`），不会进 453 分支，只影响 `blocksVault` 的 `showRetry`（433）。`[源码确认]`
- `connectionError` 仅由 `store.setConnection` 写入：`backend-manager.ts:120,130,138,178,207,221,236,248,285`；`rpc-backend.ts:769`（`'连接中断，正在重连...'`）。`handleStoreUpdate` 在 `disconnected`/`reconnecting` 置 `ready=false`（`ObsidianT3CodeView.ts:573-574`）。`[源码确认]`
- `actionError` 来源：`setActionError`（1418-1421，由 `button`/`iconButton` 捕获 1400-1402、1411-1413）；`check()` 失败（3006，且 `ready=false` 2999）；`send()` 失败（4268，CLI 模式另置 `ready=false` 4267）；上下文/绑定/编辑等（4167,4171,4221,4231,4286,4304,4896,4940,1964）。`[源码确认]`
- `threadError` 来源：线程流 `error` 事件（2178，RPC `rpc-backend.ts:584,653` 或 CLI `cli-backend.ts:219`）；`switchThread`/`check`/`retryFromBanner` 的 `'无法恢复会话。'` 兜底（2308,2992,3078）。`[源码确认]`

## 2. 消息来源总表（消息/模式 → 来源 → 横幅分支 → 配置类？）

| # | 消息 / 模式 | 来源 `file:line` | 可出现分支 | 配置类？ |
| --- | --- | --- | --- | :---: |
| 1 | `配置的项目 ID 在服务端指向当前知识库目录，但与所填项目目录不一致；请对齐后再连接。` | `backend-manager.ts:172,178` | `!ready` error | 是 |
| 2 | `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。` | `ObsidianT3CodeView.ts:2942,2965` | `!ready` error | 是 |
| 3 | `当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。` | `ObsidianT3CodeView.ts:2946`; `cli-backend.ts:145` | `!ready` error | 是 |
| 4 | `远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。` | `rpc-backend.ts:1027` | `input.error`（RPC）；`!ready`（CLI） | 是 |
| 5 | `未匹配到已注册的 T3 项目，请在设置中填写项目 ID 或先在 T3 Code 中添加该项目目录。` | `rpc-backend.ts:1028` | `input.error`（RPC）；`!ready`（CLI） | 是 |
| 6 | `请输入 T3 项目绝对路径。` / `无法访问 T3 项目目录。` / `请使用当前知识库目录，或选择与知识库分离的项目。` | `ObsidianT3CodeView.ts:2780,2782,2789` | `!ready` error（check）；`input.error`（send/权限披露） | 是 |
| 7 | `T3 工作区必须是绝对路径。` | `skills/install.ts:63` | `input.error`（按钮 catch） | 是 |
| 8 | `无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` / `T3 CLI 路径或参数包含 Windows 批处理不支持的字符。` | `cli.ts:65,14` | `fallback-cli` / `!ready` / `threadError` / `input.error` | 是 |
| 9 | `指定的 T3 .cmd 启动器不存在。`；`T3 CLI 启动器…`/`T3 .cmd…`（10 条） | `auth.ts:47`; `discovery.ts:111,115,127,132,139,145,151,165,172,183` | `fallback-cli` / `!ready` / `threadError` | 是 |
| 10 | `无法启动 T3 CLI 进行鉴权。` / `未找到可用的 T3 CLI，无法自动签发短期会话；请在设置中使用配对码授权。` | `auth.ts:113,209` | `fallback-cli` / `!ready` / `threadError` | 是 |
| 11 | `T3 服务地址不是有效的 URL。` / `必须是 http(s) URL。` / `只能包含 origin…` | `remote.ts:26,29,32` | `!ready` error（远端不降级）；设置/配对 Notice | 是 |
| 12 | `远程 T3 Code 服务必须使用 HTTPS（不支持明文 HTTP）。` | `remote.ts:36` | `!ready` error | 是 |
| 13 | `远程 T3 Code 服务必须使用 RPC 模式，请将「后端连接模式」改为…` | `backend-manager.ts:205,207`; `settings-tab.ts:67` | `!ready` error；设置 Notice | 是 |
| 14 | `当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；…` | `backend-manager.ts:262`; `ObsidianT3CodeView.ts:532`; `settings-tab.ts:114` | 配对流程 Notice（非横幅） | 是 |
| 15 | `仅允许连接本机回环地址（127.0.0.1 / localhost / [::1]）的 T3 Code 服务。` | `discovery.ts:46,258` | `fallback-cli` / `!ready` error | 是* |
| 16 | `远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。` | `auth.ts:200` | `!ready` / `threadError`（resync）/ `input.error` | 是 |
| 17 | `配对码兑换失败（HTTP n）：…请重新在 T3 Code 生成配对码。`；配对 URL/链接格式错误 | `auth.ts:284,303,263`; `remote.ts:94-135` | 配对 Notice（非横幅） | 是 |
| 18 | `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。` / `server-runtime.json 格式损坏/缺少 origin` / `进程未运行` | `discovery.ts:244,250,253,256` | `fallback-cli` / `!ready` | 否（启动 T3 Code） |
| 19 | `无法探测本地…` / `本地/远程探测失败（HTTP n）` / `版本与运行时文件不匹配` | `discovery.ts:275,282,283,298` | `fallback-cli` / `!ready` | 否 |
| 20 | `本地/远程 T3 Code 服务不支持 Orchestrator 协议 v2。` | `discovery.ts:294,295` | `fallback-cli` / `!ready` | 否（升级 T3 Code；勿导向设置） |
| 21 | 远端超时/证书/DNS/连通 5 类（`classifyRemoteConnectError`） | `remote.ts:53,59,65,71,73` | `!ready` error（远端不降级） | 否（网络/证书） |
| 22 | `T3 HTTP v2 请求失败（HTTP n）` / `无法获取 T3 WebSocket Ticket` / `无效的 WebSocket Ticket` / `尚未发现…服务` / WebSocket 超时/失败/握手关闭 | `rpc-backend.ts:248,259,263,269,285,305,311` | `fallback-cli` / `!ready` / `threadError` | 否 |
| 23 | `连接中断，正在重连...` | `rpc-backend.ts:769` | `reconnecting` | 否 |
| 24 | `与本地/远程 T3 Code 服务断线且重连次数已达上限。` | `rpc-backend.ts:727` → `backend-manager.ts:120,130,138` | `!ready` error / `fallback-cli` | 否 |
| 25 | `T3 拒绝了请求。请检查项目、Codex 配置和配对权限。` | `rpc.ts:28` | `threadError` / `input.error` | 否（通用服务端拒绝，见 §4） |
| 26 | `会话订阅被服务端拒绝。` / `重新同步会话失败。` / `T3 连接已中断。` / `T3 请求已取消或超时。` / `无法发送 T3 请求。` / `尚未连接到…服务。` / `T3 指令执行失败。` / `T3 WebSocket 连接已断开…` | `rpc-backend.ts:584,653,196,216,871,893,1014,1007`; `rpc.ts:67,119,124,132` | `threadError` / `input.error` / `!ready` | 否 |
| 27 | `T3 鉴权命令超时。` / `T3 鉴权输出超过大小限制。` / `T3 CLI 签发短期会话失败。请确认本地 T3 Code 服务正在运行。` / `T3 CLI 未返回有效的短期访问凭据。` / `会话校验失败（HTTP n）` / `会话凭据缺少 orchestration:read 权限。` / `短期会话签发冷却中…` | `auth.ts:105,109,118,219,164,168,175,204` | `fallback-cli` / `!ready` / `threadError` | 否 |
| 28 | `T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册，再在 T3 Code 中核对任务状态。` / `T3 CLI 响应超时…` / `返回的内容无法解析…` / `请求已取消。` / `未返回…` | `cli.ts:70,49,59,74,27,165,183,194`; `cli-backend.ts:219,276` | `fallback-cli` / `!ready` / `threadError` / `input.error` | 否（通用；见 §4） |
| 29 | `CLI 降级模式不支持停止/切换模型/运行权限/交互模式/审批…` | `cli-backend.ts:287-303` | `input.error` | 否（CLI 能力边界） |
| 30 | `当前处于 CLI 降级模式，禁止通过 CLI 重放未确认的 RPC 消息…` / `未找到需要重试的待确认发送记录。` / `无法核对服务端消息状态…` / `等待校验期间 RPC 连接已断开…` | `backend-manager.ts:413,432,429,450,455` | `input.error` / `!ready` | 否 |
| 31 | `知识库目录安全保护：当项目目录与当前知识库重叠时…` / `禁止将…切换为非「需要审批」模式。` | `vault-guard.ts:67,74` | `input.error` / `!ready` | 否（安全守卫） |
| 32 | `CLI 降级模式无法为与知识库重叠的项目保证「需要审批」权限（t3 CLI…）…可在插件设置中开启高风险开关后重试。` | `backend-manager.ts:351` | `!ready` error（CLI 发送失败置 `ready=false`） | 否（含“插件设置/高风险开关”但不得导向设置） |
| 33 | 默认 `使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。`；仅 CLI 模式 `…请在插件设置中改为「RPC 优先 + CLI 降级」…可开启高风险开关。`；RPC 降级 `…请点击重试恢复 RPC 连接；若接受风险，可在插件设置中开启高风险开关。` | `sidebar-model.ts:432`; `ObsidianT3CodeView.ts:4625,4626` | `blocksVaultSend` | 否（安全优先；仅 CLI 模式条可选显式开设置，见 §4） |
| 34 | `请先打开要插入内容的 Markdown 笔记。` / `请先在编辑器中打开一篇笔记（并定位光标）。` / `T3-Codian 侧栏尚未打开。` / `T3-Codian 尚未连接 T3 Code，请稍候重试。` / `当前项目还没有可插入的历史回复。` | `ObsidianT3CodeView.ts:4873,3750,3775,1004,1005,1007,1042` | `input.error` / Notice | 否 |
| 35 | 上下文/预算/绑定/确认框/非本地 Vault：`本轮有 N 条上下文无法读取…`、`…超出 … 字预算…`、`无法组装上下文。`、`无法验证工作区权限。`、`无法显示确认对话框…`、`知识会话绑定保存失败。`、`当前 Vault 不是本地文件系统…`、`无法取得当前知识库的本地目录。` | `ObsidianT3CodeView.ts:4167,4171,3461,4286,4304,4221,4231,1945,2777` | `input.error` / `!ready` | 否 |
| 36 | 编辑提案/写入错误（`未找到笔记…`、`编辑内容不能为空。`、`编辑写入失败。` 等） | `editing/apply.ts:30-210`; `proposals.ts:302-320`; `ObsidianT3CodeView.ts:4896,4940` | `input.error` | 否 |
| 37 | 固定横幅：`本地 T3 Code 未连接。`、`上一条消息发送状态待确认…`、`等待处理，请在 T3 Code 中查看`、`任务失败，请在 T3 Code 中查看详情`、`CLI 降级模式：${fallbackReason}` | `sidebar-model.ts:404,411,440,448,456` | `!ready` / uncertain / waiting / failed / `fallback-cli` | 否（`fallbackReason` 内容另判） |
| 38 | `T3 CLI 不可用。` / `无法连接本地 T3 Code RPC 服务。` / `无法连接远程 T3 Code 服务。` / `无法检查 T3 连接。` / `T3 请求失败。` / `操作失败。` / `Invalid workspace root`（服务端 detail 透传） | `backend-manager.ts:218,245,283`; `ObsidianT3CodeView.ts:3006,4268,1401,1412`; `rpc.ts:17-28` | `!ready` / `input.error` / `threadError` | 否（英文服务端错误见 §4） |
| 39 | `connection.ts` 遗留消息（`T3 配对无效或权限不足，请重新配对。` 等） | `connection.ts:8-117` | 不在运行时横幅链路（仅 `session.ts:1` 类型导入） | —（配对类；`重新配对` 命中） |

\* 第 15 条来自 `server-runtime.json` 的 origin 校验（非用户设置字段），但可通过设置 `serverUrl` 覆盖，故归为地址约束类。

## 3. 推荐分类器与分支语义（核心交付）

推荐实现摘要：在 `sidebar-model.ts` 导出纯函数 `isConfigurationErrorMessage(message?: string)`；`resolveStatusBanner` 仅在 4 个“错误类”分支对**渲染消息**调用它，命中才追加 `showSettings: true`（其余分支不输出该键）；视图新增 `bannerSettingsBtn` 并放在 `重试` 之后。

```ts
export interface StatusBanner {
  tone: 'warning' | 'error';
  message: string;
  showRetry: boolean;
  showSettings?: boolean;
  link?: string;
}

const CONFIGURATION_ERROR_PATTERNS: readonly RegExp[] = [
  /项目\s*ID/i,                                                            // 1-5 项目 ID 缺失/不一致/未绑定
  /T3 项目(?:目录|绝对路径)/,                                               // 6 项目目录/绝对路径
  /T3 工作区必须是绝对路径/,                                                 // 7 Skills 工作区
  /知识库分离的项目/,                                                       // 6 项目目录嵌套 Vault
  /CLI 路径|T3 CLI 启动器|T3 \.cmd|无法启动 T3 CLI|未找到可用的 T3 CLI/,      // 8-10 CLI 路径/启动器
  /T3 服务地址|必须使用 HTTPS|必须使用 RPC 模式|仅使用 CLI 模式|回环地址/,     // 11-15 服务地址/模式/回环
  /配对码|配对 URL|配对链接|重新配对/,                                       // 16-17 配对
];

export function isConfigurationErrorMessage(message?: string): boolean {
  if (!message) return false;
  return CONFIGURATION_ERROR_PATTERNS.some(pattern => pattern.test(message));
}
```

- 验证 `[亲自验证]`：对 §2 中 27 条配置类真实消息（含 `CLI 降级模式：T3 服务地址不是有效的 URL。`、`…CLI 降级同样不可用：无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` 组合消息）全部命中；对任务点名的 7 条非配置横幅及 36 条真实非配置消息全部不命中（空串/`undefined` 返回 `false`）。另对 `src/**/*.ts` 284 条消息类字面量扫描：52 条命中，其中 8 条仅存在于 `settings-tab.ts` 的表单描述/Notice（不进横幅），44 条在运行时文件（含 `connection.ts` 遗留与 Notice 消息）。`[亲自验证]`
- 不命中（有意）：`'T3 拒绝了请求。请检查项目、Codex 配置和配对权限。'`（`rpc.ts:28`，含“项目/配置/配对权限”但为通用服务端拒绝，不可用裸词）、`'T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册…'`（`cli.ts:70`）、`'未发现本机运行中的 T3 Code 服务…'`（`discovery.ts:244`）、协议 v2 不支持（`discovery.ts:294,295`）、`'CLI 降级模式无法为与知识库重叠的项目…可在插件设置中开启高风险开关…'`（`backend-manager.ts:351`）、`'当前为仅 CLI 模式：…插件设置…高风险开关。'`（`ObsidianT3CodeView.ts:4625`）、`'使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。'`（`sidebar-model.ts:432`）、`'知识库目录安全保护：当项目目录与当前知识库重叠时…'`（`vault-guard.ts:67`，无 `T3 ` 前缀）、`'T3 配对无效或权限不足，请重新配对。'`（`connection.ts:41`，配对类，设计为命中）。关键克制：不使用裸 `/设置/`、`/插件设置/`、`/高风险/`、`/配置/`、`/配对/`、`/项目/`、`/项目目录/`，否则会把 §2 第 32-33、25 条误判为配置类；`T3 项目(?:目录|绝对路径)` 的 `T3 ` 前缀是排除 `vault-guard.ts:67` 的关键。`[亲自验证 + 源码确认]`

### 分支表（`resolveStatusBanner` 内 `showSettings` 规则）

| 分支（`sidebar-model.ts`） | 消息 | `showSettings` | 理由 |
| --- | --- | :---: | --- |
| `reconnecting` (394-400) | `error \|\| '连接中断，正在重连...'` | 否（强制不输出） | 瞬态警告；固定重连文案；避免 `actionError` 兜底时误判（`displayError` 4608） |
| `!ready` 错误 (401-407) | `error \|\| '本地 T3 Code 未连接。'` | `isConfigurationErrorMessage(message)` | 首屏配置错误主战场（项目/CLI/地址/配对/组合降级失败） |
| `hasUncertainDispatch` (408-414) | 固定 | 否 | 重试核对语义，非配置 |
| `input.error` (415-421) | `error` | `isConfigurationErrorMessage(message)` | 发送期项目未注册/项目 ID、按钮触发的配置类错误 |
| `threadError` (422-428) | `threadError` | `isConfigurationErrorMessage(message)` | 订阅/恢复时配对授权或配置类错误 |
| `blocksVaultSend` (429-436) | `blocksVaultMessage`/默认 | 否（默认） | 安全守卫；设置里只有“高风险开关”，不应作为主入口；仅 CLI 模式条如需可经视图显式布尔另开（见 §4） |
| `!supportsApprovals` 等待 (437-444) / `failed` (445-452) | 固定 | 否 | 去 T3 Code 处理 |
| `fallback-cli` (453-459) | `` `CLI 降级模式：${fallbackReason}` `` | `isConfigurationErrorMessage(message)` | 动态原因；`'RPC 离线'`/超时/协议 v2 不命中，地址/CLI/配对命中 |

- 视图接线（`ObsidianT3CodeView.ts`）：在 773-778 的 `bannerActions` 中，于 `bannerRetryBtn`（777）之后、`bannerLinkEl`（778）之前创建 `bannerSettingsBtn = this.button(bannerActions, '打开设置', () => this.openPluginSettings())`（复用 1601-1608），初始 `hidden = true`；`refreshBanner` 的 `if (banner)` 内加 `this.bannerSettingsBtn.hidden = !banner.showSettings;`。`[源码确认]`
- 测试兼容性：现有 `sidebar-model.test.ts:155-268,433-472` 是精确对象断言——仅在 `true` 时展开 `...(showSettings ? { showSettings: true } : {})` 即可保持全部不变；现有 `sidebar-view.test.ts` 在 1055,1263,1382-1390,1858,1876,1889,2325,2371 用 `.t3c-banner-actions button` 的**第一个**按钮点重试（另 2037 取第一个为 retry）——**设置按钮必须放在重试之后**，否则这些用例回归失败；配置类错误不带 `link`，最多“重试+打开设置”两按钮，240px 下 `.t3c-banner` 可换行（`styles.css:413-428`），仍建议窄栏实测/补测试。`[源码确认]`

## 4. 边界情况与易误判消息

- **协议 v2 不支持**（`discovery.ts:294,295`）：修复是升级 T3 Code（`t3 update`，README.zh-CN.md:255），不命中分类器，`showSettings` 保持 `false`。`[源码确认 + 文档描述]`
- **Vault 高风险开关**（`backend-manager.ts:351`、`ObsidianT3CodeView.ts:4625,4626`、`2741,2746`）：文案出现“插件设置/高风险开关”，但打开设置只会引导开启高风险；分类器不命中，`blocksVaultSend` 分支强制 `false`；`backend-manager.ts:351` 走 `!ready` 分支也因不命中而为 `false`。`[源码确认]`
- **通用 RPC 拒绝** `rpc.ts:28`：提及“项目/Codex 配置/配对权限”，可能是 Provider 鉴权或任意服务端 Fail；保持非配置，避免把 Provider 问题导向插件设置（可归 BL-014 结构化分类）。`[推测]`
- **通用 CLI 失败** `cli.ts:70`：提及“项目已注册”，但同一文案覆盖服务未运行/任务失败/项目未注册；保持非配置；真正的项目绑定错误已有更具体的第 2-5 条。`[源码确认 + 推测]`
- **服务未运行** `discovery.ts:244,253`：主修复是启动 T3 Code；仅自定义端口需设置 `serverUrl`，保持非配置（若产品希望首屏也引导，需另立规则，见开放问题）。`[推测]`
- **`reconnecting` 下的 `actionError` 兜底**：`displayError`（4608）在 `connectionError` 缺失时会展示 `actionError`（如“请先打开要插入内容的 Markdown 笔记。”）；本方案强制该分支无 `showSettings`，不会误加按钮。`[源码确认]`
- **英文服务端错误**（如测试 `sidebar-view.test.ts:2326` 的 `Invalid workspace root`）：中文 UI 下由服务端 detail 透传；本分类器不匹配英文，避免误伤；是否应识别需产品确认。`[源码确认 + 推测]`
- **`connection.ts` 遗留**：仅 `session.ts:1` 类型导入，其消息不在横幅链路；`重新配对` 规则仅命中该遗留/配对文案，无副作用。`[源码确认]`
- **CLI 仅模式与 `fallback-cli` 同相位**：`backend-manager.ts:203-210,236` 使 `connectionPhase` 同为 `'fallback-cli'`，`resolveStatusBanner` 无法仅凭相位区分两条 `blocksVaultMessage`；若要让“仅 CLI 模式”条显示设置按钮，应由视图显式传布尔（如 `blocksVaultSettings: cliOnlyMode && cliVaultBlock`），不要按文案嗅探。`[源码确认]`

## 5. 推荐测试

1. `sidebar-model.test.ts`：`isConfigurationErrorMessage` 正向表（§2 第 1-17 条代表消息 + 组合降级消息 + `CLI 降级模式：T3 服务地址不是有效的 URL。`）；负向表（任务点名 7 条 + `T3 拒绝了请求…`、`T3 CLI 请求失败…`、`未发现本机运行中的 T3 Code 服务…`、协议 v2、`backend-manager.ts:351`、`blocksVaultMessage` 两条、`T3 CLI 不可用`、`Invalid workspace root`、空/`undefined`）。`[亲自验证：样本已通过]`
2. `resolveStatusBanner`：`!ready` + 配置错误 → `showSettings: true` 且保留 `showRetry: true`；`!ready` 默认 → 精确对象无 `showSettings`；`input.error` + 项目未注册 → `{showRetry:false, showSettings:true}`；`input.error` + `'请先打开要插入内容的 Markdown 笔记。'` 不变；`threadError` + 配对授权 → `showSettings:true`；`fallback-cli` + `'RPC 离线'` 不变、+ 配置原因 → `showSettings:true`；`reconnecting`/`uncertain`/`waiting`/`failed`/`blocksVault` 均无该键。
3. `sidebar-view.test.ts`：用不存在 `projectPath`（或 CLI 模式空 `projectId`）触发首屏配置错误，断言横幅文本、`打开设置` 按钮可见、点击调用 `app.setting.open` + `openTabById('t-three-codian')`（需在 `setupView` 的 `rawApp` 上补 `setting` stub，当前无该 stub）；非配置横幅（`请先打开要插入内容的 Markdown 笔记`、`会话订阅被服务端拒绝`、`等待处理`、CLI 重叠高风险）断言设置按钮 `hidden === true`；回归断言第一个按钮仍是 `重试`；窄栏 240px 两按钮不溢出。

## 关键结论与启示（Takeaways）

- 横幅判定是 9 级短路（`sidebar-model.ts:394-460`），错误消息经 `actionError`/`connectionError`/`threadError`/`fallbackReason` 四条路径汇入；只有 `!ready`、`input.error`、`threadError`、`fallback-cli` 四个分支适合按消息内容开启 `showSettings`。
- 配置类消息集中在项目 ID/目录（`rpc-backend.ts:1026-1028`、`ObsidianT3CodeView.ts:2942-2965,2780-2789`）、CLI 路径/启动器（`cli.ts:14,65`、`auth.ts:47,113,209`、`discovery.ts:111-183`）、服务地址/模式（`remote.ts:26-36`、`backend-manager.ts:205`）与配对（`auth.ts:200,284`）；7 条分组正则已对 27 条真实正向消息与 43 条负向消息验证通过。
- 最大回归风险是视图测试用 `.t3c-banner-actions button` 第一个按钮点“重试”；`bannerSettingsBtn` 必须追加在 `bannerRetryBtn` 之后，且 `showSettings` 仅在 `true` 时写入对象以保住 `sidebar-model.test.ts` 的精确断言。
- 协议 v2 不支持、服务未运行、通用 RPC/CLI 失败、Vault 高风险开关（含 `backend-manager.ts:351`）都必须保持无“打开设置”，避免把升级/启动/Provider/安全解锁问题误导到插件设置。

## 候选任务（Backlog，7 维评分）

| 建议任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BL-004（本轮实现）：导出 `isConfigurationErrorMessage`，4 个错误分支加 `showSettings`，视图加 `打开设置` 按钮并补单测/视图回归 | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 分类器与分支表已就绪、改动局限在 `sidebar-model.ts` + `refreshBanner`，直接解决首屏配置卡点 |
| R8-FU1：CLI-only 重叠 Vault 横幅经显式 `blocksVaultSettings` 标志提供设置入口（不按文案嗅探，RPC 降级高风险条保持无入口） | 3 | 2 | 0.9 | 4 | 1 | 1 | 1 | **7.20** | 该文案明确指向“后端连接模式”设置项；显式标志避免把高风险开关变成主入口 |
| R8-FU2：`reconnecting` 相位 `displayError` 兜底到 `actionError` 的语义收敛（如仅在无 `connectionError` 时用固定重连文案） | 2 | 2 | 0.9 | 3 | 1 | 1 | 1 | **3.60** | 避免瞬态警告显示无关操作错误；当前不影响 `showSettings` 但文案可能失真 |
| R8-FU3：英文服务端 detail（如 `Invalid workspace root`）与 `rpc.ts:28` 通用拒绝的结构化分类 | 3 | 3 | 0.8 | 4 | 2 | 2 | 1 | **4.80** | 与 BL-014 合并做更可靠；本任务不扩大正则以避免误判 |

## 开放问题（需验证）

1. `'T3 拒绝了请求。请检查项目、Codex 配置和配对权限。'`（`rpc.ts:28`）是否应归配置类？本报告建议否（通用服务端拒绝/Provider 鉴权），需真实 T3 失败样本确认。
2. `'未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。'`（`discovery.ts:244`）首屏是否也应提供“打开设置”（自定义端口填 `serverUrl`）？当前按“启动 T3 Code”处理，不命中。
3. `blocksVaultSend` 的仅 CLI 模式文案（`ObsidianT3CodeView.ts:4625`）是否应提供设置入口？本报告默认否，并以 R8-FU1 作为可选显式方案。
4. `'T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册…'`（`cli.ts:70`）在“项目未注册”场景是否应额外给出设置入口？当前保持非配置，依赖 RPC 路径更具体的第 4-5 条与 CLI 绑定校验第 3 条。
5. 240px 窄栏下“重试 + 打开设置”两按钮的实际渲染/换行未在真实 Obsidian 中验证（需隔离 Vault 实测或 DOM 宽度断言）。
