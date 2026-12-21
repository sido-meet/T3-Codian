# EVALUATION — 产品评估基准与历史

> 规则见 `.claude/skills/product-evaluation/SKILL.md`。只记录真实可复现的数据；缺口如实列出。

## 基线快照 — 2026-12-20（第 1 天，`origin/main` @ `510c56c`，release `0.3.2`）

命令环境：Windows 11，Node v22.23.1，PowerShell 下运行（Git Bash 会因盘符大小写触发 v8 coverage 重复条目，见下）。

| 指标 | 基线值 | 证据 |
| --- | --- | --- |
| `npm run typecheck` | 通过，0 错误 | 实跑 |
| `npm run lint` | 通过，0 错误 0 警告 | 实跑 |
| `npm run lint:obsidian` | 0 errors / 1 warning（`src/settings-tab.ts:5` `prefer-setting-definitions`，Obsidian 1.13+ 设置搜索） | 实跑 |
| `npm run test:coverage` | 35 文件 / **263** 用例全过；**87.25% Stmts / 79.63% Branch / 89.86% Funcs / 87.25% Lines** | PowerShell 实跑 |
| `npm run build` + `verify-bundle.mjs` | 通过；`main.js` **273,020 B**；硬门禁 288 KiB = **294,912 B**；余量 **21,892 B（7.4%）**；`obsidian` external；version 0.3.2 | 实跑 |
| `styles.css` | 54,199 B（工作区，CRLF 可能影响；LF 口径以 git 对象/CI 为准） | 本地测量 |
| 运行时依赖 | 0（`dependencies` 不存在）；devDependencies 11 | `package.json` |
| `npm audit --omit=dev` | 0 漏洞（因无生产依赖而实质为空检查）；全量 dev 审计另有 11 漏洞（3 critical），见 07 报告 | 实跑 + 报告 |
| 源码规模 | 37 个 `.ts` / 12,593 行（+ `styles.css` 1,847 行）；最大 `ObsidianT3CodeView.ts` 4,737 行（37.6%） | 16 报告 |
| 测试规模 | 35 测试文件 / 263 用例 / 10,328 行；`sidebar-view.test.ts` 约 8.5s | 16 报告 + 实跑 |
| 5,000 笔记基准 | 12 用例全过（tests 1.45s；obsidian-index 1.06s、retrieval 0.38s）；实测 p95：retrieval 24.1ms（阈值 200）、index sync 109.3ms（阈值 500/1000）；**测试不打印实际 p95** | 06 报告 |
| 命令 / 设置 / 弹层 | 4 命令、1 Ribbon、1 设置页（11 Setting 行）；1 ItemView、3 Modal、8 个侧栏 dialog 弹层、1 listbox | 16 报告 |
| 可访问性 | `aria-*` 116 处 / 19 种；`role` 44 处；`sr-only` 0；消息区 `role=log aria-live=off`；无自动化 a11y 测试 | 16 报告 |
| i18n | 无 locale 层；UI 文案全部硬编码简体中文；README 英/中双语各 165 行 | 16 报告 |
| 文档 | 根目录 6 个 md 614 行；`docs/` 32 个 md 3,474 行；10 篇 ADR | 16 报告 |
| 网络面 | 仅回环 fetch/WebSocket 到本机 T3；唯一外链 `https://app.t3.codes`；零遥测 | 04/16 报告 |
| 典型任务步骤（代码流程估算，未实测） | 打开侧栏 1 步；带上下文提问 3–5 步；引用选区 2 步；采纳 1–2 步；恢复会话 2 步；首次配置 4–6 步；BRAT 安装约 7 步 / 手动约 9 步（另加 T3 前置） | 16/20 报告 |

### 覆盖率口径说明

- 基线 Branch 覆盖率 79.63% 略低于 `GOAL.md` 中“≥80% Branch”的表述（历史 CHANGELOG 0.3.0 为 80.18%）。本轮不修改目标掩盖差距，改为：
  - 诚实记录基线 79.63%；
  - 由 BL-008 统一全局覆盖率阈值并让基准输出实际 p95 数值（后续轮次）；
  - 本计划期间以“不低于基线且 Stmts ≥ 86%”为硬线，Branch 目标 ≥ 80% 需通过补测试达成，不通过下调标准达成。
- `vitest.config.mts` 目前只有两条 per-file 100% 阈值（`src/context.ts`、`src/t3/{rpc,transcript}.ts`），其余模块没有强制阈值。

## 11 维度基线（2026-12-20）

