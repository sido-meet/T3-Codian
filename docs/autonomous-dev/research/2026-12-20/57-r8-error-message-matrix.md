# 57 · 侧栏错误横幅可达文案矩阵与 `isConfigurationErrorMessage` 建议（Round 8）

- 基线：`feat/autonomous-dev` @ `6212f80`（2026-12-20）；只读源码梳理，未改源码、未启动 Obsidian 实测。
- 缩写：`V`=`src/ui/ObsidianT3CodeView.ts`，`SM`=`src/ui/sidebar-model.ts`，`BM`=`src/t3/backend-manager.ts`，`RPC-B`=`src/t3/rpc-backend.ts`，`RPC`=`src/t3/rpc.ts`，`CLI-B`=`src/t3/cli-backend.ts`，`ST`=`src/settings-tab.ts`；其余 `xxx.ts` 位于 `src/t3/`（另注者除外）。
- 置信度：`[源码确认]` 逐行读取；`[亲自验证]` 仅指第 4 节正则脚本自测；`[推测]` 已标注；未做真实 Obsidian 实测。

## 1 横幅入口与可达路径（`[源码确认]`）
- `V:4599-4642` `refreshBanner()`：`displayError` 在 `reconnecting` 时为 `connectionError ?? actionError`（`:4607-4608`），其余为 `actionError ?? (disconnected ? connectionError : undefined)`（`:4609`）；`fallbackReason` 仅在 `fallback-cli` 时取 `connectionError`（`:4604-4606`）。
- `SM:380-461` `resolveStatusBanner()` 优先级：`reconnecting`(397) → `!ready && (!checking || error)`(401，showRetry=true) → `hasUncertainDispatch`(408) → `error`(415，showRetry=false) → `threadError`(422，showRetry=true) → `blocksVaultSend`(429) → `waiting && !supportsApprovals`(437) → `failed`(445) → `fallback-cli && fallbackReason`(453)。`StatusBanner`（`SM:53-58`）只有 `tone/message/showRetry/link?`，当前无设置动作字段。
- `actionError` 写入：`check()` 捕获（`V:3006`）、`send()` 捕获（`V:4268`）、`button/iconButton` 捕获（`V:1401/:1412`）、`setActionError()`（`V:1419` 及 `:1945,1964,2540,3461,3750,3775,4167,4171,4221,4231,4286,4304,4896,4940`）。
- `connectionError` 写入：`BM:120,130,138,178,207,221,236,248,285`；`RPC-B:769` 置 `reconnecting` 并写 `连接中断，正在重连...`。`threadError` 写入：`V:2178`（订阅 error 事件）、`:2308/:2992/:3078`（`无法恢复会话。` 回退），来源 `RPC-B:584,653`、`CLI-B:219`。
- 组合模板：`BM:246` `${fallbackReason} CLI 降级同样不可用：${cliReason}`——两段内层文案会同时出现在一条横幅里，可拼接项不能用行首 `^` 锚点；空消息/非 Error 回退见第 3 节；`redactSensitiveText` 只替换 token/secret 片段，不破坏中文前缀。

## 2 文案矩阵
分类：`C`=配置/设置可修复（应显示「打开设置」）；`C*`=配置/环境边界（建议同时给重试与设置）；`T`=瞬态/运行时/上游（仅重试）；`G`=安全守卫/状态保护（不自动打开设置，必要时仅提示高风险开关或恢复 RPC）；`E`=环境/能力/版本限制（非瞬态，设置不可直接修复）；`N`=当前仅 Notice/弹层，不进横幅。
通道：`A`=`actionError`；`CE`=`connectionError`（→ displayError 或 fallbackReason）；`TE`=`threadError`；`BL`=横幅固定/自定义文案。

