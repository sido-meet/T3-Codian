# 54 · Round 8 横幅文案与「打开设置」入口 UX 审查（BL-004）

- 日期：2026-12-20 · 审查者：`r8-banner-copy-reviewer`（只读） · 分支：`feat/autonomous-dev`（HEAD `6212f80`）
- 任务：BL-004（配置类连接错误横幅增加「打开设置」）的 UX / 文案 / 可访问性审查，输入对象为 `05-ux-accessibility-audit.md` F2/B1 与 `52-r8-view-banner-audit.md` 的视图层设计。
- 证据等级：`[源码确认]`＝直接读到当前源码/样式；`[测试代码确认]`＝读到既有测试断言但**本轮未运行**；`[推测]`＝需真实 Obsidian 渲染/读屏器验证。
- 边界：未修改任何源码/测试/配置，未启动 Obsidian，未运行测试或构建；仅写本报告文件。

## 0. 结论摘要（先看这里）

1. **可见文案保留 `打开设置`，不用 `插件设置`**：与现有 3 处入口（`ObsidianT3CodeView.ts:2470, 2587, 2760`）及 3 条测试断言（`tests/sidebar-view.test.ts:3417, 3474, 3482`）一致；`插件设置` 只用于消息正文里区分「T3 Code 的设置」。用 `title`/`aria-label` 补字段提示：`打开设置：检查「T3 项目 ID」` 这类（以 `打开设置` 开头，满足 label-in-name；沿用权限弹层 `aria-label="打开设置：知识库目录权限选项"`，`:2762`）。
2. **动作顺序 `重试 → 打开设置 → 在 T3 Code 中打开 ↗`**，设置按钮永不 `disabled`；DOM 保持「首个 `<button>` 是重试」（11 处既有测试用 `.t3c-banner-actions` `querySelector('button')` 点重试，见 `tests/sidebar-view.test.ts:1055, 1263, 1382, 1390, 1858, 1876, 1889, 2037, 2325, 2371`）。
3. **不要对 `!ready` 分支一律显示设置**（与 52 报告 §1 的分歧，详见 §2.4）：协议 v2 过旧（`discovery.ts:293-295`）、版本不匹配（`:298`）、服务未运行/未发现（`:243-254`）、远程网络/TLS/超时（`remote.ts:42-70`）都应**仅「重试」**；配置类（`projectId`/`projectPath`/`cliPath`/`serverUrl`/`backendMode`/配对）才显示。
4. **`ready=true` 的配置类发送错误不要漏掉**（52 当前把 `input.error` 一律 `false`）：远程模式缺「T3 项目 ID」（`rpc-backend.ts:1026-1027`）与本地「未匹配到已注册的 T3 项目」（`:1028`）就发生在连接成功后的首次发送，横幅目前无「重试」也无「设置」，是纯死胡同；归类后应显示「打开设置」。
5. **Vault 阻断**：RPC 通用阻断（`sidebar-model.ts:432` 默认文案）**不显示**设置，只保留 T3 Code 外链/权限弹层；仅 CLI 专用阻断（`ObsidianT3CodeView.ts:4622-4628`）显示设置，文案保持「若接受风险…」的中性措辞。仅 CLI 模式下该横幅的「重试」是**空操作**（`backend-manager.ts:203-211, 228-250`），建议隐藏。
6. **240px 窄栏**：`.t3c-banner-actions` 当前不可换行且 `flex-shrink: 0`（`styles.css:428`），而 `.t3c-chat-col` 是 `overflow: hidden`（`styles.css:17-25`）。按当前 resolver 分支，设置按钮不会与外链同时出现，2 个操作预计可放进 204px（`[推测]`），但仍建议补 `flex-wrap: wrap` 等低风险防御规则，并在 240px 实测（§7）。
7. **文案**：3 条 `projectPath` 错误（`ObsidianT3CodeView.ts:2780, 2782, 2789`）目前完全没提「插件设置」或字段名，建议补「插件设置「T3 项目目录」」——它们未被 README/测试逐字引用，改动面最小、收益最大；其余被 `README.md:257, 260` / `README.zh-CN.md:257, 260` 逐字引用的消息若改，必须同步两版 README（§4、§8）。
8. **可访问性**：`role="status"` 挂在包含按钮的 `.t3c-banner` 容器上（`:773`），且 `refreshBanner()` 每次 `refreshControls()` 都无条件 `setText`（`:4635`, `:4752`）；建议把 live region 收窄到文本 span，并在文本未变时跳过写入（§6）。

## 1. 现状与既有约定（`[源码确认]`）

| 观察 | 证据 |
| --- | --- |
| 横幅动作只有 `重试` + `在 T3 Code 中打开 ↗` | `ObsidianT3CodeView.ts:773-778`；按钮由 `button()` 创建为 `<button type="button">`（`:1397-1405`） |
| `resolveStatusBanner` 9 个分支均无设置入口；`StatusBanner` 仅 `tone/message/showRetry/link` | `sidebar-model.ts:53-58`；分支 `:394-459` |
| `openPluginSettings()` 已实现：关闭弹层 → `app.setting.open()` → `openTabById(plugin.manifest.id)` | `ObsidianT3CodeView.ts:1601-1608`；设置页注册 `src/main.ts:161`；`manifest.json` id=`t-three-codian` |
| 现有 3 处「打开设置」：模型缺失卡、用量弹层、权限弹层 | `ObsidianT3CodeView.ts:2470-2472`、`:2587-2588`、`:2758-2763` |
| 权限弹层的设置按钮带 `aria-label="打开设置：知识库目录权限选项"`；另两处无 aria-label/title（不一致） | `:2762` vs `:2470-2472`、`:2587-2588` |
| 设置页中文标签：`后端连接模式`、`T3 服务地址（可选）`、`T3 CLI 路径`、`T3 项目目录`、`T3 项目 ID`、`允许在知识库目录使用非「需要审批」权限（高风险）`、`默认 Provider 实例 ID`、`默认模型`、`CLI 降级模型预设`、`保存设置`、`手动一次性配对码（仅内存有效）`、`配对连接` | `src/settings-tab.ts:24-136`（按钮 `:63`, `:97`） |
| 保存后端相关设置会自动重连：`updateSettings` 在 `cliPath/projectPath/projectId/serverUrl/backendPreference` 变化时调用 `view.backendChanged()` → `resetForBackend()` → `void this.check()`；仅 `allowVaultNonApproval` 变化时 `permissionsChanged()` | `src/main.ts:71-101`（`:98`, `:100`）；`ObsidianT3CodeView.ts:1423-1487`（`:1486`）、`:502-511` |
| 设置页保存按钮在配对区之前，配对码输入框在页面底部 | `src/settings-tab.ts:63-86` vs `:88-136` |

