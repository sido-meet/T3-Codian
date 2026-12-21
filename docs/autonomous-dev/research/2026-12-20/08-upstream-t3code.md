# T3 Code 上游能力复查（Issue #60 与 RPC v2 兼容性）

> 日期：2026-12-20；角色：T3 上游能力研究员（只读；未改源码/测试/配置，未 commit/push，未触碰真实 Vault）。
> 证据等级：**[亲自验证]** = 本机命令/RPC 实跑结果；**[源码确认]** = 上游仓库源码；**[文档描述]** = 项目/上游文档；**[推测]** = 推断。

## 1 版本与来源

- 本机运行版：`t3 v0.1.18-nightly.20261219.6491` [亲自验证]（`cmd //c "t3.cmd --version"`；`server-runtime.json` 安全字段 pid=29340、origin=`http://127.0.0.1:3773`、serverVersion 同值）。
- 本机 `/.well-known/t3/environment`：`orchestrationProtocolVersion: 2`、`databaseMigration: 168`、`capabilities` 共 **101** 项、`alwaysOn: true`、platform windows/x64 [亲自验证]（对比 ADR-0003 的 0.1.13：protocol 2、migration 119、85 项）。新增含 `projectSettingsOverrides`、`agentMcpServerUpdates`、`wsAckWindow: 4`、`accessTokenRenewal`、`mcpApprovalCodes`、`mcpHostedApproval`、`threadForceStop`、`skills` 相关等。
- 旧源码镜像：`.research_repos/t3code` @ `70e4319d`（2026-11-17 22:36 -0800，`fix(web)... #38458`）[亲自验证]；该镜像无 `packages/contracts/src/agentTools.ts`，`thread.create` 无 `toolOverrides` [源码确认]。
- 上游仓库：https://github.com/pingdotgg/t3code（MIT，`main` 在核查时 `16580d27599c` 2026-12-19 19:49 -0800）[亲自验证 via gh api]。自 2026-11-17 以来约 **9,466** 个 commit（`gh api .../commits?since=...` Link last page）[亲自验证]。
- Releases：最新稳定 `v0.1.17`（`7d83e0cad934`，2026-12-19T03:06:50Z）；最新 nightly `v0.1.18-nightly.20261220.6504`（`67ee179b5bcf`，2026-12-20T03:49:51Z）；本机 6491 对应 `fcd16695803e`（2026-12-19T21:19:31Z）[亲自验证]（https://github.com/pingdotgg/t3code/releases）。
- 关键能力来源 commit：
  - `5f6bbfe579`（2026-11-29）`feat(server): MCP servers and skills per thread, with settings defaults (#45175)` [亲自验证 commit 元数据]
  - `610aacf91c`（2026-11-29）`feat(server): agents add or switch an MCP server for one project (#45362)` [亲自验证]
  - `be12c40832`（2026-12-05）`feat: manage MCP servers in Settings → Tools, and import them from agents (#47948)` [亲自验证]
  - `8532924644`（2026-12-05）`feat: Labs MCP gateway serves T3-signed-in MCP servers to every agent (#47943)` [亲自验证]
- 本机 CLI 子命令现含 `thread configure`、`workflow *`、`browser *`、`environment *`、`policy *`、`triage`、`connect`、`theme`、`trace`、`doctor` 等；`t3 mcp` 仍仅 `url`（无注册子命令）[亲自验证]（`t3 <cmd> --help`）。

## 2 Issue #60 桥接路径逐项核验

候选 1：**T3 上游支持 per-thread 外部 MCP server / 插件工具提供者** → **部分解封，但核心缺口仍在**
- `thread.create` 现含可选 `toolOverrides: { mcpServers?: Record<string,bool>, skills?: Record<string,bool> }`（`orchestrationV2.ts:3557-3571`；`agentTools.ts:153-157`），并有新命令 `thread.tool-overrides.set`（`orchestrationV2.ts:3710-3714`）[源码确认]。语义仅“开关 settings 已定义的 server/skill，**不定义**新 server”（`agentTools.ts:151-157` 注释）[源码确认]。
- 仍无 `mcpServers[]` 内联定义、无 `toolProvider`/插件工具回调字段；全仓 `toolProvider` 仅维护解析器无关命中 [源码确认]；`McpSessionRegistry` 仍为 T3 自身 `/mcp` 会话 registry（token scope 绑定 thread/providerSession）[源码确认]。
- 结论：插件无法“注册一个工具，Agent 即刻调用”；per-thread 仅能开关既有 MCP/skills。**不作为 #60 首选路径**。