### 2.1 横幅固定文案与 View 层（`src/ui`）
| 文案（file:line） | 类 | 通道与说明 |
| --- | --- | --- |
| `SM:397 连接中断，正在重连...`（同 `RPC-B:769`） | T | CE → reconnecting 横幅 |
| `SM:404 本地 T3 Code 未连接。` | T | `!ready` 且无 error 时的回退 |
| `SM:411 上一条消息发送状态待确认，请点重试向服务端核对（不会重复发送）。` | T | 不确定发送固定文案（`UncertainWriteError` 被 `V:4261-4265` 转成此横幅，不显示原始错误） |
| `SM:432 使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。` | G | blocksVaultSend 默认文案 |
| `SM:440 等待处理，请在 T3 Code 中查看`；`SM:448 任务失败，请在 T3 Code 中查看详情` | T | waiting/failed 分支 |
| `SM:456 CLI 降级模式：${fallbackReason}` | T | fallback-cli + CE |
| `V:4625 当前为仅 CLI 模式：无法为与知识库重叠的项目保证「需要审批」权限。请在插件设置中改为「RPC 优先 + CLI 降级」并连接本机 T3 Code；若接受风险，可开启高风险开关。`；`V:4626 CLI 降级模式无法为与知识库重叠的项目保证「需要审批」权限。请点击重试恢复 RPC 连接；若接受风险，可在插件设置中开启高风险开关。` | G | BL `blocksVaultMessage`；含「插件设置」字样但属安全提示，勿被宽泛规则判为 C |
| `V:2777 无法取得当前知识库的本地目录。` | E | A（check/send/权限披露；非本地 Vault 无法由设置修复） |
| `V:2780 请输入 T3 项目绝对路径。`；`V:2782 无法访问 T3 项目目录。`；`V:2789 请使用当前知识库目录，或选择与知识库分离的项目。` | C | A（`T3 项目目录` 设置；2789 兼作目录边界） |
| `V:2942`/`:2965 请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。`；`V:2946`+`CLI-B:145 当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。` | C | A（check/CLI 绑定） |
| `V:1945 当前 Vault 不是本地文件系统，无法安装 Skills。` | E | A |
| `V:1964 Skills 安装失败。`；`V:2540 切换思考度失败。`；`V:3461 无法组装上下文。`；`V:4221`/`:4231 知识会话绑定保存失败。`；`V:4304 无法显示确认对话框，已阻止该操作。`；`V:4940 编辑写入失败。`；`V:3750`/`:3775 请先在编辑器中打开一篇笔记。`；`V:4873 请先打开要插入内容的 Markdown 笔记。` | T | A（非 Error 回退；4873 经 iconButton 包装） |
| `V:4167 本轮有 ${n} 条上下文无法读取（可能已删除、重命名或读取失败）。请移除条目后再发送。`；`V:4171 本轮有 ${n} 条上下文超出 ${budget} 字预算。请移除条目或清空上下文后再发送。` | T | A（ready=true 时 showRetry=false） |
| `V:4896 没有可应用的编辑提案。`（`errors` 内含编辑/提案错误）；`V:3006 无法检查 T3 连接。`；`V:4268 T3 请求失败。`；`V:4286 无法验证工作区权限。`；`V:1401`/`:1412 操作失败。`；`V:2308`/`:2992`/`:3078 无法恢复会话。` | T | A/TE（非 Error 回退） |
| `V:2192 throw new Error(initialError)`（重抛订阅 error 文案，来源 `RPC-B:584,653`、`CLI-B:219`） | T | TE |
| `V:1004 请先在编辑器中打开一篇笔记并定位光标。`；`V:1005 T3-Codian 侧栏尚未打开。`；`V:1007 T3-Codian 尚未连接 T3 Code，请稍候重试。`；`V:1042 当前项目还没有可插入的历史回复。` | N | 命令入口 Notice（`main.ts:235-243`） |
| `V:556 无法连接远程 T3 Code 服务，请检查地址、同 tailnet 连通与配对状态。`；`V:532 当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；请先切换为「RPC 优先 + CLI 降级」并保存后再配对。` | T / C | 配对流程 Notice（`ST:119-131`）；532 同 `BM:262` |
| `V:2019 读取会话失败。请检查本地 T3 Code 连接。`；`V:4949 T3 Code 连接已断开，写入已锁定。请重新连接后再次批准编辑。`；`V:4952 T3 Code 尚未就绪，写入已锁定。请等待连接恢复后再次批准编辑。` | N | 历史弹层空态/编辑 Modal 阻断提示 |