## 2. 错误分类：何时显示「打开设置」/ 仅「重试」/ 都不显示

### 2.1 应显示「打开设置」（配置类）

| # | 错误类别 | 代表消息与来源 | 落点分支 | 建议 `settingsHint` / aria-label | 重试？ |
| --- | --- | --- | --- | --- | --- |
| C1 | CLI / CLI 降级缺或非法项目 ID | `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。`（`ObsidianT3CodeView.ts:2942, 2965`） | `!ready` error（`:401-407`） | `project-id` → `打开设置：检查「T3 项目 ID」` | 保留 |
| C2 | 远程模式缺项目 ID（发送时） | `远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。`（`rpc-backend.ts:1026-1027`） | `ready=true` 的 `input.error`（`:415-421`） | `project-id` | 无（`showRetry:false`） |
| C3 | 本地 RPC 未匹配已注册项目（发送时） | `未匹配到已注册的 T3 项目，请在设置中填写项目 ID 或先在 T3 Code 中添加该项目目录。`（`rpc-backend.ts:1028`） | `ready=true` 的 `input.error` | `project-id` → `打开设置：检查「T3 项目 ID」` | 无 |
| C4 | 目录解析到其他项目 | `当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。`（`ObsidianT3CodeView.ts:2946`；`cli-backend.ts:145`） | `!ready` / `threadError` 外的 check 失败；或 `fallback-cli` 降级原因（`backend-manager.ts:244-249`） | `project-id`（或 `project-path`，二者皆可；建议 `打开设置：检查「T3 项目目录」与「T3 项目 ID」`） | 保留 |
| C5 | `projectPath` 相对路径 / 不可访问 / 父子目录重叠 | `请输入 T3 项目绝对路径。`、`无法访问 T3 项目目录。`、`请使用当前知识库目录，或选择与知识库分离的项目。`（`ObsidianT3CodeView.ts:2780, 2782, 2789`） | `!ready`；或 `ready=true` 时 `send()`/`ensureVaultAccessDisclosure()` 失败（`:4189`, `:4284-4286`） | `project-path` → `打开设置：检查「T3 项目目录」` | 保留（ready=false 时） |
| C6 | 项目 ID 与服务端工作区根不一致（Vault 安全） | `配置的项目 ID 在服务端指向当前知识库目录，但与所填项目目录不一致；请对齐后再连接。`（`backend-manager.ts:172`） | `!ready` error（`VaultSecurityError` 重抛 `:216`） | `project-path` → `打开设置：对齐「T3 项目目录」/「T3 项目 ID」` | 保留 |
| C7 | CLI 路径错误 | `无法运行 T3 CLI，请检查插件设置中的 CLI 路径。`（`cli.ts:65`）；`指定的 T3 .cmd 启动器不存在。`（`auth.ts:47`）；`T3 CLI 路径或参数包含 Windows 批处理不支持的字符。`（`cli.ts:14`）；启动器校验 `T3 CLI 启动器…`（`discovery.ts:111-183`）；`无法启动 T3 CLI 进行鉴权。`（`auth.ts:113`） | `!ready`；或 `fallback-cli` 警告原因 | `cli-path` → `打开设置：检查「T3 CLI 路径」` | 保留 |
| C8 | 服务地址/协议配置非法 | `T3 服务地址不是有效的 URL。` / `必须是 http(s) URL` / `只能包含 origin` / `远程 T3 Code 服务必须使用 HTTPS（不支持明文 HTTP）。`（`remote.ts:26-36`） | `!ready`，或 `fallback-cli` 警告 | `server-url` → `打开设置：检查「T3 服务地址」` | 保留 |
| C9 | 远程 + 仅 CLI 模式冲突 | `远程 T3 Code 服务必须使用 RPC 模式，请将「后端连接模式」改为「RPC 优先 + CLI 降级」。`（`backend-manager.ts:205`） | `!ready` | `backend-mode` → `打开设置：检查「后端连接模式」` | 保留（改完保存自动重连） |
| C10 | 远程未配对 / 配对失效（含重连耗尽 401） | `远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。`（`auth.ts:200`）；`未找到可用的 T3 CLI，无法自动签发短期会话；请在设置中使用配对码授权。`（`auth.ts:209`）；`T3 配对无效或权限不足，请重新配对。`（`connection.ts:41`）；`本地 T3 环境已变化，请重新配对。`（`connection.ts:76`） | `!ready`；或 `ready=true` 的 `input.error` | `pairing` → `打开设置：填写「手动一次性配对码」` | 保留 |
| C11 | CLI 阻断新会话（Vault 重叠） | `当前为仅 CLI 模式：…请在插件设置中改为「RPC 优先 + CLI 降级」…若接受风险，可开启高风险开关。` / `CLI 降级模式无法为…请点击重试恢复 RPC 连接；若接受风险，可在插件设置中开启高风险开关。`（`ObsidianT3CodeView.ts:4624-4626`） | `blocksVaultSend`（`:429-436`） | `vault-settings` → `打开设置：连接模式与知识库权限选项（高风险默认关闭）` | 仅 CLI 降级（auto）保留；仅 CLI 模式见 §5 |

说明：`C1`–`C11` 的关键判据是「修复动作是否发生在**插件设置表单**里」。`C2/C3/C5` 在 `ready=true` 时到达 `input.error` 分支（`sidebar-model.ts:415-421`），52 报告当前设计一律 `showSettings=false`，会遗漏这些首次发送的高频阻塞（尤其 `C2/C3`：连接成功、项目未匹配，横幅只有文字）。

边界（combined 错误）：本地 auto 模式降级也失败时消息是 `${rpcReason} CLI 降级同样不可用：${cliReason}`（`backend-manager.ts:246`），分类器是对整条组合字符串运行。若 RPC 原因是协议过旧/版本不匹配、而 CLI 原因是 `无法运行 T3 CLI…`，整串同时含「协议过旧」与「CLI 路径」短语；此时**不应**返回 `cli-path`（主修复是升级 T3 Code，升级后 RPC 直接可用）。因此分类器必须先判「不可归类为设置项」的否定短语（`不支持 Orchestrator 协议 v2`、`版本与运行时文件不匹配`、`仅允许连接本机回环地址`），命中即返回 `undefined`，再做正向匹配（§2.5）。