候选 2：**插件随包提供本地 MCP server，用户在 T3 中注册** → **已可行，推荐作为解封路径**
- T3 原生支持 managed MCP servers：环境级 `settings.mcpServers`、项目级 `projectSettingsOverrides[projectId].mcpServers`，transport 为 `stdio`（command/args/env）或 `http`（url/headers/oauth），支持 secret store 脱敏与导入 agent 自身配置（`packages/contracts/src/agentTools.ts:11-180`；`settings.ts:1280-1340,1764,2486-2570`）[源码确认]。
- 注入方式：`ProviderSessionManager.ts:616-690` 解析 settings/project/thread `toolOverrides`，与内置 `t3-code` 一并传给每个 provider session，**不写 provider 自身配置文件**（`agentTools.ts:11-17` 注释）[源码确认]。
- 用户面/Agent 面管理：Settings → Tools UI；T3 MCP 工具 `t3_mcp_servers_read` / `t3_mcp_server_update` 可按 environment/project 增删改 server（`apps/server/src/mcp/toolkits/environment/handlers.ts:337-383`）[源码确认]。写设置需 `settings:write`；带 transport 的 MCP server 写入需 **`providers:manage`**（`settings.ts:2520-2556` `requiredScopesForServerSettingsPatch`）[源码确认]，T3-Codian 当前仅申请 `orchestration:read` + `orchestration:operate`（`src/t3/auth.ts:9`）。
- 实机验证：本机 settings 的项目覆盖里已有 stdio server `agy-fast`；以仅含 `orchestration:read` 的短期会话调用 WS RPC `tools.list {projectId}`（临时 session 已 revoke）返回 `mcpServers: [{name:"agy-fast", definedBy:"project", enabled:true, summary:"node ...mcp-server.mjs"}]` 与 skills 数组 [亲自验证]。
- 结论：**#60 可由“阻塞”改为“有条件解封”**——必须由用户在 T3 Settings → Tools 显式登记（或明确授权插件申请 `providers:manage` 写设置），插件不得静默改配置；注册后工具调用走 T3 既有 MCP 审批/事件通道（tool call 以 MCP tool 形式出现在 turn items/审批流）。

候选 3：**伴随 CLI + 本地 HTTP 服务，由 Agent 通过 shell 调用** → **仍可行但降级**
- Provider 仍可执行 shell；此路径工具显示为 shell 命令且审批/结构化弱。既然候选 2 已可行，仅保留为兼容旧版 T3（< 0.1.18）的降级方案 [推测]。

候选 4：**没有可行路径** → **不再成立**
- 候选 2 已在 0.1.18-nightly.20261219.6491 上实机验证 `tools.list` 与项目级 stdio MCP server 生效 [亲自验证]；ADR-0006 的“上游未暴露”结论需修订（不改源码，仅报告）。

## 3 新增能力 / 兼容风险