| 维度 | 基线（1–5） | 证据 / 缺口 |
| --- | :---: | --- |
| 核心工作流完成效率 | 4 | 核心链路短（打开 1 步、采纳 1 步、恢复 2 步、草稿/标签重载自动恢复）；步骤为代码估算；TTFT 历史 15.5–19.8s 未复测 |
| Obsidian 原生融合程度 | 5 | ItemView/Modal/Setting/MarkdownRenderer/processFrontMatter/setCssProps/MetadataCache 等广泛使用；缺声明式设置（1 warning） |
| T3 Code 集成完整度 | 4 | RPC v2 + CLI 诚实降级；#60 工具桥出现路径 2（候选）；Plan 模式后端已有但 UI 无入口 |
| 上下文质量 | 4 | Context Pack 统一预算/来源审计/nonce 边界/注入防护；缺相关性基准；unavailable 误判已在本轮修复 |
| 知识关联能力 | 4 | `@` 覆盖 9 类信号；Related 1/2 跳；缺标题祖先链/行号、frontmatterLinks/unresolvedLinks/embeds、decisions/openQuestions 写入 |
| 交互体验 | 4 | 键盘/ARIA/窄宽响应/主题变量基础好；关闭标签丢草稿、错误横幅无设置入口、菜单键盘与 dialog 焦点缺口 |
| 稳定性 | 4 | 263/263 通过、覆盖率高；编辑审批 UI 闭环 0 覆盖；Git Bash coverage 环境差异；未统计 flaky 率 |
| 性能 | 4 | 0 运行时依赖、余量 7.4%；索引全量重建与 @ 无去抖风险；p95 实际值未输出 |
| 隐私与安全 | 4 | 回环限制、realpath、重叠强制审批、零遥测、脱敏、Markdown 净化；插入回复绕过净化（SEC-1）、审批风险启发式（SEC-2）；历史 token 泄漏已重写历史 |
| 可维护性 | 3 | View 4,737 行占 37.6%；旧死代码；文档失实与过时；ADR 取代关系未同步 |
| 安装和上手成本 | 3 | 双语 README、安装路径清晰；未上架目录、UI 全中文、无真实截图、README 缺 T3 前置说明 |

## 验证缺口（基线时）

1. 未启动隔离 Obsidian 桌面实例与真实 T3 Server；桌面/主题/窄栏/断线仅文档描述级。
2. 5,000 笔记基准未打印实际 p95；TTFT 未测；长会话渲染与内存未测。
3. `npm audit` 仅 `--omit=dev`（实质未检查）；dev 依赖 11 漏洞未处理。
4. 无自动化 a11y 检查（axe、对比度、读屏器）。
5. 上下文/关系检索相关性无样本集基准。
6. 未验证 macOS/Linux；移动端不支持。
7. 社区插件目录未上架；0.3.2 目录扫描结果归用户账号查看。

## 第 1 轮变更后快照（2026-12-20，迭代 1，`feat/autonomous-dev`）

变更范围：R1-02（Context Pack `unavailable` 与 `omitted` 分离）+ 自主开发系统初始化（CLAUDE.md、Skills、Subagents、`scripts/autonomous-dev/`、Hooks、研发记忆文档、单测）。产品源码改动：`src/context/context-pack.ts`、`src/ui/ObsidianT3CodeView.ts`、`styles.css`；测试：`tests/context-pack.test.ts`、`tests/sidebar-view.test.ts`、新增 `tests/autonomous-dev-policy.test.ts`；lint 配置：`eslint.config.mjs`、`eslint.obsidian.config.mjs`。

| 指标 | 基线 | 第 1 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint | 0 / 0 | 0 / 0 | 持平 |
| `lint:obsidian` | 0 errors / 1 warning | 0 errors / 1 warning | 持平（既有 `settings-tab.ts:5` warning） |
| 测试文件 / 用例 | 35 / 263 | **36 / 298** | +1 文件 / +35 用例（31 调度与守卫策略 + 2 context-pack + 2 sidebar-view） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.25 / 79.63 / 89.86 / 87.25 | **87.32 / 79.94 / 89.86 / 87.32** | Stmts +0.07、Branch +0.31（新增不可用/守卫分支与测试） |
| `main.js` 字节 | 273,020 | **274,338** | +1,318 B；余量 20,574 B（7.0%），仍低于 294,912 B 门禁 |
| 运行时依赖 | 0 | 0 | 持平 |
| 新增可复现 bug 修复 | — | 附件/绑定/锚点不可读时由“误报预算溢出”改为“无法读取”并阻止发送，不再计入预算 | 见 `tests/context-pack.test.ts`、`tests/sidebar-view.test.ts` 新用例 |
| 验证缺口 | — | 仍未做隔离 Obsidian 桌面实机与真实 T3 Server 连接；真实中文 Vault 渲染与 a11y 未测 | 与基线一致 |

对 11 维度的影响：上下文质量（信息准确性与失败可诊断）略有改善；稳定性（新增 35 条测试）略有改善；其余维度持平。无退步。首轮独立审查曾提出守卫/runner/固定绑定缺口，已在同轮修复并复测（见 journal）。

## 第 2 轮变更后快照（2026-12-20，迭代 2，BL-001 + 权限开关修复）

变更范围：README.md / README.zh-CN.md 7 处失实/披露修正（5 个 P0 + 关联规则与 FAQ）；`src/ui/ObsidianT3CodeView.ts` 修复 `threadBlocksSending` 在 `T3 项目目录` 留空时忽略高风险开关 `allowVaultNonApproval` 的问题；新增 `tests/sidebar-view.test.ts` 回归用例；`CHANGELOG.md [Unreleased]` 增补。

