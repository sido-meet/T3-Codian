# 初始产品评估基线（第 1 轮 / 2026-12-20）

- 仓库：`E:\Projects\T3-Codian`；分支 `feat/autonomous-dev`；HEAD `510c56c`（= `origin/main`，release `0.3.2`）；`manifest.json` / `package.json` 版本 `0.3.2`；`minAppVersion` `1.7.2`；`isDesktopOnly: true`。
- 原则：只记录真实可复现测量；无法量化或未实际运行的项标注为缺口，不编造。桌面/真实 Vault 本轮一律未触碰。

## 1 命令与原始输出摘要

| 命令 | 结果 | 来源 |
| --- | --- | --- |
| `npm run typecheck`（`tsc --noEmit`） | 退出码 0，0 错误 | 主协调者实测（2026-12-20） |
| `npm run lint`（`eslint . --max-warnings=0`） | 退出码 0，0 警告/错误 | 主协调者实测 |
| `npm run lint:obsidian` | 0 errors / 1 warning：`src/settings-tab.ts:5` `PluginSettingTab` 未实现 `getSettingDefinitions`（Obsidian 1.13 声明式设置 API；`minAppVersion` 1.7.2 允许暂留） | 主协调者实测 |
| `npm run test:coverage` | 35 测试文件 / 263 用例全过；All files 87.25% Stmts / 79.63% Branch / 89.86% Funcs / 87.25% Lines | 主协调者实测 |
| `npm run build` + `verify-bundle.mjs` | 通过；`main.js` 273,020 字节 < 门禁 294,912（288 KiB），余量 21,892 字节（7.4%）；`obsidian` external；版本 0.3.2 | 主协调者实测 |
| `styles.css` 工作区 | 54,199 字节（1847 行；注意 `.gitattributes` LF，Windows 工作区可能 CRLF，发布口径以 CI 文件为准） | 本地测量 |
| `npx vitest run tests/obsidian-index.test.ts tests/retrieval.test.ts` | 2 文件 / 12 用例全过；`Duration 2.78s`（tests 1.45s；obsidian-index 1063ms，其中 5,000 笔记用例 1041ms；retrieval 383ms，其中 5,000 记录 1 跳用例 364ms）；含启动墙钟 10,413ms | 本轮实测 |
| `npm audit --omit=dev --json` | 退出码 0；vulnerabilities 全 0（info/low/moderate/high/critical = 0）；依赖树 prod=1（根项目本身）、dev=428、optional=54、peer=6 | 本轮实测 |

5,000 笔记性能测试断言（源码确认）：`tests/obsidian-index.test.ts:217-218` 同步 `@` 检索 p95 < 500ms、异步正文检索 p95 < 1000ms；`tests/retrieval.test.ts:116` 1 跳关系扩展 p95 < 200ms。**实际 p95 数值未打印**，仅记录总耗时与断言通过。

## 2 基线指标表

