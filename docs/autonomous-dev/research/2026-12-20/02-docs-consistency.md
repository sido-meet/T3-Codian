# 02 — 文档与代码/配置一致性审计（2026-12-20，第 1 轮）

基线：`origin/main` @ `510c56c`（release `0.3.2`）。仅做只读审计，未改源码/测试/配置，未触碰真实 Vault。

## 1. 范围与方法

- 范围：`README.md`、`README.zh-CN.md`、`docs/PRD.md`、`docs/ARCHITECTURE.md`、`docs/TESTING.md`、`docs/WORKFLOW.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`docs/STATUS.md`、`skills/*/SKILL.md`（另核对 `docs/adr/README.md`、ADR-0002/0007/0009、`.github/PULL_REQUEST_TEMPLATE.md`）。
- 对照：`package.json`、`manifest.json`、`versions.json`、`scripts/*`、`.github/workflows/*`、`src/**`、`tests/**` 与基线日志 `.baseline-*.log`。
- 方法：逐文件通读 + 关键符号/数字 grep；Node 一次性脚本核对相对链接与图片（无缺失；仅 4 处 `file:///E:/...` 绝对链接）；`sync-skills.mjs` 生成内容与 3 个 `SKILL.md` 一致（`literature-review`/`project-resume`/`knowledge-audit` 均匹配）。未重跑测试/构建，避免写入工作区。
- 版本事实：`manifest.json:4`、`package.json:3`、`versions.json:2-4` 均为 `0.3.2` / `minAppVersion 1.7.2`；`main.js` 基线 273,020 B（`.baseline-build.log`；`bundlePolicy.mjs:6` 上限 294,912 B）；基线测试 35 文件 / 263 用例（`.baseline-test-ps.log:50-51`）；命令 4 个（`src/main.ts:163-184`）；设置页 10 项（`src/settings-tab.ts:23-118`）。

## 2. 发现（按用户可能被误导程度降序）

### P0 — 直接误导用户行为/安全预期的失实描述

1. **[事实错误][源码确认] 重叠 Vault 时“阻止需要审批的发送”说反了。** `README.md:181` / `README.zh-CN.md:181` 写“non-approval runtime modes are rejected and sends that require approval are blocked / 需要审批的发送会被阻止”。实际在重叠且未开启高风险时，被阻止的是**非 approval-required 模式**的发送：`src/ui/ObsidianT3CodeView.ts:4392-4403`（`runtimeMode !== 'approval-required'` 即 `threadBlocksSending`）与 `src/t3/backend-manager.ts:281-285,410-416`。同页 `README.md:201` 的排障说明却正确（保持 approval-required 可发送），用户会误判可用模式。
2. **[事实错误][源码确认] 重叠项目的解锁方式写错。** `README.md:141` / `README.zh-CN.md:141` 称“非审批模式会被阻止，除非在 T3 Code 中调整项目本身”。实际重叠时无论 T3 项目默认如何，只有设置项 `allowVaultNonApproval` 可解锁：`src/ui/ObsidianT3CodeView.ts:2646-2697,4384-4390`、`src/settings-tab.ts:48-51`；T3 侧重配无法绕过 `VaultSafetyGuard`（`backend-manager.ts:281-284,410-416`）。且与 `README.md:53,170` 自相矛盾。
3. **[事实错误/过时][源码确认] “只读访问笔记/只读访问笔记”已不成立。** `README.md:178` / `README.zh-CN.md:178` 标题与正文“Read-only note access / 只读访问笔记 … 插件不会自行改写笔记”与 0.3.0 原生编辑协议冲突：`README.md:34,45`、`CHANGELOG.md:39`；代码会写笔记——`src/editing/apply.ts:147,154-163,170-196`（`replaceRange` / `vault.process` / `processFrontMatter` / `vault.create`）。应改为“默认只读；经 Diff 逐项批准的 `t3c-edit` 才会写入”。
4. **[遗漏/隐私披露][源码确认] “库外不访问其他文件”漏报 Skills 写入与持久化元数据。** `README.md:184` / `README.zh-CN.md:184` 结尾“No other files outside the vault are accessed”。但 Skills 安装会写入 `<workspace>/.agents/skills/<id>/SKILL.md`（`src/skills/install.ts:52,71,92-93`；UI 确认框 `ObsidianT3CodeView.ts:1927-1935`；`CHANGELOG.md:40`；ADR-0008），当 `projectPath` 在 Vault 外即写到库外。另 `README.md:180` 仅列“tabs, drafts, note paths”，实际 `data.json` 还持久化 `knowledgeSessions`（含 decisions/openQuestions/outputs 路径）与 `editAuditLog`（路径/时间/结果），快照还含模型选择与 contextMode（`src/main.ts:55-61,116-133`；`src/ui/session-snapshot.ts:31-43`）。
5. **[事实错误][源码确认] “决策/未解决问题附着在知识对象”未实现。** `README.md:35` / `README.zh-CN.md:35` 称“Decisions, open questions, and approved outputs stay attached”；`skills/project-resume/SKILL.md:12` 也把 decisions/open questions 列为输入。实际只有“已批准产出”会被记录：`ObsidianT3CodeView.ts:4800-4810` 调用 `recordKnowledgeOutput`；`decisions`/`openQuestions` 仅在 `src/sessions/knowledge-sessions.ts:103-105,133-135` 被初始化/清洗，全仓无任何写入路径（grep 仅这些位置）。README 应只声明 approved outputs，或实现后再写。
6. **[事实错误/过时][源码确认] CHANGELOG 0.2.2 的 `versions.json` 陈述与仓库不符。** `CHANGELOG.md:71`：“added `versions.json` mapping `0.2.2` to `1.7.2`”。实际 `versions.json:2-4` 仅有 `0.3.0/0.3.1/0.3.2`；`docs/STATUS.md:330` 曾记录加入，但 `STATUS.md:413` 记录已移除未发布条目。虽然该节标为 `Not published`，仍建议注明“该条目随后在 0.3.0 发布前移除”。

### P1 — 状态/流程文档与发布事实脱节

7. **[过时][亲自验证] `docs/STATUS.md` 顶部“当前状态/验证记录”仍停在 MVP。** `docs/STATUS.md:1-19` 标注 2026-11-26、47 测试、约 157 KiB，标题却是“当前状态/验证记录”；最新事实是 0.3.2、35 文件/263 测试、`main.js` 273,020 B（`STATUS.md:454-462`、`.baseline-build.log`、`manifest.json:4`）。追加式文档可保留历史，但需在顶部标注“历史快照，最新见文末”或维护 Current 指针。
8. **[遗漏/不一致][文档描述+源码确认] 0.3.1/0.3.2 发布结果未回写，release report 缺失。** `STATUS.md:450,462` 仍写“待用户执行…打 tag”；但 `CLAUDE.md:69`、`docs/autonomous-dev/GOAL.md:11`、`STATE.md:9` 均声明最新 release 为 `0.3.2`（2026-12-20）。`CONTRIBUTING.md:97` 要求核对 `docs/releases/` 对应版本发布报告，但该目录只有 `2026-11-28-m7-m8-acceptance-report.md` 与 `2026-12-19-v0.3.0-release-report.md`，无 0.3.1/0.3.2 报告；也没有 append 合并 PR #80/#81 与发布完成记录。
9. **[过时][源码确认] `docs/ARCHITECTURE.md` 的模块/类/接口大多已不存在。** 目录 `src/connection/`、`src/session/`、`src/security/`（`ARCHITECTURE.md:92,110,123`）不存在；`EditorContextBridge`、`T3ConnectionManager`、`T3WebSocketClient`、`DPoPTokenBroker`、`SessionController`、`TurnController`、`IT3ConnectionService`、`ISessionService` 等（`ARCHITECTURE.md:84-88,93-107,187-205`）在 `src/`/`tests/` 无定义；`@noble/hashes` 与 `@effect/schema`（`ARCHITECTURE.md:56,136`）不在 `package.json:17-29`；`ConnectionStatus`、`T3CodianSettings` 字段（`ARCHITECTURE.md:150-165`：`autoAttachContext` 默认 true、`maxContextLength` 8000、`serverUrl` 默认 3425、`defaultModel` 空）与实际 `src/settings.ts:7-36`（`serverUrl` 空、`includeNote` 默认 false、无 `maxContextLength`、`model` 默认 `gpt-6-astra`）不符。票据端点（`ARCHITECTURE.md:107`）漏 `/api/auth/websocket-ticket/rpc` 主路径（`rpc-backend.ts:236-238`）。文末还称执行 ADR-0002（`ARCHITECTURE.md:227`），实际执行 ADR-0003（RPC First + CLI Fallback）。文档自称“架构定稿”，会显著误导新贡献者。
10. **[过时/事实错误][源码确认] `ARCHITECTURE.md` 体积门禁与 `PRD.md` 数值过时。** `ARCHITECTURE.md:23,137` 写 `<200KB`，实际 `BUNDLE` 硬门禁 288 KiB（`scripts/bundlePolicy.mjs:6`），当前 273,020 B。`PRD.md:4-7` 仍是 2026-11-18 `v1.0.0 评审中`：默认地址 3425（`PRD.md:60,152`）、P1 `Vault.modify` / CodeMirror StateField 笔记内流式渲染（`PRD.md:75-76`）未实现、决策 4“插件不自理 Skills”（`PRD.md:119-121`）与 ADR-0008/内置安装器冲突、`500KB`（`PRD.md:96`）非现行门禁、8000 字截断已演进为统一 Context Pack（`src/context/context-pack.ts:1,105-111,156-205`）、覆盖率 100%（`PRD.md:144`）仅个别模块强制（`vitest.config.mts:18-21`）。README 仍将这些列为“项目文档”而未标历史。
11. **[过时][源码确认] `docs/TESTING.md` 描述的是已不存在的测试体系。** 点名 `ContextBuilder.test.ts`、`StreamDecoder.test.ts`、`ConnectionFSM.test.ts`（`TESTING.md:41,46,50`），实际测试为 `context-pack.test.ts`、`rpc.test.ts`、`session.test.ts` 等；称基于 `ws` 库（`TESTING.md:56`），但 `package.json` 无 `ws`，实际 `tests/mock-server-e2e.test.ts:1-3,15-34` 用 `node:http` + `Duplex` 手写帧；固定端口 3425（`TESTING.md:86`）与自动发现不符（`discovery.ts:233-261`）；“单测 <3 秒”（`TESTING.md:39`）基线总耗时约 8.93s（`.baseline-test-ps.log:53`）；“核心模块 >90%”（`TESTING.md:106`）与 `vitest.config.mts:18-21` 对 `src/context.ts`、`src/t3/{rpc,transcript}.ts` 的 100% 阈值不一致；`TESTING.md:11` 使用本机绝对 `file:///E:/...` 链接。
12. **[遗漏/风格][亲自验证] 多处 `file:///E:/Projects/T3-Codian/...` 绝对链接在 GitHub/其他机器失效。** `docs/TESTING.md:11`、`docs/WORKFLOW.md:92`、`CONTRIBUTING.md:12,106`。相对链接与 README 图片全部有效（已用 Node 检查）。

### P2 — 命令/设置/门禁/命名等局部不一致

13. **[遗漏][源码确认] 第 4 个命令与审计日志入口未文档化。** `src/main.ts:178-184` 注册 `view-edit-audit`（“查看知识编辑审计记录”），但 `README.md`/`README.zh-CN.md` 只写 `open-chat`、`insert-history-reply`、`search-sessions`（如 `README.md:113,127,154`）；`README.md:34,149` 提到 audit log 却未告诉用户入口。
14. **[过时][源码确认] “当前笔记排在最前并带有标注”与 0.3.1 行为不一致。** `README.md:133` / `README.zh-CN.md:133` 写“Attached notes appear as removable chips. The current note is listed first and labelled.”。实际 active note 完整包含时不出现在 chips：`ObsidianT3CodeView.ts:3249-3260`（`if (file.path === implicitlyIncluded) continue`）；Context Inspector 也过滤 active-note 行（`ObsidianT3CodeView.ts:3989-3997`；`CHANGELOG.md:17,20`）。只有 `@` 提及列表会标注“当前笔记/已包含”（`ObsidianT3CodeView.ts:3186-3187`）。
15. **[遗漏/不一致][源码确认] 隐藏设置 `includeNote` 无 UI，但 UI 文案让用户去“设置中”找。** `src/settings.ts:14,32` 存在 `includeNote`（默认 false），`settings-tab.ts` 没有对应控件；Context Inspector tooltip 却写“新会话继承设置中的「默认附带当前笔记」”（`ObsidianT3CodeView.ts:3960`）。README 设置表按 10 项 UI 标签编写（`README.md:163-174`，与 `settings-tab.ts:23-118` 吻合），未说明该遗留持久化键。
16. **[遗漏][源码确认] 门禁命令文档滞后于 CI。** CI 跑 `typecheck`、`lint`、`lint:obsidian`、`test:coverage`、`build`（`.github/workflows/ci.yml:39-48`）；`README.md:206-212`/`README.zh-CN.md:206-212` 与 `.github/PULL_REQUEST_TEMPLATE.md` 未列 `lint:obsidian`，`docs/WORKFLOW.md:71-76` 未列 `lint:obsidian` 与 `test:coverage`，`CONTRIBUTING.md:33` 仅提 `npm test`/`build`。
17. **[不一致/风格][源码确认] 服务地址示例端口不统一。** UI 占位符为 `http://127.0.0.1:3773`（`src/settings-tab.ts:35-36`），而 `README.md:198`、`README.zh-CN.md:198`、`PRD.md:60,152`、`ARCHITECTURE.md:61,160` 示例/默认均为 `3425`；实际默认留空自动发现（`settings.ts:33`；`discovery.ts:233-261`）。建议统一为“留空自动发现”，示例与 UI 占位符一致。
18. **[过时/遗漏][源码确认] ADR 状态与索引未反映取代关系。** ADR-0007 仍为 `Accepted`（`docs/adr/0007-bundle-budget-256kib.md:3-4`），未标 Superseded by ADR-0009（`0009-bundle-budget-288kib.md:3`）；`docs/adr/README.md:18-20` 无取代标注；ADR-0002 仍列 Accepted（`README.md:13`）且被 `ARCHITECTURE.md:227` 当现行架构引用，实际由 ADR-0003 取代（`README.md:14`）。另 `status` 第 174 行记录历史部署写入真实 Vault 路径，与当前 CLAUDE/GOAL“永不读写”口径易生歧义（历史事实，建议加注且避免暴露绝对路径）。
19. **[遗漏/风格][源码确认] 细节偏差（低风险）。** `README.md:184` 桌面 CLI 路径只写 `resources\t3.exe`，实际为 `%LOCALAPPDATA%\Programs\t3-code-desktop\resources\t3.exe`（`discovery.ts:79-83`）；`README.md:167` 称非 Windows 用 PATH 中 `t3`，实际先探测 `~/.local/bin/t3`、`/usr/local/bin/t3`、`/opt/homebrew/bin/t3`（`discovery.ts:85-103`，同页 184 有写）；`README.md:45` 编辑类型漏 `complete-section`（`src/editing/proposals.ts:1-5`）；`README.md:184` 称 CLI 以 `shell: false` 启动，但 `.cmd` 走 `cmd.exe /d /v:off /s /c`（`src/t3/cli.ts:9-24`）——spawn 本身确实无 `shell:true`，措辞可更精确；`docs/STATUS.md:174` 等历史节大量使用旧项目名“Obsidian T3 Code”（风格）。

## 3. 建议修复批次

- **批次 1（立即，公开用户文档，仅文档变更）**：修 #1–#5（README/zh 权限阻止规则、重叠解锁路径、只读措辞、Skills 库外写入与 data.json 持久化披露、知识会话能力表述）；改完跑相对链接检查 + 核对 README 英中一致。
- **批次 2（发布状态闭环）**：#6 修正 CHANGELOG 0.2.2 措辞；#7–#8 在 STATUS 追加 0.3.1/0.3.2 合并与发布记录、顶部加“最新见文末”指针，补 `docs/releases/2026-12-20-v0.3.1/v0.3.2` 报告或明确豁免。
- **批次 3（开发文档重写/标注历史）**：#9–#12 将 `ARCHITECTURE.md` 重写为 0.3.x 实际结构（`src/main.ts`、`src/t3/*`、`src/context/*`、`src/editing/*`、`src/sessions/*`、`src/skills/*`，288 KiB 门禁，ADR-0003）或明确标注“MVP 历史设计，已被 ADR-0002/0003/0004/0005/0008/0009 取代”；`PRD.md` 标为历史基线并补 0.3.x 现状；`TESTING.md` 按实际 35 个测试文件、Mock Server、per-file 阈值重写；替换全部 `file:///` 链接。
- **批次 4（清理）**：#13–#19 补第 4 命令与审计入口、修正 active-note chip 描述、处理 `includeNote` 文案或补 UI、同步门禁命令、统一端口示例、更新 ADR 状态与索引、细化路径/编辑类型措辞。

## 4. 建议 BACKLOG 任务（评分 1–5；Priority = 用户价值×影响范围×证据可信度×定位契合度 / (开发成本+维护成本+风险)）

| 任务 | U | S | E | F | Dc | Mc | Rk | Priority |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| T1 README/zh-CN 失实描述与隐私披露修正（#1–#5） | 5 | 5 | 5 | 5 | 1 | 1 | 1 | 208.3 |
| T2 STATUS/releases 发布状态补记与顶部当前态指针（#7–#8） | 4 | 3 | 4 | 4 | 1 | 1 | 1 | 64.0 |
| T3 同步 WORKFLOW/PR 模板/CONTRIBUTING/README 门禁命令、命令入口、端口示例、绝对链接（#12–#17） | 3 | 3 | 5 | 4 | 1 | 1 | 1 | 60.0 |
| T4 ARCHITECTURE/PRD 重写或标历史（#9–#10） | 4 | 4 | 5 | 4 | 3 | 2 | 1 | 53.3 |
| T5 文档事实守卫测试（manifest/命令/设置项/链接/版本） | 3 | 4 | 4 | 4 | 2 | 2 | 1 | 38.4 |
| T6 TESTING 按实际测试体系重写（#11） | 3 | 3 | 5 | 3 | 2 | 1 | 1 | 33.8 |
| T7 CHANGELOG 0.2.2 + ADR 状态/索引小修（#6,#18–#19） | 2 | 2 | 5 | 3 | 1 | 1 | 1 | 20.0 |

## 5. 未验证问题

- **[基线日志待复核]** `npm run test:coverage` 的环境差异：`.baseline-test.log`（Git Bash）显示 263 用例通过但 `src/context.ts`（35.84%）与 `src/t3/{rpc,transcript}.ts`（44.97%）阈值报错，覆盖率表出现同文件重复的 0% 行；`.baseline-test-ps.log`（PowerShell）无重复且通过（87.25% Stmts / 79.63% Branch / 89.86% Funcs）。我未重跑以免写入 `coverage/`，请 tests-audit 复现根因。
- **[推测/目标偏差]** `docs/autonomous-dev/GOAL.md:30` 目标“≥86% Stmts / ≥80% Branch”；PowerShell 基线 Branch 为 79.63%（CHANGELOG 0.3.0 历史值 80.18%），是否视为达标需用户/主循环裁定。
- **[文档描述未联网核实]** GitHub 实际 Release/Issue/PR 状态（0.3.1/0.3.2 是否均已发布、#60/#67 状态、社区目录 draft 状态）仅引用 `CLAUDE.md:69`、`GOAL.md:11`；未调用 GitHub API（本任务只读本地）。
- **[未实测]** 真实 Obsidian 桌面/UI 文案与 README 英文翻译的对应未逐项点验（依据源码字符串核对）；`README.md:184`/`README.zh-CN.md:184` 的 CLI 启动安全细节（`cmd.exe /c` 与 `shell:false` 语义）建议 security-audit 一并确认。
- **[历史记录未核]** `STATUS.md:174` 记录的正式 Vault 部署与其中绝对路径、`docs/releases/2026-11-28-m7-m8-acceptance-report.md` 中历史产物/安全声称未核验，交给 release/security 审计。