| 指标 | 第 1 轮后 | 第 2 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint / lint:obsidian | 0 / 0 / 0 errors·1 warning | 0 / 0 / 0 errors·1 warning | 持平 |
| 测试文件 / 用例 | 36 / 298 | **36 / 299** | +1（空路径高风险开关回归） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.32 / 79.94 / 89.86 / 87.32 | **87.32 / 79.96 / 89.86 / 87.32** | Branch +0.02 |
| `main.js` 字节 | 274,338 | **274,387** | +49 B；余量 20,525 B（7.0%），低于 294,912 B 门禁 |
| 已知 README P0 失实数（02 报告 #1–#5） | 5 | **0**（经独立研究员对照源码复核） | -5 |
| 运行时依赖 | 0 | 0 | 持平 |
| 新增代码行为修复 | — | 空 `T3 项目目录` + 高风险开关开启时已有非审批线程可发送（符合设置说明） | 先红后绿，见 `tests/sidebar-view.test.ts` |

验证缺口：仍无隔离 Obsidian 桌面实机与真实 T3 Server 连接；CLI 降级模式下重叠 Vault 的运行时权限守卫缺口（BL-049）当轮已发现并在第 3 轮修复。

## 第 3 轮变更后快照（2026-12-20，迭代 3，BL-049）

变更范围：CLI 降级模式下与 Vault 重叠的新会话 fail-closed（视图禁用发送 + 横幅/按钮标题提示；`T3BackendManager.executeSend` 抛出 `VaultSecurityError` 作为第二道防线）；已有 `approval-required` CLI 会话仍可发送、已有非审批会话仍被阻止、显式高风险开关可解锁；README/zh 与 CHANGELOG `[Unreleased]` 同步；`SCHEDULER.md` 补充预算档位表。

| 指标 | 第 2 轮后 | 第 3 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint / lint:obsidian | 0 / 0 / 0 errors·1 warning | 0 / 0 / 0 errors·1 warning | 持平 |
| 测试文件 / 用例 | 36 / 299 | **36 / 300** | +1（CLI 重叠新会话）；backend-manager / sidebar-model 断言增强 |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.32 / 79.96 / 89.86 / 87.32 | **87.40 / 80.15 / 89.89 / 87.40** | Branch 首次达到 80% 目标（+0.19） |
| `main.js` 字节 | 274,387 | **276,413** | +2,026 B；余量 18,499 B（6.3%），低于 294,912 B 门禁 |
| CLI 重叠守卫缺口（BL-049） | 存在 | **已关闭**（fail-closed + 回归测试） | 安全类修复 |
| 运行时依赖 | 0 | 0 | 持平 |

验证缺口：仍无隔离 Obsidian 桌面实机与真实 T3 Server 连接；远程连接能力仅完成调研与 ADR，未实机验证（BL-050 待做）。

## 第 5 轮变更后快照（2026-12-20，迭代 5，BL-052 phase 1，提交 `06d017b`）

变更范围：远程 T3 Code 连接第一阶段（方案 A）——`src/t3/remote.ts`（origin 校验、配对输入解析、远程错误分类）、discovery/auth/backend-manager/rpc-backend 远程分支、settings UI 配对 URL/HTTPS 地址支持与表单刷新、`main.ts` 配对输入解析与 `adoptPairedServer`、view 远程配对流程；README/zh（远程（实验性）章节与隐私披露）、CHANGELOG `[Unreleased]`。

| 指标 | 第 4 轮后（无代码变更，沿用第 3 轮） | 第 5 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint / lint:obsidian | 0 / 0 / 0 errors·1 warning | 0 / 0 / 0 errors·1 warning | 持平 |
| 测试文件 / 用例 | 36 / 300 | **37 / 316** | +1 文件 / +16 用例 |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.40 / 80.15 / 89.89 / 87.40 | **87.39 / 80.50 / 90.07 / 87.39** | Branch +0.35、Funcs +0.18 |
| `main.js` 字节 | 276,413 | **282,801** | +6,388 B；余量 12,111 B（4.1%），低于 294,912 B 门禁 |
| 运行时依赖 | 0 | 0 | 持平 |
| 远程连接 | 未实现（仅调研+spike） | 显式 https origin / 配对 URL / t3code 链接 / 12 位码；远程只走 RPC、禁本机 CLI/降级、显式 projectId、禁发本机 cwd；错误分类 | 阶段 1 完成 |

验证缺口：Obsidian Electron 渲染层对远程 HTTPS/WSS 的 CORS/证书行为未实测（需隔离 Vault + 真实同 tailnet 环境）；真实同 tailnet 直连未验证（BL-050 仅经 SSH 隧道完成协议级验证）。

## 第 6 轮变更后快照（2026-12-20，迭代 6，提交 `9b85c9e`）

变更范围：仅脚本/文档/模板/测试（`src/**` 无改动）——部署/回滚脚本强制显式 `-VaultPath` 与注释帮助/DryRun 警告；README 英中上手自检、安装渠道、社区目录上架修正、账号/费用披露、排障修正；英文 CONTRIBUTING/SECURITY/issue/PR 模板；4 处 `file:///` 断链；CHANGELOG `[Unreleased]`。