### 2.2 仅「重试」（不显示设置）

| 错误类别 | 代表消息与来源 | 理由 |
| --- | --- | --- |
| 协议 v2 过旧 / 版本不匹配 | `本地/远程 T3 Code 服务不支持 Orchestrator 协议 v2。`（`discovery.ts:293-295`）；`本地 T3 Code 服务版本与运行时文件不匹配，拒绝连接。`（`:298`） | 修复在 `t3 update` / 重装 T3 Code / 重启服务，插件设置无对应项；显示设置会误导。可加文案提示「请升级 T3 Code 后重试。」（§4） |
| 未发现/未运行/探测失败/WS 握手/超时 | `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。`、`本机 T3 Code 服务进程未运行…`、`无法探测本地 T3 Code 服务…`、`本地 T3 Code 服务探测失败（HTTP n）。`（`discovery.ts:243-284`）；`连接…T3 WebSocket 超时。`、`无法建立 T3 WebSocket RPC 连接。`（`rpc-backend.ts:285-311`） | 先启动 T3 Code 再重试；自定义端口场景由 README 254 行引导到 `T3 服务地址`，不必在横幅常驻设置入口 |
| 远程网络/DNS/TLS/连接失败 | `连接远程 T3 Code 服务超时…`、`远程 T3 Code 服务证书校验失败…`、`无法解析远程 T3 Code 主机名…`、`无法连接远程 T3 Code 服务…`（`remote.ts:42-70`）；远程探测 HTTP 失败（`discovery.ts:280-283`）；重连耗尽 `与远程 T3 Code 服务断线且重连次数已达上限。`（`rpc-backend.ts:727`） | 排查同 tailnet / MagicDNS / 主机在线 / 端口；非设置项 |
| 仅重连中 | `连接中断，正在重连...`（`rpc-backend.ts:769`；`sidebar-model.ts:394-399`） | 瞬态；重试立即重连 |
| 待确认发送 | `上一条消息发送状态待确认，请点重试向服务端核对（不会重复发送）。`（`sidebar-model.ts:408-413`） | 只能重试核对，不是配置 |
| 会话订阅/恢复失败 | `会话订阅被服务端拒绝`（测试 `tests/sidebar-view.test.ts:2036` 场景）、`无法恢复会话。`（`ObsidianT3CodeView.ts:3078`） | 重试重新订阅 |
| 本地原生 CLI 降级（原因非配置） | `CLI 降级模式：未发现本机运行中的 T3 Code 服务…`、`CLI 降级模式：本地 T3 Code 服务不支持 Orchestrator 协议 v2。`（`sidebar-model.ts:453-459`） | 仅重试（升级/启动 T3 Code 后恢复 RPC）；带默认折叠提示 |
| 默认无错误占位 | `本地 T3 Code 未连接。`（`sidebar-model.ts:404`） | 无具体错误可归类，仅重试 |

### 2.3 两者都不显示（保持现状）

| 场景 | 证据 | 说明 |
| --- | --- | --- |
| 运行期动作错误（`ready=true`）且非配置类：缺笔记 `请先打开要插入内容的 Markdown 笔记。`、`请先在编辑器中打开一篇笔记。`、上下文不可读/超预算、编辑写入失败、Skills 安装失败等 | 测试 `tests/sidebar-view.test.ts:976-982`；源码 `:3750, 3775, 4166-4172, 4935-4940`；分支 `sidebar-model.ts:415-421`（`showRetry:false`） | 打开设置没有帮助；不得因归类过宽而误显示 |
| 等待处理 / 任务失败 | `sidebar-model.ts:437-452`；测试 `tests/sidebar-view.test.ts:691-705` | 保持 T3 Code 外链，无重试无设置 |
| RPC 模式 Vault 权限阻断（非审批线程） | `sidebar-model.ts:429-435` 默认文案 `使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。`；测试 `:707-726` | 正确下一步是权限弹层切换 `approval-required` 或 T3 Code，而不是插件设置；不要用阻断横幅把人引向高风险开关（权限弹层已有设置按钮，`:2758-2763`） |
| 健康状态 | `sidebar-model.ts:460`；测试 `tests/sidebar-view.test.ts:649-650` | 横幅整体隐藏 |

### 2.4 与 52 报告的分歧与建议

52（`52-r8-view-banner-audit.md:11-27`）提出 `StatusBanner.showSettings: boolean` 必填，并建议：`!ready: true`、`input.error: false`、`blocksVaultSend: blocksVaultNeedsSettings`、`fallback-cli: true`、其余 `false`。我的 UX 审阅意见：

| 52 设计 | 问题（本报告证据） | 建议 |
| --- | --- | --- |
| `!ready` 一律 `true` | 协议过旧（`discovery.ts:293-295`）、版本不匹配（`:298`）、服务未运行（`:243-254`）、远程网络错误（`remote.ts:42-70`）都会误显示「打开设置」；其中协议过旧是任务书明确要求**不显示**的类别。首次使用的用户 T3 Code 未启动时得到「重试 + 打开设置」，容易点进设置页无所适从 | `!ready` 分支按消息/错误类型给出 `settingsHint`；无匹配则仅重试。52 担心的「靠消息猜测」可用**受测分类器**缓解（§2.5） |
| `input.error`（`ready=true`）一律 `false` | 远程缺 `T3 项目 ID`（`rpc-backend.ts:1026-1027`）和本地未匹配项目（`:1028`）是连接成功后的首次发送阻塞，当前 `showRetry:false` 且无设置入口，是纯文本死胡同 | `input.error` 也走同一分类器；仅当命中配置类消息时给 `settingsHint`（其它动作错误保持无按钮） |
| `fallback-cli` 一律 `true` | 降级原因可能是协议过旧或服务未运行（此时设置无解）；也可能是 `T3 服务地址` 非法或配对提示（设置有用） | 对 `fallbackReason` 跑分类器：命中才显示 |
| `blocksVaultSend` → `blocksVaultNeedsSettings` | 方向正确（只覆盖 CLI 专用文案）；但未区分仅 CLI 模式 | 保留显式标志（不要靠文案猜），并让仅 CLI 模式隐藏空操作「重试」（§5） |
| 布尔 `showSettings` | 无法承载字段级 aria-label/title 提示 | 改为 `settingsHint?: BannerSettingsHint`（存在即显示，值决定 aria-label/title）；或布尔 + `settingsHint` 并存 |