### 2.2 T3 后端错误源（`src/t3`）
| 文案（file:line） | 类 | 通道与说明 |
| --- | --- | --- |
| `discovery.ts:46 仅允许连接本机回环地址（127.0.0.1 / localhost / [::1]）的 T3 Code 服务。` | C | CE/A（runtime origin 非回环；可用 `T3 服务地址` 覆盖） |
| `discovery.ts:111 T3 CLI 启动器格式无效。`；`:115 T3 CLI 启动器包含非法的绝对路径或受限字符。`；`:127 T3 CLI 启动器文件过大。`；`:132 未识别的 T3 .cmd 启动器结构，拒绝以 Shell 执行。`；`:139 未通过 T3 .cmd 启动器头部校验。`；`:145 T3 .cmd 环境变量定义无效。`；`:151 T3 .cmd 运行模式标志校验失败。`；`:165 T3 .cmd 执行模板校验失败。`；`:172 T3 .cmd 可执行路径不一致。`；`:183 T3 .cmd 环境路径包含非法字符。` | C | A（经 `auth.ts:49` `parseT3CmdLauncher`；`resolveT3Home` 内吞掉，不直接达横幅） |
| `discovery.ts:244 未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。` | C* | CE/A（首因 T3 Code 未启动；次因 `CLI 路径` 导出错误 T3 home 或 `T3 服务地址`） |
| `discovery.ts:250 server-runtime.json 格式损坏。`；`:253 本机 T3 Code 服务进程未运行（server-runtime.json 已过期）。`；`:256 server-runtime.json 缺少合法的 origin 字段。`；`:298 本地 T3 Code 服务版本与运行时文件不匹配，拒绝连接。` | T/E | CE/A（重启 T3 Code；常与 CLI 错误拼接为 `BM:246`） |
| `discovery.ts:275 无法探测本地 T3 Code 服务（/.well-known/t3/environment）。`；`:282 远程 T3 Code 服务探测失败（HTTP ${s}）。`；`:283 本地 T3 Code 服务探测失败（HTTP ${s}）。` | T | CE/A |
| `discovery.ts:294 远程 T3 Code 服务不支持 Orchestrator 协议 v2。`；`:295 本地 T3 Code 服务不支持 Orchestrator 协议 v2。` | E/T | CE/A（升级/对齐 T3 Code 版本；仅远程地址填错时才与服务地址设置相关） |
| `remote.ts:26 T3 服务地址不是有效的 URL。`；`:29 T3 服务地址必须是 http(s) URL。`；`:32 T3 服务地址只能包含 origin（不能含用户名、密码、路径、查询或片段）。`；`:36 远程 T3 Code 服务必须使用 HTTPS（不支持明文 HTTP）。` | C | A/Notice（无效 URL 时 `BM:142-154` 判为 remote，不降级 CLI，直接进横幅） |
| `remote.ts:53 连接远程 T3 Code 服务超时（请检查同 tailnet 连通、主机在线与端口）。`；`:59 远程 T3 Code 服务证书校验失败（请确认 HTTPS 证书受系统信任）。`；`:65 无法解析远程 T3 Code 主机名（请确认两台设备在同一 tailnet 或已双向共享，并启用 MagicDNS）。`；`:71 无法连接远程 T3 Code 服务（请检查主机是否在线、Tailscale 端口映射与同 tailnet 连通）。`；`:73 无法连接远程 T3 Code 服务（请检查地址、同 tailnet 连通与 TLS 证书）。` | T | CE/A（远程连接失败，不降级） |
| `remote.ts:94 请输入配对码或配对 URL。`；`:100 配对链接格式无效。`；`:103 配对链接缺少 pairingUrl 参数。`；`:117 配对 URL 格式无效。`；`:120 配对 URL 不能包含用户名或密码。`；`:124 配对 URL 路径应为 /pair。`；`:130 配对 URL 的 token 编码无效。`；`:135 配对 URL 缺少 token。` | C | Notice（设置页/配对输入；`validateServerOrigin` 文案也可能在此抛出） |
| `auth.ts:47 指定的 T3 .cmd 启动器不存在。`；`:71 T3 CLI 启动器校验失败。`；`:113 无法启动 T3 CLI 进行鉴权。` | C | A（CLI 路径；spawn ENOENT） |
| `auth.ts:105 T3 鉴权命令超时。`；`:109 T3 鉴权输出超过大小限制。`；`:118 T3 CLI 签发短期会话失败。请确认本地 T3 Code 服务正在运行。` | T | A/CE |
| `auth.ts:164 会话校验失败（HTTP ${s}）。`；`:168 ${本地\|远程} T3 服务未认可签发的会话凭据。`；`:175 会话凭据缺少 orchestration:read 权限。` | T | A（本地横幅）；远程配对阶段落 Notice |
| `auth.ts:200 远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。` | C | CE/A（插件重载后内存会话丢失，远程连接必现） |
| `auth.ts:204 短期会话签发冷却中，请稍后重试。`；`:219 T3 CLI 未返回有效的短期访问凭据。`；`:246 T3 自动鉴权失败。` | T | A/CE |
| `auth.ts:209 未找到可用的 T3 CLI，无法自动签发短期会话；请在设置中使用配对码授权。` | C | A（CLI 路径/配对） |
| `auth.ts:263 请输入配对码。`；`:284 配对码兑换失败（HTTP ${s}）：配对码无效、已过期或已被使用。请重新在 T3 Code 生成配对码。`；`:303 配对码兑换失败。` | C | Notice（配对流程） |
| `auth.ts:288 T3 Code 未返回有效的 Bearer 访问凭据。` | T | Notice |
| `BM:172 配置的项目 ID 在服务端指向当前知识库目录，但与所填项目目录不一致；请对齐后再连接。` | C+G | CE/A（`VaultSecurityError`；设置对齐是修复路径） |
| `BM:205 远程 T3 Code 服务必须使用 RPC 模式，请将「后端连接模式」改为「RPC 优先 + CLI 降级」。` | C | CE/A（`ST:67` 为同义 Notice） |
| `BM:218 无法连接本地 T3 Code RPC 服务。`；`:245 T3 CLI 不可用。`；`:246 ${fallbackReason} CLI 降级同样不可用：${cliReason}`；`:283 无法连接远程 T3 Code 服务。` | T | CE/A（非 Error 回退/拼接模板） |
| `BM:262 当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；请先切换为「RPC 优先 + CLI 降级」并保存后再配对。` | C | Notice |
| `BM:313 当前连接不支持加载更早会话。` | E | N（`olderError`） |
| `BM:351 CLI 降级模式无法为与知识库重叠的项目保证「需要审批」权限（t3 CLI 会按 T3 Code 项目默认权限创建会话）。请恢复 RPC 连接；若你接受直接修改笔记的风险，可在插件设置中开启高风险开关后重试。` | G | A（`VaultSecurityError`；发送期 catch，含高风险提示） |
| `BM:413`/`:432 当前处于 CLI 降级模式，禁止通过 CLI 重放未确认的 RPC 消息；请先恢复 RPC 连接。` | G | A（send/retryFromBanner） |
| `BM:429 未找到需要重试的待确认发送记录。`；`:450 无法核对服务端消息状态，请稍后重试。`；`:455 等待校验期间 RPC 连接已断开，已阻止降级重发。`；`:504 当前连接不支持同步 T3 会话标签；本地笔记绑定仍可用。` | T/G/E | A（429-455 经 retryFromBanner；504 best-effort 吞掉） |
| `RPC-B:196`/`:216 尚未连接到${本地\|远程} T3 Code 服务。`；`:269 尚未发现${本地\|远程} T3 Code 服务。`；`:871`/`:893 T3 RPC 尚未建立连接。`；`:248 T3 HTTP v2 请求失败（HTTP ${s}）。`；`:259 无法获取 T3 WebSocket Ticket（HTTP ${s}）。`；`:263 T3 Code 返回了无效的 WebSocket Ticket。` | T | CE/A/TE |
| `RPC-B:285 连接${本地\|远程} T3 WebSocket 超时。`；`:305 无法建立 T3 WebSocket RPC 连接。`；`:311 T3 WebSocket 在握手完成前关闭。`；`:757`/`:762`/`:780`/`:818`/`:829`/`:847 T3 RPC 连接已被取消或替代。`；`:769 连接中断，正在重连...` | T | CE/A |
| `RPC-B:727 与${本地\|远程} T3 Code 服务断线且重连次数已达上限。` | T | CE→A（`onReconnectExhausted`→`handleRpcDropped`） |
| `RPC-B:584 会话订阅被服务端拒绝。`；`:653 重新同步会话失败。`；`:1007 T3 WebSocket 连接已断开，无法执行写操作。`；`:1014 T3 指令执行失败。`；`:1017 发送状态未知，请勿自动重发。`；`:1092 当前没有可中断的活动运行 ID。`；`:1138 T3 会话标签必须为单行且不超过 64 字符。` | T | TE/A（1138 吞掉） |
| `RPC-B:894 尚未解析当前 T3 项目，无法加载更早会话。` | C* | N（`olderError`；远程需 `T3 项目 ID`） |
| `RPC-B:1027 远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。`；`:1028 未匹配到已注册的 T3 项目，请在设置中填写项目 ID 或先在 T3 Code 中添加该项目目录。` | C | A（发送期；`ready=true` 时 showRetry=false，当前无任何按钮） |
| `RPC:28 T3 拒绝了请求。请检查项目、Codex 配置和配对权限。`；`:67`/`:124 T3 连接已中断。`；`:119 T3 请求已取消或超时。`；`:132 无法发送 T3 请求。` | T | A/TE/CE（28 为上游拒绝回退；不判配置，可选设置提示） |
| `cli.ts:14 T3 CLI 路径或参数包含 Windows 批处理不支持的字符。` | C | A（CLI 路径或项目路径/ID 含受限字符） |
| `cli.ts:27 T3 CLI 请求已取消。`；`:49 T3 CLI 响应超时。请在 T3 Code 中核对任务状态后重试。`；`:59 T3 CLI 返回的内容过大。`；`:70 T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册，再在 T3 Code 中核对任务状态。`；`:74 T3 CLI 返回的内容无法解析。请确认 CLI 与本地 T3 Code 的版本兼容。` | T | CE/A/TE |
| `cli.ts:65 无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` | C | CE/A/TE |
| `cli.ts:165 T3 CLI 未返回项目会话列表。`；`:183 T3 CLI 未返回会话 ID。`（=`CLI-B:276`）；`:194 T3 CLI 未返回会话状态。` | T | A/TE |
| `CLI-B:219 无法读取会话。`；`CLI-B:287 CLI 降级模式不支持停止正在运行的任务，请在 T3 Code 中处理。`；`:291 CLI 降级模式不支持在已有会话中切换模型。`；`:295 CLI 降级模式不支持修改会话运行权限，请在 T3 Code 中调整。`；`:299 CLI 降级模式不支持切换交互模式。`；`:303 CLI 降级模式不支持在侧栏响应审批，请在 T3 Code 中确认。` | T / E | A（219 为非 Error 回退；287-303 多数被 UI 能力位拦截） |
| `vault-guard.ts:56 无法解析目标路径。`；`:61 编辑目标必须位于当前 Vault 内，已阻止符号链接/junction 或越界路径。`；`:67 知识库目录安全保护：当项目目录与当前知识库重叠时，仅允许在「需要审批 (approval-required)」模式下发送消息。`；`:74 知识库目录安全保护：禁止将与当前知识库重叠的会话权限切换为非「需要审批」模式。` | T/G | A（56 编辑路径；61 编辑守卫；67/74 发送与权限切换守卫，UI 通常已禁用） |