| 指标 | 第 5 轮后 | 第 6 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint / lint:obsidian | 0 / 0 / 0 errors·1 warning | 0 / 0 / 0 errors·1 warning | 持平 |
| 测试文件 / 用例 | 37 / 316 | **39 / 369** | +2 文件 / +53 用例（脚本 18、上手/贡献表面 35） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.39 / 80.50 / 90.07 / 87.39 | **87.39 / 80.48 / 90.07 / 87.39** | Branch -0.02pp（`src/**` 无改动；per-file 100% 阈值通过；按实测记录 80.48%） |
| `main.js` 字节 | 282,801 | **282,801** | 0 B；余量 12,111 B（4.11%），低于 294,912 B 门禁 |
| 运行时依赖 | 0 | 0 | 持平 |
| 部署/回滚脚本默认目标 | 硬编码真实 Vault 路径 | **无默认；`-VaultPath` 必填，空/空白显式报错；`-DryRun` 警告** | 安全默认 + 双版本 23/23 隔离校验 |
| 已知 README/模板事实问题 | “尚未上架”过期、`3425` 端口错例、CLI 项目 ID 说明不准、`t3 app` 误述、4 处 `file:///`、issue 占位 `0.6.2`、PR 模板缺 `lint:obsidian`、脚本默认真实 Vault | **全部关闭**（事实核查、链接、QA 复核） | 公开声明与源码/上游一致 |
| 安装与上架 | 未列入目录；BRAT/手动/源码 | **已列入官方社区目录**（`t-three-codian`，0.3.2，页面 200；条目注明未人工审核）；README 增加 Community plugins 为 Option A（推荐） | 安装和上手成本维度由 3 上调至 4（仍缺真实截图与英文界面） |

验证缺口：应用内 Obsidian **Browse → Install** 未在隔离 Vault 实测（registry 条目 + 目录页已验证）；无桌面 UI 实机验证（本轮无 `src/**` 改动）；动态脚本测试仅在 Windows + `pwsh` 自动运行，Windows PowerShell 5.1 由 QA 手工 23/23 覆盖；`bug_report.yml` 的 `blob/main/SECURITY.md` 与目录页 README 刷新需 PR #82 合并后复查。

## 第 7 轮实机评测（minimax-m3.1-flash，2026-12-20，迭代 7，提交 `d8e0826`）

> 数据源：`scripts/eval/t3-eval.mjs` 真实运行产出的 `.autonomous-dev/eval/minimax-run-1.json`（主表；另见 `minimax-run-qa.json`、`minimax-run-2.json` 复跑佐证；schema `t3-codian-eval/v1`，`.autonomous-dev/` 已 gitignore，原始 JSON 不入库）与本轮实跑门禁输出。除注明外均为 2026-12-20 主协调者实跑（[亲自验证]）。

### 环境与再现

- 平台 Windows 11 Pro for Workstations（`win32`）、Node `v22.23.1`；本机 T3 Code `0.1.18-nightly.20261219.6491`（`http://127.0.0.1:3773`，orchestration protocol `2`）；provider `codex`、模型 `minimax-cn/MiniMax-M3.1-Flash`（`--model` 必须与 provider 目录 slug 完全一致：`codex` 为 `minimax-cn/MiniMax-M3.1-Flash`，`claudeAgent` 为 `minimax-cn/MiniMax-M3.1-Flash[1m]`；预检失败报 `model-not-available`）。
- 脚手架 `scripts/eval/t3-eval.mjs`（schema `t3-codian-eval/v1`，零依赖 Node 22）；运行模式 `approval-required`，两场景各新开线程。
- 命令：`node scripts/eval/t3-eval.mjs --provider codex --model minimax-cn/MiniMax-M3.1-Flash --out .autonomous-dev/eval/minimax-run-1.json`；exit `0`、`ok=true`、`durationMs=22417`（22.4 s），共 3 条用户 dispatch / harness turn（`kv-cache` 2 轮 + `tool-approval` 1 轮）。`tool-approval` 单轮内含工具决策与最终回复两次模型响应（`turnTokenUsage` 为整轮累计，`providerTurn.tokenUsage` 仅最后一次响应快照；`tokenUsageEvents=4` 是 WS `provider-turn.updated` 事件次数，不是模型调用次数）。
- 配额与边界：经本机 T3 codex provider 调用，**消耗用户的 T3 provider 配额**（用户指示）；仅访问回环 T3 server；脚手架不读取/不存储任何 provider 凭据，provider 自身认证由本机 T3 `codex` provider 管理，不在本评测审计范围内。
- 口径：`cachedInputTokens` 为 provider 回报的提示缓存命中 token（Codex 将其计入 `inputTokens`），`cacheHitRatio = cachedInputTokens / inputTokens`；**不是**模型内部 KV cache 块/TTL 的直接测量。`providerTurn.tokenUsage` 为最后一次模型响应快照，`turnTokenUsage` 为整轮 main-agent 累计，两者不可相加或交叉相除。

### 提示缓存两轮（场景 `kv-cache`，新线程）

Turn 1 提示要求记住 `KV-MARKER-7421` 并仅回复 `EVAL-TURN-1`；Turn 2 询问该标记并仅回复标记。