### 2.5 实现建议：轻量分类器（可测、低漂移）

由于所有错误在 `check()`/`send()` 都被压平成中文 `string`（`ObsidianT3CodeView.ts:3006, 4268`；合并错误 `${rpcReason} CLI 降级同样不可用：${cliReason}`，`backend-manager.ts:244-249`），本轮最小可行方案是在 `sidebar-model.ts` 导出纯函数：

```ts
export type BannerSettingsHint =
  | 'project-id' | 'project-path' | 'cli-path' | 'server-url'
  | 'backend-mode' | 'pairing' | 'vault-settings';

export function classifySettingsHint(message?: string): BannerSettingsHint | undefined
```

- `resolveStatusBanner` 在 `!ready`（`input.error`）、`ready=true` 的 `input.error`、`fallback-cli`（`fallbackReason`）三个分支调用分类器；`blocksVaultSend` 用视图显式传入的 `blocksVaultNeedsSettings` 映射为 `'vault-settings'`（沿用 52 的显式标志，不猜文案）。
- **先否定、后正向**（Must）：先检查「协议/版本/回环校验」类否定短语（`不支持 Orchestrator 协议 v2`、`版本与运行时文件不匹配`、`仅允许连接本机回环地址`）→ 命中直接 `undefined`；避免 `backend-manager.ts:246` 的组合错误串（如协议过旧 + CLI 路径错误）被正向规则误判为 `cli-path` 并显示设置。
- 正向匹配顺序建议：`pairing` → `backend-mode` → `cli-path` → `server-url` → `project-path` → `project-id`；每条规则锚定源消息中的稳定短语（如 `配对码授权`/`重新配对`、`后端连接模式`、`T3 CLI 路径`/`指定的 T3 .cmd 启动器不存在`/`T3 CLI 启动器`、`T3 服务地址`/`远程 T3 Code 服务必须使用 HTTPS`、`T3 项目绝对路径`/`无法访问 T3 项目目录`/`请使用当前知识库目录`/`与所填项目目录不一致`、`请在插件设置绑定`/`T3 项目 ID`/`未匹配到已注册的 T3 项目`/`当前目录解析到了其他项目`）。
- **负向用例必须覆盖**：协议 v2 两版、版本不匹配、未发现服务、进程未运行、探测失败、远程超时/TLS/DNS/连接失败、重连耗尽、`连接中断，正在重连...`、`请先打开要插入内容的 Markdown 笔记。`、上下文不可读/超预算、`CLI 降级模式不支持…`、`T3 CLI 请求失败。请确认 T3 Code 正在运行…`（`cli.ts:70`，不能误判为 cli-path）、`仅允许连接本机回环地址…`（`discovery.ts:46`，来自 `server-runtime.json` 校验而非设置项）。
- 长期建议（沿用/并入 52 的 R8-FU1 / BL-014）：在 `resolveWorkspacePaths`、`validateCliProjectBinding`、`check`、`cli.ts`、`rpc-backend.ts`、`auth.ts`、`discovery.ts`、`remote.ts` 抛 `ConfigError(field)`，并在 `backend-manager` 合并错误时保留字段元数据，彻底替代消息分类。本轮不必做。

## 3. 标签、顺序与交互

### 3.1 标签：`打开设置`（不建议 `插件设置`）

- 现有 3 处入口均为 `打开设置`（`:2470, 2587, 2760`），测试逐字断言 `打开设置`（`tests/sidebar-view.test.ts:3417, 3474, 3482`）；Obsidian 中文界面的 Settings 亦为「设置」。同面板出现两种叫法会让用户以为打开不同页面。
- `插件设置` 保留在**消息正文**里用于消歧（现有文案已这么做：「请在插件设置…」 vs 「请在 T3 Code 中…」）。
- 字段提示走 `title` + `aria-label`，沿用权限弹层先例（`:2762`），并满足 WCAG 2.5.3 Label in Name（可访问名必须以可见文本 `打开设置` 开头）：

| `settingsHint` | `title` / `aria-label`（两者同值） |
| --- | --- |
| `project-id` | `打开设置：检查「T3 项目 ID」` |
| `project-path` | `打开设置：检查「T3 项目目录」` |
| `cli-path` | `打开设置：检查「T3 CLI 路径」` |
| `server-url` | `打开设置：检查「T3 服务地址」` |
| `backend-mode` | `打开设置：检查「后端连接模式」` |
| `pairing` | `打开设置：填写「手动一次性配对码」` |
| `vault-settings` | `打开设置：连接模式与知识库权限选项（高风险默认关闭）` |

补充：模型缺失卡与用量弹层的 `打开设置` 目前没有 aria-label/title（`:2470-2472, 2587-2588`），可顺手对齐为 `打开设置：模型与 Provider 设置` / `打开设置：用量相关设置`（Nice，非本任务阻塞）。

### 3.2 顺序与「重试」的保留

- 顺序：`重试`（左）→ `打开设置`（中）→ `在 T3 Code 中打开 ↗`（右）。理由：
  1. 既有测试把 `.t3c-banner-actions` 的第一个 `<button>` 当重试点击（`tests/sidebar-view.test.ts:1055, 1263, 1382, 1386, 1390, 1858, 1876, 1889, 2037, 2325, 2371`）；设置按钮插在前面会让这些测试静默点到设置并失败。
  2. 配置错误修复后保存设置会自动重连（`main.ts:71-101` → `view.backendChanged()` → `check()`），但用户在**插件设置之外**修复（在 T3 Code 登记项目、启动/升级 T3 Code）后仍需「重试」；保留它无害且覆盖这些路径。
  3. 键盘 Tab 顺序自然；隐藏按钮通过 `.obsidian-t3-code [hidden] { display: none !important; }`（`styles.css:15`）退出 tab 序列。