| 指标 | 基线值 | 证据 |
| --- | --- | --- |
| 源码文件 / 总行数 | 37 文件 / 12,593 行 | `src/**/*.ts` 逐文件统计 |
| 模块行数（文件数） | ui 6,004 (9)；t3 4,349 (15)；context 958 (3)；editing 507 (2)；root 421 (4)；sessions 183 (1)；skills 171 (3) | 同上 |
| 最大源码文件 Top 5 | `ObsidianT3CodeView.ts` 4,737（占 src 37.6%）；`rpc-backend.ts` 1,061；`protocol-v2.ts` 979；`sidebar-model.ts` 469；`backend-manager.ts` 409 | 同上 |
| 测试文件 / 用例 / 行数 | 35 规范测试文件（+ `tests/__mocks__/obsidian.ts`、`tests/setup.ts` 共 37 个 .ts）/ 263 用例 / 10,328 行 | Glob + 行统计 + 主协调者实测 |
| 主文件命令 / Ribbon / 设置页 | 命令 4：`open-chat`、`insert-history-reply`、`search-sessions`、`view-edit-audit`；Ribbon 图标 1；`SettingsTab` 1（`main.ts:160-184`） | 源码确认 |
| 设置项 | `Settings` 接口 11 字段；设置页 11 个 `Setting` 行（9 个配置字段：后端模式/serverUrl/cliPath/项目目录/项目 ID/允许 Vault 非审批/Provider/模型/模型预设 + 保存 + 配对码）；`includeNote` 由侧栏底部开关控制 | `settings.ts:7-19`、`settings-tab.ts:23-118`、`settings.ts:32` |
| 视图 / 弹层 | 1 个 `ItemView`（`ObsidianT3CodeView`）；3 个 `Modal`（`ConfirmModal`、`EditAuditModal`、`EditReviewModal`）；侧栏内 7 个 `role=dialog` 弹层（history/model/usage/perm/capabilities/skills/tab-overflow）+ 1 个历史回复面板 `role=dialog` + 1 个 `@` 列表 `role=listbox` | Glob + 源码 grep |
| 依赖 | `package.json` 无 `dependencies`（0 运行时依赖）；`devDependencies` 11 个 | `package.json:17-29` |
| 可访问性基础 | 源码 `aria-*` 出现 116 次 / 19 种（`aria-label` 44、`aria-expanded` 26、`aria-haspopup` 8、`aria-pressed` 7、`aria-activedescendant` 4、`aria-selected` 3、`aria-current` 3、`aria-live` 2 等）；`role` 出现 44 次；`keydown` 处理 5 处；`prefers-reduced-motion` 媒体查询 2 处；`sr-only`/视觉隐藏类 0 处；`aria-live` 仅用于回复预览 `polite` 与消息区 `role=log aria-live=off` | grep 统计源码确认 |
| i18n 状态 | 无任何 i18n/locale 模块或语言切换；UI 文案（命令名、Notice、设置页、弹层、提示）全部硬编码简体中文；README 有英文 `README.md` 与中文 `README.zh-CN.md` 双语，文档主体（docs/、AGENTS、CHANGELOG）为中文 | grep（命中均为 `toLocaleLowerCase/localeCompare`）+ 源码抽样 |
| 文档 | 根目录 6 个 md 共 614 行（README 165 / README.zh-CN 165 / CHANGELOG 112 / CONTRIBUTING 73 / CLAUDE 55 / AGENTS 44）；`docs/` 32 个 md（不含 autonomous-dev）共 3,474 行，含 10 篇 ADR、STATUS 369 行；`scripts/` 7 个脚本；`LICENSE` 存在 | 逐文件统计 |
| 典型任务操作步骤（**基于代码流程估算**，非实测） | 打开侧栏 1 步（Ribbon 或命令）；带上下文提问 ≈3–5 步（打开 → 输入问题/底部按钮附带笔记或选区 → 可选 `@`+查询+Enter 挂载 → Enter 发送）；引用选区 ≈2 步（编辑器选中 → 附带/发送）；采纳到笔记 ≈1–2 步（回复末段点"插入/复制"）或历史回复选择器 ≈3 步（命令 → 搜索 → Enter）；恢复会话 ≈2 步（命令/历史按钮 → 点击会话；重载后标签与草稿自动恢复 ≈0 步）；首次配置 ≈4–6 步（设置页填项目目录/模型 → 保存） | 源码流程确认（估算） |
| 网络面 | 仅 `window.fetch`/`WebSocket` 指向本机回环发现与 T3 Server；唯一外链为 `https://app.t3.codes` 以 `noopener,noreferrer` 打开；无遥测/上报调用 | grep 源码确认 |

## 3 11 维度基线判定