| 轮次 | 回复（校验） | `ttftMs`（`ttftSource=stream`，`streamed=false`） | `totalMs` | `inputTokens` | `cachedInputTokens` | `cacheHitRatio` | `outputTokens` | `reasoningOutputTokens` | `cacheCreationTokens`（turnTokenUsage） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Turn 1 | `EVAL-TURN-1`（通过） | 6111 | 6213 | 15119 | 189 | 0.0125 | 8 | 0 | 0 |
| Turn 2 | `KV-MARKER-7421`（通过） | 2302 | 2375 | 18411 | 18391 | 0.9989 | 9 | 0 | 0 |

- 两轮 `providerTurn.tokenUsage` 中 `cacheCreationTokens` 字段存在但值为 `null`（并非无该字段），仅 `turnTokenUsage` 聚合为 `cacheCreationTokens=0`；其余 `turnTokenUsage` 字段：`usageStatus=complete`、`models=["minimax-cn/MiniMax-M3.1-Flash"]`、`usageScope=main_agent`、`hasSubagents=false`。每轮仅一次 provider 响应（由两者数值相等推断），故 `providerTurn.tokenUsage` 与 `turnTokenUsage` 数值一致。
- 观察：Turn 1 首轮 189/15119（1.25%）为低缓存命中，可能来自系统提示前缀缓存，不能单独归因于对话复用；Turn 2 18391/18411（99.89%）显示同线程第二轮提示前缀高复用；`cacheCreationTokens=0` 表示该口径未单独上报写入，不代表未建缓存。脚本 checks 全 `true`，`kvCacheObserved`：Turn 1 `null`、Turn 2 `true`。
- 口径图例（两表通用）：`ttftMs` = dispatch → 首个非空 `assistant_message` 事件；`ttftSource=stream` 表示取自 `assistant_message` turn item 事件（不是增量流式）；本次所有轮 `streamed=false`（全文一次性到达），因此 `ttftMs` 约等于端到端响应到达延迟，不是 token 级首字延迟（不含 Obsidian UI 渲染）；`cacheHitRatio = cachedInputTokens / inputTokens`；`kvCacheObserved = turn2.cachedInputTokens > 0`。

### 工具调用 + 审批（场景 `tool-approval`，新线程，`durationMs=8011`）

| 项 | 记录值 |
| --- | --- |
| 审批 | `observed=true`、`kind=command`、`commandSource=turn-item`（run-1 旧版标签；修复后的脚手架细分为 `turn-item:nativeItemRef` / `turn-item:single-command`，run-2 输出 `turn-item:nativeItemRef`）、`harmless=true`（`allowlisted-echo`） |
| 命令 | `"C:\Program Files\PowerShell\7\pwsh.exe" -Command 'echo T3-CODIAN-TOOL-OK'`（规范化单反斜杠；JSON 原始字符串中反斜杠会被转义显示，语义相同） |
| 决策 | `decision=accept`、`resolvedDecision=accept`、`requestsSeen=1` / `requestsResponded=1` |
| 延迟 | `approvalLatencyMs=19`、`approvalResolveLatencyMs=19` |
| 命令执行 | `status=completed`；`output=null`、`outputContainsMarker=null`（事件/快照未含命令正文输出，信息项，非必需） |
| 最终回复 | `T3-CODIAN-TOOL-OK`（`replyContainsMarker=true`，验证工具结果已到达模型） |
| 时间 / 流式 | `ttftMs=7515`、`ttftSource=stream`、`streamed=false`、`totalMs=7608`、`runStatus=completed` |

| 作用域 | `inputTokens` | `cachedInputTokens` | `cacheHitRatio` | `outputTokens` | reasoning | 其他 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `providerTurn.tokenUsage`（最后响应） | 16870 | 16640 | 0.9864（场景级 `cacheHitRatio`，由 `providerTurn.tokenUsage` 计算） | 11 | `reasoningOutputTokens=0` | `usedTokens=16881`、`maxTokens=950000`（Codex 可用上下文窗口，1,000,000 × 95%，本机 catalog，不是模型上限本身）、`tokenUsageEvents=4` |
| `turnTokenUsage`（整轮累计） | 33645 | 20992 | 0.6239（`turnAggregateCacheHitRatio`，来自 `turnTokenUsage` 聚合） | 48 | `reasoningTokens=0` | `cacheCreationTokens=0`、`usageStatus=complete`、`models=["minimax-cn/MiniMax-M3.1-Flash"]` |

- 比率口径：0.9864 与 0.6239 分母不同（16870 vs 33645），分别是最近一次响应与整轮累计的 `cachedInputTokens / inputTokens`，不可互换或交叉相除。
- required checks 全 `true`（`approvalObserved`、`commandHarmless`、`decisionAccepted`、`requestsAnswered`、`commandCompleted`、`replyContainsMarker`、`runCompleted`、`usageCachedReported`）。`commandExecution.output=null`：命令正文输出未在事件/快照中暴露，仅以助手回复标记间接验证。

### 复跑一致性（独立 QA 复跑与安全修复后复跑）