### 2.3 非横幅 / 次要可达源（设置页、命令、编辑、Skills）
| 文案（file:line） | 类 | 通道与说明 |
| --- | --- | --- |
| `ST:67 远程 T3 Code 地址必须使用 RPC 模式，请将「后端连接模式」设为「RPC 优先 + CLI 降级」。`；`:102 请先输入一次性配对码。`；`:110 配对码或配对 URL 无效。`；`:114 当前为「仅使用 CLI 模式」...` | C | Notice（设置页保存/配对） |
| `ST:83 无法保存设置。`；`ST:131 配对失败。`；`ST:128 配对凭据已存入内存，但当前仍处于 CLI 降级模式（${fallbackReason}）。`；`main.ts:202 请先在右侧栏打开 T3-Codian 面板后再执行配对连接。`；`main.ts:241 无法打开历史回复选择器。`；`main.ts:251`/`:264 无法显示 T3-Codian 侧栏。` | T / N | Notice（202 修正=打开侧栏，非设置项；128 内嵌任意 connectionError） |
| `skills/install.ts:63 T3 工作区必须是绝对路径。` | C | A（`projectPath` 相对路径时经 `V:1964`） |
| `skills/install.ts:28`/`:31`/`:35`/`:39`/`:75`/`:82`/`:85 拒绝写入符号链接目录/非目录路径/工作区外路径/已被替换的 Skill 目录/符号链接文件/覆盖非文件路径：${path}` | G | A（经 `V:1964`） |
| `editing/apply.ts:30 无法验证 Vault 路径：当前 Vault 不是本地文件系统。`；`:65 未找到笔记：${p}`；`:74 笔记已存在，拒绝静默覆盖：${p}`；`:79 未找到要追加链接的笔记：${p}`；`:93 replace-selection 需要当前选区或提案中的 before 内容。`；`:122 编辑目标已不存在：${p}`；`:124 笔记已存在，已中止创建：${p}`；`:130 要追加链接的笔记已不存在：${p}`；`:133`/`:179 「${p}」已被外部修改，已中止创建与链接写入。请重新生成编辑提案。`；`:141 请先打开目标笔记，并在原文选区上应用替换。`；`:145 当前选区已变化，已中止写入。请重新生成编辑提案。`；`:154 「${p}」已被外部修改，已中止写入。请重新生成编辑提案。`；`:163 「${p}」的 Properties 已被外部修改，已中止写入。请重新生成编辑提案。`；`:190 笔记「${p}」已创建，但向「${p}」追加 wikilink 失败，且回滚新笔记失败；请手动检查。`；`:192 向「${p}」追加 wikilink 失败，已回滚新笔记「${p}」。`；`:198 不支持的编辑类型。`；`:210 无法创建父目录，路径已被文件占用：${c}` | T/G/E | A（经 `V:4896/:4940` 或 `edit-review-modal.ts:148-155` `fail` 回调） |
| `editing/proposals.ts:302 编辑内容不能为空。`；`:314 section 编辑缺少 heading 或 block anchor。`；`:320 未找到 ${heading\|block}「${value}」。`；`src/ui/edit-review-modal.ts:152 写入失败`（状态文本）；`:154 编辑写入失败。`（Notice 回退） | T | A/弹层/Notice |
| `context/obsidian-index.ts:258 未找到笔记：${path}`；`:263 未找到块引用：${path}#^${anchor}`；`:269 未找到 heading：${path}#${anchor}` | T | 被 `V:3630-3649` 吞掉转 `unavailable`，横幅显示 `V:4167` |
| 原始系统/浏览器错误（无固定中文）：Node `ENOENT/EACCES/EPERM...`、fetch `Failed to fetch` / `NetworkError when attempting to fetch resource.`、`Unexpected token ... is not valid JSON` | T | A/CE/TE（`[推测]`：`RPC-B:223` fetch 与 `httpJson` 未包裹；正则不匹配 → 仅重试） |
| `connection.ts:8,37,40-41,49,68,76,87,97,117`（`T3Connection`）与 `session.ts:96 当前会话无法发送消息。` | — | 仅测试引用（`tests/connection.test.ts`、`tests/session.test.ts`、`tests/chat-integration.test.ts`），生产代码只 `import type`，不达横幅 |