| 维度 | 基线判定 | 证据 / 缺口 |
| --- | --- | --- |
| 核心工作流完成效率 | 4 / 5 | 核心链路短（打开 1 步、采纳 1 步、恢复 2 步、草稿/标签重载自动恢复）；README 快速开始 6 步。缺口：步骤为代码估算未实测；STATUS 记录首字时延曾为 15.5–19.8s（PRD 目标 2s），本轮未重测 |
| Obsidian 原生融合程度 | 5 / 5 | 使用 `ItemView`、`Plugin`、`Modal`、`Setting`、`MarkdownView`/`Editor.replaceRange/getSelection`、`MetadataCache`、`Vault`、`Workspace`、`MarkdownRenderer.render`、`processFrontMatter`、`setIcon`、`setCssProps`；`styles.css` 引用 Obsidian CSS 变量 378 处、`prefers-reduced-motion`、`@media (hover)`。缺口：未迁移 1.13 声明式设置（1 warning）；无桌面实机本轮 |
| T3 Code 集成完整度 | 4 / 5 | RPC v2 优先 + CLI 降级；线程/模型/权限/停止/审批/断线 `afterSequence` 追平/快照回落/幂等写/未确认写保护，能力不支持时诚实抛错或标注（`cli-backend.ts`、`protocol-v2.ts`、能力面板只读）。缺口：Issue #60 原生工具桥受上游阻塞；本轮未连真实 T3 Server 复验；CLI-only 缺停止/审批为上游限制 |
| 上下文质量 | 4 / 5 | 统一 Context Pack 8,000 字符 Unicode 预算，Inspector 展示来源/截断/排除并阻断溢出，Vault 内容置于随机 nonce 不可信 JSON 边界，1/2 跳扩展前预检，Markdown 净化与嵌入拦截（对应测试与 STATUS 0.3.0）。缺口：无相关性量化样本基准（Precision@k/人工评分），本轮未重跑注入用例 |
| 知识关联能力 | 4 / 5 | `@` 覆盖名称/别名/标签/标题/块/属性/正文/出链/反链；反链/出链/共享标签/项目属性 1 跳默认、2 跳需确认；5,000 笔记 p95 守卫存在。缺口：无局部图谱视图/图谱可视化（仅关系扩展与检索）；实际 p95 值未输出；相关性未量化 |
| 交互体验 | 4 / 5 | 键盘导航（`@` 列表 ↑↓/Enter/Tab/Esc、回复选择器、模型过滤、Escape 关弹层）、ARIA 116 次覆盖 19 类、240–600px 响应式与弹层视口夹紧、主题随 Obsidian 变量、`Modal` 替换 `window.confirm`。缺口：无自动化 a11y 测试（axe/对比度/焦点序）；流式消息区 `aria-live=off`，新回复不向读屏器播报；无 `sr-only`；窄栏/主题表现仅来自 STATUS 历史实机记录 |
| 稳定性 | 4 / 5 | typecheck/lint 0，263/263 用例全过，覆盖率 87.25% Stmts / 79.63% Branch（均高于目标线 86/80），断线重连/幂等/未确认写/竞态回归测试齐全。缺口：本轮无真机断线重连复验；多轮运行 flaky 率未统计；开放项 #60（阻塞）、PR #67（待用户合并） |
| 性能 | 4 / 5 | `main.js` 273,020 B，硬门禁余量 21,892 B（7.4%）；`styles.css` 54,199 B；0 运行时依赖；5,000 笔记测试 12 用例总计 1.45s、断言通过。缺口：实际 p95 数值未记录；首字时延未测且历史值高于 PRD 目标；无内存/长会话渲染基准 |
| 隐私与安全 | 4 / 5 | 回环来源校验、`realpath` 防符号链接越界、Vault 重叠默认锁定「需要审批」（高风险开关默认关）、Markdown 净化、配对码仅内存、凭据脱敏、零遥测；`npm audit --omit=dev` 0 漏洞。缺口：`--omit=dev` 外 428 个 dev 包未审计；STATUS 记载历史曾泄漏 Lark `base_token`，需用户侧轮换；完整安全审计由其他 Agent 负责，本表仅列基线 |
| 可维护性 | 3 / 5 | 模块分层清晰（ui/t3/context/editing/sessions/skills），测试行数 10,328、覆盖率达标、类型严格、文档 38 份 4,088 行与代码大体一致、7 个脚本。缺口：`ObsidianT3CodeView.ts` 单文件 4,737 行占源码 37.6%，是主要可维护性风险；`docs/STATUS.md` 含旧插件 ID `t3-codian` 部署路径等历史条目；设置页 1 个 Obsidian lint warning |
| 安装和上手成本 | 3 / 5 | 双语 README 各 165 行、安装三选一（BRAT 4 步 / 手动 4 步 / 源码 4 步）、快速开始 6 步、隐私披露含网络与 Vault 外文件。缺口：尚未上架社区插件市场（`community-plugins.json` 无 `t-three-codian`，0.3.2 审核修复待用户发布）；需本机 T3 Code + 已登录 Agent + 登记项目；仅桌面端；示意图非真实截图 |