除 run-1 外，另有两份独立/修复后的真实运行证据（均在 `.autonomous-dev/eval/`，gitignored）：

- **独立 QA 复跑**（`minimax-run-qa.json`，旧版审批关联）：`ok=true`、`durationMs=20493`；kv Turn 1 `input 15052, cached 128, ratio 0.0085`、Turn 2 `input 18344, cached 18324, ratio 0.9989`；tool `providerTurn input 16872, cached 16775, ratio 0.9943`、聚合 `input 33647, cached 16903, ratio 0.5024`、审批 `accept` 23 ms、回复 `T3-CODIAN-TOOL-OK`、清理 5/5 通过。
- **安全修复后复跑**（`minimax-run-2.json`，审批命令经 `turn-item:nativeItemRef` 严格关联，不走启发式）：`ok=true`、`durationMs=23938`；kv Turn 1 `input 15054, cached 128, ratio 0.0085`、Turn 2 `input 18423, cached 15104, ratio 0.8198`；tool `providerTurn input 16939, cached 16843, ratio 0.9943`、聚合 `input 33783, cached 17033, ratio 0.5042`、审批 `accept` 18 ms/`resolve` 18 ms、`commandSource=turn-item:nativeItemRef`、回复 `T3-CODIAN-TOOL-OK`、清理 5/5 通过；独立核查无残留会话/临时目录。

三次运行定性结论一致（Turn 2 提示缓存高复用、审批白名单通过并完成工具调用、回复含标记、清理通过），量化值存在单样本波动（如 Turn 2 命中率 0.9989 / 0.9989 / 0.8198），不作为统计结论。

### 清理与安全

- JSON `cleanup`：`{projectRemoved:true, projectVerified:true, sessionRevoked:true, sessionVerified:true, tempDirRemoved:true, errors:[]}`。
- 主协调者独立核查：`t3 auth session list --json` 无该 sessionId；无 `t3-codian-eval-*` 临时目录残留。
- 会话 scope 仅 `orchestration:read` + `orchestration:operate`，TTL 15m；审批白名单只接受规范 `pwsh -Command 'echo T3-CODIAN-TOOL-OK'` 形态，其余一律 `decline` 并判失败。
- 全程未读写真实 Vault（仅 `os.tmpdir()` 临时项目）；脚本零新增依赖。

### 工程指标（第 6 轮 → 第 7 轮）

| 指标 | 第 6 轮后 | 第 7 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint | 0 / 0 | 0 / 0（含新 `scripts/eval/t3-eval.mjs` 与 `tests/t3-eval.test.ts`） | 持平 |
| `lint:obsidian` | 0 errors / 1 warning | 0 errors / 1 warning（既有 `src/settings-tab.ts:6`） | 持平 |
| 测试文件 / 用例 | 39 / 369 | **40 / 481** | +1 文件 / +112 用例（`tests/t3-eval.test.ts`） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.39 / 80.48 / 90.07 / 87.39 | **87.39 / 80.48 / 90.07 / 87.39** | 持平（`src/**` 无改动） |
| `main.js` 字节 / 门禁余量 | 282,801 / 12,111 B（4.11%） | **282,801 / 12,111 B（4.11%）** | 0 B（未变） |
| 运行时依赖 | 0 | 0 | 持平 |

- `tests/t3-eval.test.ts` 112 个 Vitest 用例（纯函数/子进程测试，含表驱动；覆盖 `--dry-run`/`--self-test`/`--help`/非法参数），无网络调用；内置 `--self-test` 为 106 条断言。

### 局限与验证缺口

1. **样本量小**：主表每场景 1 次运行；另有 2 次复跑（QA 独立复跑与安全修复后复跑）仅作一致性佐证，仍无 p50/p95 与统计显著性；仅 Windows 11 + Node v22.23.1 + 本机 nightly + `codex` provider，未测其他平台/provider/模型。
2. **非 Obsidian UI**：仅走 T3 HTTP/WS RPC，未验证隔离 Obsidian 桌面中的审批卡、渲染与用量展示。
3. **TTFT 口径**：`streamed=false`，`ttftMs` 为首个非空 `assistant_message` 事件耗时（约等于响应完成延迟），非 token 级首字延迟。
4. **未测项**：长上下文/多块缓存、缓存 TTL/失效；未计费用（供应商定价与网关路由另计）；命令输出正文未捕获（`output=null`，仅以回复标记间接验证）；拒绝/取消审批路径未测。
5. **字段差异**：`providerTurn.tokenUsage.cacheCreationTokens=null`，仅 `turnTokenUsage` 聚合为 `0`；探针值（探索性运行）不得与本轮正式值混用。

### 复现与后续

- 重跑：`node scripts/eval/t3-eval.mjs --provider codex --model minimax-cn/MiniMax-M3.1-Flash --out .autonomous-dev/eval/minimax-run-<ts>.json`（前置：本机 T3 Server 运行中、`codex` provider ready、目录含该模型、`t3` CLI 可用；离线检查 `--dry-run`/`--self-test`/`npx vitest run tests/t3-eval.test.ts`）。
- 后续候选（待入 BACKLOG）：多轮 p50/p95 统计（`--repeat N`）、流式真 TTFT 观测、UI 缓存命中率展示、`turnTokenUsage` 解析与上游上下文用量口径对齐、审批行为矩阵、会话恢复成功率度量。*（迭代 9 已交付 UI 提示缓存命中率/`turnTokenUsage` 解析/会话累计，见第 9 轮快照；`--repeat N` 仍为 BL-064。）*