## 3 非 Error、空消息与 `displayError` 回退（`[源码确认]`）
- `V:3006` 非 Error → `无法检查 T3 连接。`；`V:4268` → `T3 请求失败。`；`V:1401/:1412` → `操作失败。`；`V:2308/:2992/:3078` → `无法恢复会话。`；`V:1964` → `Skills 安装失败。`；`V:2540` → `切换思考度失败。`；`V:3461` → `无法组装上下文。`；`V:4221/:4231` → `知识会话绑定保存失败。`；`V:4286` → `无法验证工作区权限。`；`V:4896` → `没有可应用的编辑提案。`；`V:4940` → `编辑写入失败。`。
- 后端/T3 非 Error 回退：`BM:218 无法连接本地 T3 Code RPC 服务。`；`:245 T3 CLI 不可用。`；`:283 无法连接远程 T3 Code 服务。`；`auth.ts:71 T3 CLI 启动器校验失败。`；`:246 T3 自动鉴权失败。`；`:303 配对码兑换失败。`；`RPC-B:584 会话订阅被服务端拒绝。`；`:653 重新同步会话失败。`；`:1014 T3 指令执行失败。`；`:1017 发送状态未知，请勿自动重发。`；`RPC:28 T3 拒绝了请求。请检查项目、Codex 配置和配对权限。`；`CLI-B:219 无法读取会话。`；通知侧 `ST:83 无法保存设置。`、`:110 配对码或配对 URL 无效。`、`:131 配对失败。`、`main.ts:241 无法打开历史回复选择器。`、`edit-review-modal.ts:154 编辑写入失败。`。
- `displayError` 为空串/undefined 时：`reconnecting` 分支 `SM:397` 回退 `连接中断，正在重连...`；`!ready && (!checking || error)` 分支 `SM:404` 回退 `本地 T3 Code 未连接。`（`error === ''` 且 `!checking` 也走此分支）；`ready === true` 且 `error === ''` 时 `SM:415 if (input.error)` 为假，不显示错误横幅。`check()` 开始清空 `actionError`（`V:2958`），`draftEl.oninput`/复制插入在 ready 时清空（`V:857-859,4868,4875`）；`reconnecting` 期间 `connectionError` 固定为 `连接中断，正在重连...`，会遮蔽 `actionError`。
- 发送期配置错误（`RPC-B:1027/1028`、`V:2780/2782/2789`）在 RPC 模式 `ready` 仍为 true，落到 `SM:415` 分支：`showRetry=false`，既无重试也无设置入口，是「打开设置」收益最高的场景。