- **重试的禁用逻辑**：现有 `bannerRetryBtn.disabled = tab.checking || (tab.busy && this.ready && !tab.threadError)`（`:4637`）；设置按钮**不要**跟随禁用（检查中/运行中打开设置是安全逃生口，且不改连接状态）。
- **例外（Should）**：仅 CLI 模式 + Vault 重叠新会话阻断时，`connectionPhase` 也是 `fallback-cli`（`backend-manager.ts:203-211, 236`），所以 `showRetry` 为 `true`（`sidebar-model.ts:433`），但此时 `retryFromBanner → check → manager.connect → connectCliOnly` 结果完全相同，是空操作。建议视图在该情形传 `blocksVaultShowRetry=false`（或 resolver 增加 `cliOnlyMode` 输入），横幅只保留 `打开设置`；自动降级（auto）情形保留 `重试`（可恢复 RPC）。

### 3.3 点击后的焦点

- `openPluginSettings()` 不重建横幅 DOM；只要实现时**创建一次**按钮、仅切 `hidden` 与 `title`/`aria-label`（不要在 `refreshBanner` 里 `empty()` 或重建），点击时按钮仍在 DOM 中，Obsidian 设置弹层关闭时若有焦点归还逻辑就有明确落点。
- 保存设置后若横幅已解决而隐藏，焦点归还到隐藏按钮会落到 `body`——属可接受退化，但需在隔离 Obsidian 实测确认（`[推测]`，见 §11）。
- 注意 `button()` 捕获同步/异步异常并写 `actionError`（`:1397-1405`）：测试注入 `app.setting` 时需同时给 plugin mock 补 `manifest: { id: 't-three-codian' }`（52 §3 已指出；当前 `setupView` 的 plugin mock 无 `manifest`，`tests/sidebar-view.test.ts:610`；`tests/__mocks__/obsidian.ts:39-41` 的 `App` 无 `setting`）。

## 4. 消息文案与字段提示

### 4.1 是否需要在文案里写明字段？

需要，但分两档：**按钮 + `title`/`aria-label` 已经能把字段名带给读屏/悬停用户**；对完全没提「插件设置」或字段名的短消息，正文应直接补字段名，避免用户打开 10 个字段的设置页后自行扫描。

**A. 建议本轮改（未被 README/测试逐字引用，改动最安全）**

| 位置 | 现文案 | 建议文案 |
| --- | --- | --- |
| `ObsidianT3CodeView.ts:2780` | `请输入 T3 项目绝对路径。` | `请在插件设置「T3 项目目录」中填写绝对路径。` |
| `ObsidianT3CodeView.ts:2782` | `无法访问 T3 项目目录。` | `无法访问插件设置「T3 项目目录」指向的目录，请检查路径是否存在。` |
| `ObsidianT3CodeView.ts:2789` | `请使用当前知识库目录，或选择与知识库分离的项目。` | `请在插件设置「T3 项目目录」中使用当前知识库目录，或选择与知识库分离的项目。` |
| `ObsidianT3CodeView.ts:2946`；`cli-backend.ts:145` | `当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。` | `当前目录解析到了其他项目。请核对 T3 Code 中登记的项目根目录，以及插件设置「T3 项目目录」/「T3 项目 ID」。`（README 260/261 行只引用了 `当前目录解析到了其他项目…` 前缀，兼容） |
| `backend-manager.ts:172` | `配置的项目 ID 在服务端指向当前知识库目录，但与所填项目目录不一致；请对齐后再连接。` | `配置的项目 ID 在服务端指向当前知识库目录，但与所填项目目录不一致；请在插件设置中对齐「T3 项目目录」与「T3 项目 ID」后再连接。` |
| `rpc-backend.ts:1028` | `未匹配到已注册的 T3 项目，请在设置中填写项目 ID 或先在 T3 Code 中添加该项目目录。` | `未匹配到已注册的 T3 项目：请先在 T3 Code 中登记当前目录，或在插件设置「T3 项目 ID」中填写已登记项目的 ID。`（README 260 行引用 `未匹配到已注册的 T3 项目…` 前缀，兼容） |
| `auth.ts:200` | `远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。` | `远程 T3 Code 服务需要一次性配对码授权：请在插件设置「手动一次性配对码」中粘贴配对码或配对 URL，并点击「配对连接」。` |
| `auth.ts:209` | `未找到可用的 T3 CLI，无法自动签发短期会话；请在设置中使用配对码授权。` | `未找到可用的 T3 CLI，无法自动签发短期会话；请在插件设置「手动一次性配对码」中使用配对码授权。`（`tests/auth.test.ts:143` 只匹配前缀 `未找到可用的 T3 CLI`，兼容） |

**B. 可改但必须同步 README（两版逐字引用）**

| 位置 | 现文案 | 建议文案 | 需同步 |
| --- | --- | --- | --- |
| `ObsidianT3CodeView.ts:2942, 2965` | `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。` | `请在插件设置「T3 项目 ID」中填写当前目录在 T3 Code 登记的项目 ID。`（顺带修掉「在插件设置绑定」的语病） | `README.md:260`、`README.zh-CN.md:260` 逐字引用旧句 |
| `cli.ts:65` | `无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` | `无法运行 T3 CLI，请在插件设置「T3 CLI 路径」中检查路径。` | `README.md:257`、`README.zh-CN.md:257` 逐字引用旧句 |
| `discovery.ts:293-295` | `本地 T3 Code 服务不支持 Orchestrator 协议 v2。` / `远程 T3 Code 服务不支持 Orchestrator 协议 v2。` | 追加 `请升级 T3 Code 后重试。`（仅重试时给用户明确下一步，替代「打开设置」） | **必须同步**：`README.md:255` 与 `README.zh-CN.md:255` 的「现象」栏均逐字引用带句号的本地句（`"本地 T3 Code 服务不支持 Orchestrator 协议 v2。"` / `「本地 T3 Code 服务不支持 Orchestrator 协议 v2。」`），追加后缀会使引用不再是完整消息，两版需一起改；同一行对远程句写的是「starts with / 以…开头」，追加后缀仍兼容；`tests/discovery.test.ts:164` 为子串匹配兼容 |

**不需要改的消息**（已带精确字段/选项名）：`远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。`（`rpc-backend.ts:1027`）、`远程 T3 Code 服务必须使用 RPC 模式，请将「后端连接模式」改为「RPC 优先 + CLI 降级」。`（`backend-manager.ts:205`）、`T3 服务地址不是有效的 URL。` 等（`remote.ts:26-36`）、`T3 配对无效或权限不足，请重新配对。`（`connection.ts:41`）。