## 第 8 轮变更后快照（2026-12-20，迭代 8，BL-004）

变更范围：仅 UI/文案/测试（`src/ui/sidebar-model.ts`、`src/ui/ObsidianT3CodeView.ts`、`styles.css`、`tests/sidebar-model.test.ts`、`tests/sidebar-view.test.ts`、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`）——配置类错误横幅新增「打开设置」动作（7 组锚定正则 + 负向优先排除协议 v2 过旧/版本不匹配；`!ready` 错误、`input.error`、`threadError`、`fallback-cli` 原因分类；仅 CLI 模式重叠 Vault 新会话横幅显示设置并隐藏无效重试）；按钮 `t3c-banner-settings` 具有 `mod-cta`、`aria-label`、`title`，永不禁用并随横幅复位；横幅文字改 `--text-normal` 提升浅色主题对比度，色调仅保留边框。

| 指标 | 第 7 轮后 | 第 8 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint | 0 / 0 | 0 / 0 | 持平 |
| `lint:obsidian` | 0 errors / 1 warning | 0 errors / 1 warning（既有 `src/settings-tab.ts:6`） | 持平 |
| 测试文件 / 用例 | 40 / 481 | **40 / 492** | +11（`sidebar-model` 15→22、`sidebar-view` 47→51） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.39 / 80.48 / 90.07 / 87.39 | **87.51 / 80.60 / 90.24 / 87.51** | +0.12 / +0.12 / +0.17 / +0.12；`sidebar-model.ts` 100/97.64/100/100 |
| `main.js` 字节 / 门禁余量 | 282,801 / 12,111 B（4.11%） | **284,743 / 10,169 B（3.45%）** | +1,942 B（分类器约 1.2 KB + 视图按钮/属性/测试） |
| `styles.css` 字节 | 54,298 | **54,329** | +31 B（actions 换行 + 对比度修正） |
| 运行时依赖 | 0 | 0 | 持平 |
| 配置错误横幅 | 仅「重试」+ 外链；CLI 重叠新会话横幅显示无效重试 | **配置类显示「打开设置」主按钮（可同时有重试）；瞬态/上游/安全仅重试；仅 CLI 重叠 Vault 隐藏重试、显示设置** | BL-004 完成；文案/对比度同步 |

验证缺口：未做隔离 Obsidian 桌面实测（240/300px 换行、默认/社区主题对比度、`app.setting.openTabById('t-three-codian')` 聚焦与返回、读屏对 `role="status"` 内按钮的播报）；TDD 红→绿日志不可从仓库独立复核（HEAD 缺少新导出/类名可静态证明测试在旧代码上会失败）；保存设置后的 `actionError` 清理/无变更重检缺口记为 BL-072；横幅 live region 重构记为 BL-070。

## 第 9 轮变更后快照（2026-12-20，迭代 9，BL-066）

变更范围：协议解析 + 用量弹层 + 文档/测试（`src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts`、`tests/protocol-v2.test.ts`、`tests/sidebar-model.test.ts`、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`）——`extractContextUsage` 新增 `usageBreakdown`（`latestTurn`/`session`），用量弹层在既有 `已用`/`输入（提示缓存）`/`输出（思考）` 基础上显示 `提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）`、`本轮累计：…`（`partial`→`本轮累计（部分上报）：`、未知→`本轮累计（未知状态）：`、`unavailable`→`本轮累计：未上报`）与 `会话累计 N 轮：…`（首轮与最新轮相同则隐藏）；`ContextUsageSnapshot.source` 增 `'contextTransfer'`；不解析 `hasSubagents`；仪表百分比与弧度不变；README 英中 L184/CHANGELOG `[Unreleased]` 同步。

| 指标 | 第 8 轮后 | 第 9 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint | 0 / 0 | 0 / 0 | 持平 |
| `lint:obsidian` | 0 errors / 1 warning | 0 errors / 1 warning（既有 `src/settings-tab.ts:6`） | 持平 |
| 测试文件 / 用例 | 40 / 492 | **40 / 511** | +19（`protocol-v2` 15→29、`sidebar-model` 22→27） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.51 / 80.60 / 90.24 / 87.51 | **87.71 / 81.12 / 90.45 / 87.71** | +0.20 / +0.52 / +0.21 / +0.20；`protocol-v2.ts` 95.56/79.93/95.12/95.56、`sidebar-model.ts` 100/97.25/100/100、`backend.ts` 100 |
| `main.js` 字节 / 门禁余量 | 284,743 / 10,169 B（3.45%） | **288,117 / 6,795 B（2.30%）** | +3,374 B（协议解析 + UI 格式化 + 类型）；余量收紧，BL-013 紧迫 |
| `styles.css` 字节 | 54,329 | **54,329** | 0（未改样式/视图） |
| 运行时依赖 | 0 | 0 | 持平 |
| 用量弹层 | 仪表 `%` + `已用`/`输入（缓存）`/`输出（思考）` 绝对值 | **增加提示缓存命中率（含范围词）、本轮累计（含状态变体）、会话累计（首轮去重）** | BL-066 完成；仪表语义不变 |