**新增能力（可做）**
- `tools.list`（`WS_METHODS.toolsList="tools.list"`，payload `{threadId?|projectId?}`，返回 `{mcpServers[], skills[]}`；`packages/contracts/src/rpc.ts:650,1026-1030`）[源码确认]；以 `orchestration:read` 实测成功 [亲自验证]。可支撑 #57 能力面板真实显示 thread/project 可用 MCP 与 skills。
- `tools.agentMcpServers` 列出 agent 自身配置中的 MCP server（供导入）[源码确认]。
- `thread.create.toolOverrides` 与 `thread.tool-overrides.set`：per-thread 开关 MCP/skills [源码确认]；`thread.*` 事件新增 `thread.tool-overrides-updated` [源码确认]。
- Skills 原生管理：环境 `disabledSkills`、项目覆盖、thread 覆盖；`tools.list` 返回每 skill 的 `providers[]` 与 `enabled`（实机返回大量 skills + provider 映射）[亲自验证/源码确认]；与 ADR-0008 的 Knowledge Skills 可整合。
- 审批增强：`approval_request` turn item 新增 `options[]`（`ProviderApprovalOption`：decision/label/warning/scope）、`fullAccessOverride`、`appName`、`pushHooks`（`orchestrationV2.ts:2312-2328`）[源码确认]；`runtime-request` kind 新增 `mcp-elicitation`、`dynamic_tool_call`、`user_input`、`auth_refresh`（`providerPolicy.ts:47-55`；`orchestrationV2.ts:1584-1608`）[源码确认]。
- 推理内容：turn item 新增合法类型 `reasoning`（text/streaming/textOmitted，`orchestrationV2.ts:2237-2246`）[源码确认]；当前客户端仅渲染 `assistant_message` 流，未单独展示 thinking。
- 新事件：`thread.created`（payload 为完整 AppThread）、`thread.pull-request-link-updated`、`subagent.updated`、`plan.updated`、`checkpoint.rollback-requested`、`context-handoff.updated`、`context-transfer.created/updated` [源码确认]；`orchestration.forceStopThread` RPC [源码确认]。
- CLI 降级增强：`t3 thread start --provider/--model/--option/--output-schema/--wait/--json`、`t3 thread configure --provider/--model/--option` [亲自验证 help]。
- 模型描述符：`ProviderOptionDescriptor` 的 `role` 扩为 `"reasoning" | "mode"`；`ProviderOptionChoice` 带可选 `description`（`model.ts:10-44`）[源码确认]；`ServerProviderSkill` 增 `displayName/shortDescription/userInvocationOnly/userInvocable` [源码确认]。

**兼容风险**
1. `wsAckWindow` 新能力（实机值 4）[亲自验证]；当前客户端逐 `Chunk` 立即回 `Ack`（`src/t3/rpc.ts:98-101`）[源码确认]，不受窗口限制影响；若未来实现批量 Ack 需读该字段。
2. 配置压缩是 opt-in：仅当请求 `modelCapabilityProfiles: true` 才返回 `compactSnapshot` + `modelCapabilityProfiles`（`ws.ts:800-900,2624`）[源码确认]；本客户端 `subscribeServerConfig({usageLimitSources:true})` 未开启（`rpc-backend.ts:510`）[源码确认]，当前安全；如开启需同步扩展 `protocol-v2.ts` 解析 profile 表。
3. `role: "mode"` 与部分 provider 选项可能改变审批行为（可跳过审批的 session mode）[源码确认注释]；`protocol-v2.ts:117-123` 会把非 reasoning 描述符放入 `extraOptions` 并在 UI 呈现开关/选择（`ObsidianT3CodeView.ts:2523-2532`、`sidebar-model.ts:141`）[源码确认]。与 Vault 安全“重叠目录仅允许 approval-required”（`vault-guard.ts:52-63`）存在潜在冲突 [推测]：建议在 UI/发送前拦截未知 `mode` 选项或明确告警。
4. 审批 UI 未消费新字段：`parseRuntimeRequest` 不读 `detail`（新契约本无 `detail`，依赖 turn item 关联），`approval_request.options/warning/fullAccessOverride` 未解析；respond 仍仅传静态 decision/feedback/answers（`rpc-backend.ts:1121-1137`）[源码确认]；对 `user_input`/`mcp-elicitation` 仅做通用卡片，体验受限但不会崩溃。
5. `thread.created` 进入 `evType.startsWith('thread.')` 分支做浅合并（`protocol-v2.ts:1023-1037`）[源码确认]；其 payload 是完整 AppThread，字段兼容当前解析，但缺少 `toolOverrides/group/workflowRun` 等新字段透传。
6. 未知事件（`subagent.updated`、`plan.updated`、`context-*` 等）在 `event` 分支安全忽略并推进序号（`protocol-v2.ts:876-1041`）[源码确认]；`unknown-event` 亦推进序号 [源码确认]。
7. 鉴权：`.cmd` 启动器仍为 14 行模板；`t3 auth session issue --scope/--ttl/--json` 与 `POST /api/auth/websocket-ticket/rpc`（实测 200，返回 `ticket/expiresAt`）均未变 [亲自验证]；新增 scope `relay:configure`，`providers:manage`/`settings:write` 本就存在 [亲自验证 help/源码确认]。ADR-0003 的发现/签发/WS 流程继续可用。
8. `thread.stop`/`run.interrupt`/`message.dispatch` 契约仍在且字段兼容 [源码确认]；新增 `orchestration.forceStopThread` 可选接入。

## 4 建议 BACKLOG 任务（7 项评分 + Priority 公式）