## 4 验证缺口

1. 本轮未启动隔离 Obsidian 桌面实例与真实 T3 Server；桌面交互、主题、窄栏、断线流程仅引用 `docs/STATUS.md` 历史记录（文档描述级）。
2. 5,000 笔记/记录基准只跑了 vitest 总计耗时，**真实 p95 数值未输出**；无法与后续轮次做精确数值对比（只能对比断言通过/失败与总耗时）。
3. 首字时延（TTFT）与端到端回复耗时未测；历史值 15.5–19.8s 未确认是否改善。
4. `npm audit` 仅 `--omit=dev`；428 个 devDependency 传递包未审计。
5. 无自动化可访问性检查（axe、对比度、键盘焦点顺序、读屏器播报）；ARIA 统计为源码 grep 计数，不等于运行时有效。
6. 操作步骤为源码/README 推导的估算，未做人工计时或任务完成率实验。
7. 上下文/关系检索相关性无样本集基准（只有延迟与结构断言）。
8. 未验证 macOS / Linux 平台；移动端明确不支持。
9. `styles.css` 工作区字节数可能受 CRLF 影响，跨平台发布字节数以仓库 LF 为准（`main.js` 不受影响）。
10. 社区插件目录未上架，0.3.2 审核结果需用户发布后确认。

## 5 下一轮应追踪的指标

- 门禁与体积：typecheck/lint/lint:obsidian 错误与警告数；`main.js` 字节数与门禁余量（必须 > 0）；`styles.css` 字节数；运行时依赖保持 0。
- 测试与覆盖：测试文件数/用例数、通过率（必须 100%）、四项覆盖率（下限 86% Stmts / 80% Branch）、flaky 次数。
- 代码结构：`src` 总行数、`ObsidianT3CodeView.ts` 行数及占比、>1,000 行文件数、最大文件行数。
- 性能：`@` 同步/异步检索与 1 跳扩展的实际 p95 数值（建议让基准输出数值）、测试总耗时、TTFT 中位数/p95、长会话渲染耗时与内存。
- 体验与无障碍：ARIA 属性种类与数量、无名称交互控件数、`sr-only`/`aria-live` 播报状态、axe 违规数（目标 0）、典型任务步骤数与操作耗时。
- i18n：是否引入 locale 层、可切换语言数、UI 文案本地化覆盖率（当前 0%）。
- 安全与合规：`npm audit --omit=dev` 漏洞数、`lint:obsidian` 警告数（目标 0）、开放 Issue/PR 数（#60 阻塞状态、#67 合并状态）、社区目录上架状态（listed 布尔）。
- 上下文质量：相关笔记样本集上的命中/相关性指标、注入用例对抗结果、Context Pack 实际发送 token/字符与截断率。
- 文档一致性：README 英/中与代码行为差异数、`docs/STATUS.md` 过期条目数。