验证缺口：未做隔离 Obsidian 桌面/窄栏实测（弹层换行、主题、读屏）；TDD 红→绿日志不可从仓库独立复核；仅状态 `partial`/`unavailable`、子 Agent、fork、rollback 等真实 provider 样本未观测（结论基于本地上游源码镜像与报告 37/73）；`usageScope`/`localCommand` 过滤、`models` 去空白、`toFixed(2)` 半值舍入留 BL-073；`BL-013` 软预警仍未实现（余量 2.30%）。

## 第 10 轮变更后快照（2026-12-21，迭代 10，BL-007 / SEC-1）

变更范围：净化内核 + 插入路径 + 文档/测试（`src/ui/markdown.ts`、`src/ui/ObsidianT3CodeView.ts`、`tests/markdown.test.ts`、`tests/sidebar-view.test.ts`、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`）——新增插入专用 API `sanitizeMarkdownForInsertion`（共享净化内核 + 插入专属规则：`<%`、Dataview 行内 `$=`/`=`、`%%`、危险数学命令、首行 `---`、未闭合围栏自动闭合、>40,000 字符拒绝写入），两条插入路径（整条回复 / 历史回复）接入并报告中性化处数；协调者复核另修 F1（围栏内容改「代码模式」，修复代码损坏）与 F2（≥4 空格/Tab 深缩进按容器处理，修复绕过）。

| 指标 | 第 9 轮后 | 第 10 轮后 | 变化 |
| --- | --- | --- | --- |
| typecheck / lint | 0 / 0 | 0 / 0 | 持平 |
| `lint:obsidian` | 0 errors / 1 warning | 0 errors / 1 warning（既有 `src/settings-tab.ts:6`） | 持平 |
| 测试文件 / 用例 | 40 / 511 | **40 / 533** | +22（`markdown` 18→20、`sidebar-view` 59） |
| 覆盖率 Stmts / Branch / Funcs / Lines | 87.71 / 81.12 / 90.45 / 87.71 | **87.99 / 81.63 / 90.66 / 87.99** | +0.28 / +0.51 / +0.21 / +0.28；`markdown.ts` 100/94.86/100/100 |
| `main.js` 字节 / 门禁余量 | 288,117 / 6,795 B（2.30%） | **291,607 / 3,305 B（1.12%）** | +3,490 B（净化内核 + 插入接入 + F1/F2）；**越过 95% 警戒线，BL-013 升为最紧迫** |
| `styles.css` 字节 | 54,329 | **54,329** | 0（未改样式/视图结构） |
| 运行时依赖 | 0 | 0 | 持平 |
| 插入路径净化 | 回复与历史回复**原样** `replaceRange` 写入（绕过 `markdown.ts` 全部处理） | **写入前中和**：嵌入/图片/原始 HTML/不安全协议/非被动围栏/注释/Templater/Dataview 行内/危险数学/首行 `---` 均中和或转义；未闭合围栏自动闭合；>40,000 字符拒绝写入；Notice 报告处数；Ctrl/Cmd+Z 撤销不变 | BL-007 完成；README 英中 + CHANGELOG 同步 |

### 独立验证强度（本轮特殊，如实记录）

| 项 | 第 9 轮 | 第 10 轮 | 说明 |
| --- | --- | --- | --- |
| 独立 Reviewer 结论 | approve | **无**（Wave C 8 个子 Agent 因 429 中断） | 缺口；恢复后应补 |
| 独立 QA 结论 | pass-with-gaps | **无**（同上） | 缺口 |
| 替代性验证 | — | **协调者探针矩阵 44 条 + 变异体 9 个**（报告 95） | 变异体 9/9 全部可观测 → 9 条防御均为承重墙；发现并修复 F1/F2 两处真实缺陷 |
| 发布卫生 | GO | **GO**（报告 96） | 并指出报告 88 回显个人路径 → 已脱敏 |
| 桌面实测 | 未做 | **未做** | 净化结果在真实渲染器中的表现仍未实测（BL-079） |

验证缺口：无独立 Reviewer/QA 结论（自审偏差风险）；未做隔离 Obsidian 桌面实测（Dataview/Templater/MathJax/嵌套容器围栏/CRLF 的运行时行为）；CommonMark 缩进语义为规范推导未做渲染对照；真实 10 万字回复插入耗时未实测；TDD 红→绿日志仍只在子 Agent 报告中（仓库内可用 HEAD~ 缺少新 API 静态证明旧代码上测试会失败）。

覆盖率读数说明：v8 覆盖率在连续两次相同代码的运行间有 ±0.02% 的波动（实测 87.99/81.63/90.66/87.99 与 88.01/81.64/90.66/88.01），本表取最后一次实测值；分母与用例数（40 文件 / 533 用例）稳定。