**注意**：以上 B 档消息同时被 Round 6 的 README 对拍报告引用（`docs/autonomous-dev/research/2026-12-20/26-r6-readme-claims-audit.md:50-51, 56`、`32-r6-qa.md:252`）；改文案的同一提交须更新两版 README 对应排障行并复跑对称性检查，否则会造成新的事实不一致。若本轮要控制改动面，可只做 A 档 + 按钮 aria-label。

## 5. 高风险 Vault 阻断横幅

**结论：**

- **RPC 模式非审批线程阻断**（默认文案 `使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。`，`sidebar-model.ts:432`）：**不显示**设置。正确恢复路径是权限弹层（`ObsidianT3CodeView.ts:2662-2768`，其内部在 `isOverlapping` 时已有「打开设置」）或 T3 Code；在阻断横幅上直接放设置按钮，会把「切回需要审批」与「开启高风险」摆在同等位置，容易被理解为推荐后者。
- **CLI 专用阻断**（仅 CLI 模式 / CLI 降级新会话，`ObsidianT3CodeView.ts:4622-4628`）：**显示**设置，因为两段文案本身已让用户去插件设置改「后端连接模式」或（可选）高风险开关。文案保持中性、风险先行提示：
  - 仅 CLI 模式（现有）：`当前为仅 CLI 模式：无法为与知识库重叠的项目保证「需要审批」权限。请在插件设置中改为「RPC 优先 + CLI 降级」并连接本机 T3 Code；若接受风险，可开启高风险开关。`
    - 建议微调（可选）：`当前为仅 CLI 模式：无法为与知识库重叠的项目保证「需要审批」权限。请在插件设置中改为「RPC 优先 + CLI 降级」并连接本机 T3 Code；仅在你理解并接受高风险时才开启高风险开关。`
  - CLI 降级模式（现有）：`CLI 降级模式无法为与知识库重叠的项目保证「需要审批」权限。请点击重试恢复 RPC 连接；若接受风险，可在插件设置中开启高风险开关。`
    - 其中「请点击重试恢复 RPC 连接」与按钮顺序（重试在前、设置在后）一致，保留；高风险表述建议同微调为「仅在你理解并接受高风险时…」。
  - 更安全的替代做法：不把高风险开关写进横幅（只在权限弹层里保留设置入口），横幅文案改为 `…请点击重试恢复 RPC 连接，或在权限弹层把会话切换为「需要审批」。`；但现有测试 `tests/sidebar-view.test.ts:3577-3579` 只断言含 `CLI` 与 `需要审批`，改文案可行。是否保留高风险提示由产品决定；若保留设置按钮，建议至少保持「若接受风险…」的假设语气，不要用「开启高风险即可解决」这类推荐措辞。
  - 发送按钮 title 与权限弹层的对应文案（`ObsidianT3CodeView.ts:4663`、`:2741`）也应与横幅保持一致措辞，避免三处说法不一。

## 6. 可访问性检查清单

| 检查项 | 现状/证据 | 建议 |
| --- | --- | --- |
| 按钮语义与 label-in-name | 现有 3 处均为 `this.button(..., '打开设置', ...)` → `<button type="button">`（`:1397-1405`） | 横幅同样创建 `<button type="button">打开设置</button>`；`aria-label` 若加必须以 `打开设置：` 开头（§3.1） |
| `title` / `aria-label` | 权限弹层已有 `aria-label`（`:2762`）；模型/用量两处无 | 横幅按 `settingsHint` 同时设置 `title` 与 `aria-label`，悬停与读屏都能得到字段名 |
| 顺序与 tab 序列 | 创建顺序即 DOM 顺序（`:776-778`） | 创建顺序 `Retry → Settings → Link`；隐藏项 `hidden` 不进入 tab |
| 检查中/运行中 | 仅 Retry 会被 `disabled`（`:4637`） | 设置按钮始终可点 |
| 焦点保持 | `refreshBanner` 目前只改已有节点的属性/text（`:4633-4640`），不重建 | 设置按钮创建一次，`refreshBanner` 只切 `hidden`、`title`、`aria-label`；不要重建按钮节点 |
| 点击后焦点 | `openPluginSettings()` 调 `app.setting.open()` + `openTabById`（`:1601-1608`） | 交由 Obsidian 设置弹层接管焦点；关闭后是否回到原按钮需真机验证（`[推测]`） |
| live region | `role="status"` 在 `.t3c-banner` 容器（`:773`），新按钮将位于 live region 内；`refreshBanner()` 每次 `refreshControls()` 都无条件 `setText`（`:4635`, `:4752`） | 建议把 `role="status"` 移到 `bannerTextEl`（`<span class="t3c-banner-text" role="status">`），让按钮在 live region 之外；并仅在文本变化时 `setText`（`if (this.bannerTextEl.textContent !== banner.message)`），避免流式刷新期间重复播报（`[推测]`，需 NVDA/VoiceOver 验证） |
| 非颜色信号 | tone 仅改边框/文字颜色（`styles.css:425-426`）；无图标；`data-tone` 不暴露给 AT | 消息文本本身可理解，按钮不依赖颜色；可选加 `aria-hidden` 的警告/错误图标（`alert-triangle`/`alert-circle`），或保留现状（Nice） |
| 禁用态可见性 | `.obsidian-t3-code [hidden] { display:none !important }`（`styles.css:15`） | 沿用 `hidden`，不要仅靠 `visibility` 或空文本 |

## 7. 窄栏（240/300px）与视觉