## 4 推荐的 `isConfigurationErrorMessage` 规则
建议放在 `src/ui/sidebar-model.ts`（纯函数，便于单测），仅在 `tone==='error'` / `SM:401-428` 错误分支应用；不要对 `hasUncertainDispatch`、`blocksVaultSend` 分支或 `fallbackReason` 直接套用。`[亲自验证]` 下列 8 条正则经 Node 脚本对 50 条配置类文案（含拼接串）全部命中、110 条非配置文案零误报（未改仓库文件，仅验证匹配可分性）。

```ts
export const CONFIG_ERROR_PATTERNS: readonly RegExp[] = [
  // 项目 ID / 项目绑定
  /请在插件设置绑定.*项目 ID|解析到了其他项目|填写「T3 项目 ID」|未匹配到已注册的 T3 项目|配置的项目 ID 在服务端指向当前知识库目录/,
  // 项目目录 / 工作区
  /请输入 T3 项目绝对路径|无法访问 T3 项目目录|请使用当前知识库目录，或选择与知识库分离的项目|T3 工作区必须是绝对路径/,
  // T3 服务地址 / 回环限制 / 后端模式
  /T3 服务地址(?:不是有效的 URL|必须是 http\(s\) URL|只能包含 origin)|仅允许连接本机回环地址/,
  /远程 T3 Code 服务必须使用 HTTPS|远程 T3 Code (?:服务|地址)必须使用 RPC 模式|无法通过配对切换至 RPC 实时模式/,
  // 远程配对 / 鉴权配置
  /需要一次性配对码授权|未找到可用的 T3 CLI|配对码兑换失败|配对码或配对 URL|^请(?:先)?输入(?:一次性)?配对码|^配对(?:链接| URL)/,
  // CLI 路径 / Windows .cmd 启动器
  /请检查插件设置中的 CLI 路径|Windows 批处理不支持的字符|指定的 T3 \.cmd 启动器不存在|无法启动 T3 CLI 进行鉴权/,
  /T3 CLI 启动器|未识别的 T3 \.cmd 启动器结构|未通过 T3 \.cmd 启动器|T3 \.cmd (?:环境变量|运行模式|执行模板|可执行路径|环境路径)/,
  // 首启边界（C*）：如产品要求严格“设置可修复”可移除本行
  /未发现本机运行中的 T3 Code 服务/,
];
```

