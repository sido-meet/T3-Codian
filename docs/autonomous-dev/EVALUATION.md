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