- 布局：横幅在 `.t3c-composer-area`（`padding: 4px 10px 8px`，`styles.css:247-253`）内，父级 `.t3c-chat-col` 为 `overflow: hidden`（`styles.css:17-25`）。240px 侧栏时横幅内容宽约 `240 - 20 - 16 = 204px`（`[推测]`，按盒模型估算）。
- `.t3c-banner` 自身 `flex-wrap: wrap`，文本 `flex: 1 1 120px`（`styles.css:413-427`）；`.t3c-banner-actions` 是 `display:flex; gap:6px; flex-shrink:0` **不换行**（`:428`）。
- 3 项同现（`重试`+`打开设置`+外链，约 250px）在当前 resolver 契约下**不可达**：只有 `blocksVaultSend`（`sidebar-model.ts:429-436`）、waiting（`:437-444`）、failed（`:445-452`）分支带 `link`；而 `!ready`（`:401-407`）、`ready=true` 的 `input.error`（`:415-421`，即使视图算了 `safeLink` 传入，`ObsidianT3CodeView.ts:4603, 4612-4631`）与 `fallback-cli`（`:453-459`）分支都不设 `link`；`cliVaultBlock` 又要求 `!tab.thread`（`ObsidianT3CodeView.ts:4610`），所以带设置的 CLI Vault 阻断也无外链。2 项（`重试`+`打开设置` 约 120–130px，或 `重试`+外链约 170–180px）在 204px 内可容纳（`[推测]`，按常见主题字号/内边距估算）。
- 仍建议补防御规则（与 52 §2.5 一致）：一旦未来把设置入口扩展到带外链的分支（例如给 CLI 降级 + 既有非审批线程的 Vault 阻断传 `blocksVaultNeedsSettings`，该分支 `safeLink` 可存在），或大字号/缩放/主题按钮内边距更大时，`.t3c-banner-actions` 的 `flex-shrink: 0` + 不换行会溢出并被 `.t3c-chat-col`（`overflow: hidden`）裁切：`.t3c-banner-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px 6px; flex-shrink: 1; min-width: 0; }`。无需内联样式（遵守 `eslint-plugin-obsidianmd` / `lint:obsidian`）。可在 240px 实测时考虑仿 `.t3c-perm-actions button` 的紧凑高度（`styles.css:998`），但默认主题按钮高度与现有 Retry 一致更稳。
- 主题变量：横幅使用 `var(--text-warning)`/`var(--text-error)`/`var(--background-secondary)`/`var(--background-modifier-border)`（`:421-426`），浅/深主题由 Obsidian 主题变量决定；对比度未实测（`[推测]`，见 §11）。

## 8. README / Troubleshooting 一致性（Round 6 之后）

- 现状：`README.md:250-261` 与 `README.zh-CN.md:250-261` 共 8 行排障，两版逐行对称；254 行写「保存设置…然后点击横幅中的重试」，257/260 行逐字引用 `无法运行 T3 CLI…` 与 `请在插件设置绑定…`。README 未提及横幅会有「打开设置」。
- 需要同步的情形：
  1. 若采纳 §4 B 档文案：必须同步 `README.md:257, 260` 与 `README.zh-CN.md:257, 260`（以及 255 行若改协议句），并复跑 Round 6 的对称性/链接检查思路（两版行数、标题数、表格行数一致）。
  2. 建议（Nice/Should-doc）在排障表补一小段说明「配置类横幅的打开设置」：
     - EN（可加在 `## Troubleshooting` 表格前或 254 行末）：`When a configuration error banner shows **打开设置** (*Open settings*), it jumps directly to the T3-Codian settings tab; the tooltip names the field to fix (for example **T3 项目 ID** or **T3 CLI 路径**). Click **保存设置** (*Save settings*) and the panel re-checks automatically; **重试** (*Retry*) is only needed after changes made outside the plugin settings, such as registering the project in T3 Code or starting T3 Code.`
     - ZH：`配置类错误横幅会显示 **打开设置**，点击可直接打开 T3-Codian 插件设置页，悬停提示会标明需要检查的字段（如 **T3 项目 ID**、**T3 CLI 路径**）。点击 **保存设置** 后侧栏会自动重新检查连接；**重试** 仅用于在插件设置之外完成修复（如在 T3 Code 中登记项目或启动 T3 Code）后的重新连接。`
     - 若新增段落/表格行，两版需保持同结构；注意 254 行 "then click 重试" 的前提是用户已保存设置——可微调为「保存后侧栏会自动重试；如未恢复再点横幅中的重试」。
  3. 文档真实性：Round 6 的 `26-r6-readme-claims-audit.md`/`32-r6-qa.md` 中引用的旧错误字符串属历史报告，不必回改；但若改文案，新报告/QA 应以新字符串为准并更新 `docs/STATUS.md`、`CHANGELOG.md` `[Unreleased]`（项目流程要求）。

## 9. 优先级建议（Must / Should / Nice）

### Must（BL-004 验收所需）

1. **分类后再显示设置按钮**：`!ready` 不再一律 `true`；协议 v2 过旧（`discovery.ts:293-295`）、版本不匹配（`:298`）、服务未运行（`:243-254`）、远程网络错误（`remote.ts:42-70`）、重连/待确认/会话错误 → 不显示；配置类 C1–C10 → 显示（表见 §2.1–§2.2）。实现为 `classifySettingsHint(message)` + `StatusBanner.settingsHint?`（或 52 的 `showSettings` + `settingsHint`）：**先否定后正向**（协议/版本/回环校验否定短语优先返回 `undefined`，避免 `backend-manager.ts:246` 组合错误被误判），并为每个源消息及组合错误写正/负向单测。
2. **补齐 `ready=true` 的配置类 `input.error`**（C2/C3/C5）：远程缺「T3 项目 ID」、本地未匹配项目、发送期 `projectPath` 错误 → 显示设置；其它动作错误（缺笔记、上下文块、编辑失败）→ 保持无按钮、无重试。
3. **顺序与文案**：DOM/视觉顺序 `重试 → 打开设置 → 外链`；Retry 仍是 `.t3c-banner-actions` 第一个 `<button>`；可见文本 `打开设置`；设置按钮不 `disabled`；创建一次，`refreshBanner` 只切 `hidden = !banner?.settingsHint`（banner 为 null 时也复位为 hidden）。
4. **字段级 `title`/`aria-label`**：按 §3.1 映射，全部以 `打开设置：` 开头。
5. **Vault 分类**：RPC 通用阻断不显示设置；仅 CLI 专用阻断显示（显式标志 `blocksVaultNeedsSettings`，不靠文案猜）。
6. **CSS 换行防御（低成本，建议随本轮一并改）**：`.t3c-banner-actions` 增加 `flex-wrap: wrap; justify-content: flex-end; flex-shrink: 1; min-width: 0;`（`styles.css:428`）。当前 3 项同现不可达，故属防御性质；若实现时把设置入口扩展到带外链的分支则成为必需（§7）。
7. **回归测试**：分类器单测（每个正/负消息）、view 测试（配置错误显示按钮且点击打开设置并 `openTabById('t-three-codian')`、非配置横幅隐藏、banner 隐藏后按钮复位、`aria-label` 文案、无 `app.setting` 时不抛错）；更新 `tests/sidebar-model.test.ts:158-267, 433-471` 的 `toEqual`（若加必填字段）；`setupView` 补 `manifest.id`（`tests/sidebar-view.test.ts:610`）。