`Priority = 用户价值(V) × 影响范围(I) × 证据可信度(E) × 定位契合度(F) / (开发成本(D) + 维护成本(M) + 风险(R))`，各维 1–5（E：实测 5、源码 4、推测 2–3）；数值为本调研初评，待主循环去重。

| ID | 任务 | V | I | E | F | D | M | R | Priority | 依据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | **#60 路径 2 解封与只读原型**：插件随包提供 stdio 只读 MCP server（先 `search_notes` + `get_backlinks`，路径经 VaultSafetyGuard），用户在 T3 Settings → Tools 按项目登记；`tools.list` 探测可用性并在侧栏展示；文档说明不静默改配置 | 5 | 4 | 5 | 5 | 4 | 3 | 3 | 50.0 | 候选 2 已实机验证；需设计 Obsidian 插件目录内独立 MCP 入口文件（非 main.js） |
| T2 | **RPC 消费 `tools.list` 能力面板联动 (#57)**：按 thread/project 展示实际可用的 MCP servers 与 skills（provider 映射、启用态），处理老服务端无该方法降级 | 3 | 3 | 5 | 5 | 2 | 1 | 1 | 56.3 | 已实测 `orchestration:read` 可调用；改动小 |
| T3 | **协议兼容加固与夹具更新**：以 0.1.18-nightly.20261219.6491 抓取 environment/tools.list/新事件/审批样例；适配 `role=mode` 安全拦截、approval `options/warnings`、reasoning turn item、`thread.created`/新事件回归测试 | 4 | 4 | 5 | 4 | 3 | 2 | 2 | 45.7 | 第 3 节风险 3/4/5/6；防未来 nightly 回归 |
| T4 | **审批卡片升级**：渲染 provider `options`/warning/fullAccessOverride；支持 `user_input`/`mcp-elicitation` 的 `answers` 交互与 `not_resumable` 原因提示 | 4 | 3 | 4 | 4 | 3 | 2 | 2 | 27.4 | 契约已确认；需 UI 与 store 改动 |
| T5 | **per-thread MCP/skills 开关**：发送/新建 thread 时透传 `toolOverrides`，空闲 thread 用 `thread.tool-overrides.set`；只做开关不做定义 | 3 | 3 | 5 | 4 | 3 | 2 | 2 | 25.7 | 契约已确认；依赖 T2 数据 |
| T6 | **向上游提议最小缺口**（可选，需用户授权才能发外部 Issue/PR）：`thread.create` 接受受用户确认的内联 `mcpServers[]`/插件工具提供者回调 | 4 | 4 | 4 | 5 | 4 | 4 | 3 | 29.1 | 仅当产品坚持零配置桥接；当前不得自行对外提交 |
| T7 | **CLI 降级增强**：利用 `t3 thread start/configure --option` 暴露思考度与会话内模型/选项切换（仅 idle），补 CLI 判定 | 3 | 2 | 5 | 3 | 2 | 2 | 1 | 18.0 | help 实测；收益仅限降级模式 |
| T8 | **可选 compact config**：`modelCapabilityProfiles` 解析与请求开关（减负载） | 2 | 2 | 5 | 3 | 3 | 2 | 2 | 8.6 | 当前未 opt-in，低优先 |

## 5 未验证问题

- Issue #60 的最终原型形态：插件发行包只有 `main.js`/`manifest.json`/`styles.css`（Obsidian 目录规范），stdio MCP server 需独立脚本文件并由 `node` 拉起；是否随插件发布额外 `.mjs`、其相对路径/跨平台启动、卸载清理与 token/路径防护，尚未设计验证 [推测]。
- T3 对项目级 stdio MCP server 的审批是否走 `approval_request`/`runtime-request`、还是 `mcpApprovalCodes`/`mcpHostedApproval` 的独立流程，未在实机触发一次只读工具调用验证 [源码确认存在能力，行为未实测]。
- `providers:manage` 写 `projectSettingsOverrides[].mcpServers` 在 0.1.18-nightly 实测（未写入本机 settings，保持只读）[未验证]。
- 上游 `main` 与本机 6491 的偏移（3 个 nightly，约 100+ commit）中是否存在未读到的协议破坏性变更；建议每次升级用环境能力表 + 夹具回归 [推测]。
- `thread.created` 事件实机载荷、`reasoning` item 在大模型流中的实际字段与频率未抓取样本 [未验证]。