- 覆盖范围：`V:2780/2782/2789/2942/2946/2965`、`discovery.ts:46,111-183,244`、`remote.ts:26,29,32,36,94-135`、`auth.ts:47,71,113,200,209,263,284,303`、`BM:172,205,262`、`RPC-B:1027,1028`、`cli.ts:14,65`、`CLI-B:145`、`ST:67,102,110,114`、`skills/install.ts:63`。刻意不纳入：`server-runtime.json` 其余 4 条（重启 T3 Code，T）、`探测失败/无法探测`（T）、`不支持 Orchestrator 协议 v2`（E/T，仅远程地址错时才与设置相关）、远程网络/TLS 5 条（T）、`T3 CLI 未返回/内容无法解析/请求失败`（T）、`RPC:28`（上游回退，T）、`CLI-B:287-303`（能力限制，E）、`vault-guard` 4 条与 `BM:351`/`V:4625/4626`（G）、`V:2777`（E）、`RPC-B:894`（仅 `olderError`，C*，如需要可加 `/尚未解析当前 T3 项目/`）。
- 误判风险①：宽泛 `/插件设置|设置中|请.*设置/` 会命中安全提示 `BM:351`、`V:4625/4626`（“打开高风险开关/改为 RPC 优先”），绝不能作为规则。
- 误判风险②：宽泛 `/项目|配对|配置|CLI|路径|服务|连接|超时|鉴权|启动器/` 会命中 `RPC:28`（上游拒绝，含“项目、Codex 配置和配对权限”）、`CLI-B:287-303`（能力限制）、`auth.ts:118`（瞬态签发失败）与各类重试文案。
- 误判风险③：`/server-runtime\.json/` 会把格式损坏/已过期/缺 origin/版本不匹配等运行态错误误判为配置；只匹配 `未发现本机运行中的 T3 Code 服务`。`/不支持 Orchestrator 协议 v2/` 属版本/上游兼容，自动打开设置会误导；若必须纳入，只匹配 `远程 T3 Code 服务不支持`。
- 误判风险④：行首 `^` 仅用于 `^请(?:先)?输入…配对码`、`^配对(?:链接| URL)`（仅设置页解析，不会拼接）；`T3 CLI 启动器` 等必须无锚点，以匹配 `BM:246` 的 `… CLI 降级同样不可用：未识别的 T3 .cmd 启动器结构…`。
- 误判风险⑤：`isConfigurationErrorMessage` 若被用于 `blocksVaultMessage`/`fallbackReason`，需先限定 `tone==='error'`；`SM:456 CLI 降级模式：${fallbackReason}` 的前缀可能包住配置文案但语义是降级状态，不应自动弹设置。未来新增文案若复用 `CLI 路径`、`项目 ID`、`serverUrl` 等通用词描述瞬态/安全场景，需同步更新正则与测试；原始系统英文错误（fetch/fs/JSON）不被规则命中，保持仅重试；建议把矩阵中的 50/110 条作为表驱动单测固化。