### Should

8. **仅 CLI 模式 Vault 阻断隐藏空操作「重试」**（§3.2/§5）：保留 auto 降级情形的 `重试`；仅 CLI 模式只留 `打开设置`（可加 `blocksVaultShowRetry` 输入或 `cliOnlyMode`）。
9. **文案 A 档字段提示**（§4.1）：3 条 `projectPath` 错误 + 目录解析到其他项目 + 未匹配项目 + 项目 ID/目录不一致 + 配对字段；其中未被 README 逐字引用的优先。
10. **Vault 阻断措辞保持风险中性**（§5）：`若接受风险，可开启高风险开关` → 可选 `仅在你理解并接受高风险时，才开启高风险开关`；`aria-label` 带 `（高风险默认关闭）`。
11. **live region 收窄与去重**：`role="status"` 移到 `bannerTextEl`，文本未变时不 `setText`（§6）。
12. **README 同步**：若采纳任何 B 档消息，更新两版 README 257/260（及 255）并验证对称；补一段 `打开设置` 排障说明（§8）。

### Nice

13. 协议过旧消息追加 `请升级 T3 Code 后重试。`（同步 README 255 两版）。
14. Banner tone 图标（`aria-hidden`）以提供非颜色信号；或保留文本语义即可。
15. 统一另外两处「打开设置」按钮的 `aria-label`/`title`（模型缺失卡、用量弹层）。
16. 设置页按 `settingsHint` 滚动/聚焦对应字段（`data-settings-hint` + `SettingsTab` 定位；本次不做，记为后续可发现性优化；同时可关注配对码区在 `保存设置` 按钮之后（`settings-tab.ts:63` vs `:88`）的既有顺序问题）。
17. 长期：类型化 `ConfigError(field)` 贯穿 `src/t3/*` 与 `check()`/`send()`，替代消息分类（并入 BL-014 / 52 的 R8-FU1）。

## 10. 测试与代码影响备忘（给实现者）

- `tests/sidebar-model.test.ts:155-268` 与 `:433-471` 用 `toEqual` 对整个 `StatusBanner` 做精确断言；若 `StatusBanner` 增加必填 `showSettings`，需改约 14 处；若改为可选 `settingsHint?` 且仅命中时出现，非配置分支的 `toEqual` 无需改动（更省且不易漏）。两种写法都要补新用例：C1–C10 每类至少一条（可用真实错误字符串）、协议/服务/网络/动作错误负向用例。
- `tests/sidebar-view.test.ts`：新增配置错误用例（如 `setupView({ projectId: 'invalid id', backendPreference: 'cli' })` 触发 `ObsidianT3CodeView.ts:2964-2966`，断言 `tone=error`、文本、按钮顺序 `['重试','打开设置']`、点击后 `app.setting.open` 与 `openTabById('t-three-codian')` 各一次且顺序正确、未误触重试）；在 `:664-730`、`:979-982` 断言设置按钮隐藏；`:1012-1058` fallback 场景（若按分类器，RPC 失败原因需为配置类如 `T3 服务地址不是有效的 URL` 才显示；模拟 `T3 Server 不可达 Bearer hidden-tok` 属运行时错误，不应显示设置——这正好是新增的负向断言）；`:3566-3599` CLI 阻断断言显示设置（以及若采纳 Should 8，断言 Retry 隐藏）。
- 现有测试依赖首按钮为 Retry 的位置清单：`tests/sidebar-view.test.ts:1055, 1263, 1382, 1386, 1390, 1858, 1876, 1889, 2037, 2325, 2371`（`[测试代码确认]`，未运行）。
- 夹具：`tests/sidebar-view.test.ts:610` 的 plugin mock 补 `manifest: { id: 't-three-codian' }`；点击用例注入 `app.setting = { open, openTabById }`；`tests/__mocks__/obsidian.ts:39-41` 的 `App` 无 `setting`，负向防御用例可依赖该现状。
- 若改错误字符串：`tests/discovery.test.ts:164`、`tests/rpc-backend.test.ts:259`、`tests/auth.test.ts:143` 均为子串匹配（`toThrow('…')`），追加字段名/后缀通常兼容，但仍以实跑为准。

## 11. 未验证问题 / 验证缺口（需隔离 Obsidian + 真实主题）

1. 240px / 300px 侧栏下 `[重试][打开设置][外链]` 与长中文消息的实际换行/裁切（本报告宽度为盒模型估算，`[推测]`）。
2. 浅/深主题下 `--text-warning`/`--text-error` 在 `--background-secondary` 上的对比度，及默认按钮在横幅内的实际高度/字号。
3. `app.setting.open()` + `openTabById('t-three-codian')` 在目标 Obsidian 版本（`minAppVersion 1.7.2`）是否稳定打开并聚焦插件设置页；关闭设置弹层后焦点是否回到横幅按钮（按钮若已隐藏则落点为何）。
4. NVDA/VoiceOver 对 `role="status"` 横幅（含按钮）在 `refreshControls()` 高频刷新下的播报行为；`setText` 去重与 live region 收窄后的改善幅度。
5. 完整键盘路径：Tab 到横幅 `打开设置` → Enter 打开设置 → Esc 关闭 → 焦点落点；设置保存后自动 `check()` 使横幅消失时的焦点行为。

## 12. 与 52 报告的关系

- 一致：顺序（Retry → Settings → 外链）、按钮文案 `打开设置`、`blocksVaultNeedsSettings` 显式标志、创建一次 + 永不禁用、CSS 可换行防御、测试夹具注意点、后续类型化错误方向。
- 本报告修改/补充 52 的建议：
  1. `!ready` 不应一律 `showSettings=true`（协议过旧/服务未运行/网络错误只给重试）。
  2. `input.error`（`ready=true`）不应一律 `false`（远程缺项目 ID、未匹配项目应给设置）。
  3. `fallback-cli` 应按降级原因分类，不一律 `true`。
  4. 增加字段级 `settingsHint` 以驱动 `title`/`aria-label`；`showSettings` 可由其派生。
  5. 仅 CLI 模式的 Vault 阻断隐藏空操作「重试」；Vault 文案保持高风险中性措辞。
  6. 补充 `projectPath` 三条短消息的字段提示、README 同步清单、live region 收窄与 `setText` 去重。