## 5 关键结论
- 横幅错误只有一个主通道：`displayError`（`actionError`/`connectionError`）或 `threadError`/`fallbackReason`；T3 后端几乎所有 `throw new Error` 文案都能经 `check`/`send`/按钮包装进入横幅，`BM:246` 会把 RPC 与 CLI 两段错误拼在同一消息里。
- 配置类文案共 50 条（含 8 条设置页 Notice 配对输入与 1 条 C* 首启文案），集中在五类：项目 ID/目录绑定、T3 服务地址与后端模式、远程配对、CLI 路径/.cmd 启动器、远程缺项目 ID；其余约 110 条为瞬态/上游/安全/环境。8 组锚定短语正则即可覆盖全部配置类文案且零误报（Node 自测）；必须避开宽泛词与 `^` 锚点误用，并把配置类/非配置类样例固化为单测。
- 当前 `ready=true` 的 `error` 分支 `showRetry:false`；发送期配置错误（如远程缺 `T3 项目 ID`）当前没有任何按钮，应优先在这些分支补「打开设置」。
- 安全守卫（`vault-guard.ts:67,74`、`BM:351`、`V:4625/4626`）以及含高风险开关提示的文案必须排除在自动「打开设置」之外，保持“用户控制写入”的边界表达。

## 6 建议 Backlog 项（7 项评分：U/I/E/F/D/M/R；Priority = U×I×E×F/(D+M+R)）

| ID | 任务 | U | I | E | F | D | M | R | Priority |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BL-004a | 实现 `isConfigurationErrorMessage`（本报告 8 组规则）+ `StatusBanner` 设置动作 + 50/110 表驱动单测 | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** |
| BL-004b | 「打开设置」深链并高亮/滚动到对应字段（`T3 项目 ID`/`项目目录`/`服务地址`/`CLI 路径`/`后端连接模式`/配对输入） | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **10.80** |
| BL-004c | 为 C* 首启文案补“启动 T3 Code 或填写 T3 服务地址”指引，并与 BL-057 对齐 | 4 | 3 | 0.9 | 4 | 1 | 1 | 1 | **14.40** |

- 理由（各一行）：BL-004a 直接解除首屏/远程重载的配置卡点且可测试、风险低；BL-004b 缩短“打开设置后还要自己找字段”的剩余摩擦；BL-004c 让“未发现本机运行中的 T3 Code 服务”等文案说明真正原因而不是只让用户重试。

## 7 待验证问题
- C* 与 E 边界需产品拍板：`未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）` 是否显示「打开设置」，以及协议 v2 不兼容是否只匹配远程变体？
- 远程模式每次插件重载都会命中 `auth.ts:200`（内存会话不持久是既定设计）；是否改为自动尝试恢复配对弹窗/设置页，而非首屏错误横幅？`BM:172`（项目 ID 指向知识库但目录不一致）是 `VaultSecurityError` 但唯一修复是设置对齐，是否允许其触发「打开设置」按钮，需与安全评审确认。
- 真实 Obsidian 240px 窄栏下「重试 + 打开设置 + 在 T3 Code 中打开」三按钮布局/焦点顺序/a11y 未实测（`[推测]` 可能换行或挤压）；服务端透传的英文 Effect 错误与浏览器 `Failed to fetch` 的真实样本未采样，需隔离测试库采集后确认是否需额外分类。
