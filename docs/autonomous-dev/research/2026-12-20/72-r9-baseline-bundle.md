# 72 — 第 9 轮 BL-066 实施前基线与包体预算（r9-baseline-bundle）

- 角色/日期：`r9-baseline-bundle`（只读基线记录；仅写本报告，不改源码/测试/配置/其它文档）；2026-12-20；分支 `feat/autonomous-dev` @ `acff248`（`docs(autonomous-dev): record round 8 banner settings action`）[亲自验证]
- 环境：Windows 11 Pro for Workstations（10.0.26300）、PowerShell 7.6.11、Node v22.23.1、npm 10.9.8 [亲自验证]
- 结论：第 9 轮起点全部门禁通过，与第 8 轮记录一致；`main.js` **284,743 B** / 门禁 294,912 B，余量 **10,169 B（3.45%）**。BL-066（用量 UI：提示缓存命中率 + 本轮/会话累计）预计 **+1.5–2.7 KB**，落地后余量约 **7.5–8.7 KB（2.53–2.94%）**，**可行但必须收紧实现**，不得顺带扩 view/CSS/依赖。

## 1. 范围与方法

- 全部命令在仓库根目录用 PowerShell 7.6.11 执行：`git status --short --branch`、`git log -1 --oneline`、`npm run typecheck`、`npm run lint`、`npm run lint:obsidian`、`npm run test:coverage`（2 次）、`npm run build`（2 次）、`node scripts/verify-bundle.mjs`、只读 esbuild metafile（`write:false`，不落盘）[亲自验证]
- 副作用仅限 gitignored 产物：`main.js`（`.gitignore:10`）与 `coverage/`（`.gitignore:65`）；未启动 Obsidian、未接触真实 Vault、未改任何文件 [亲自验证]
- 工作区说明：任务预期“clean”，实测**已跟踪文件干净（`git diff --stat` 为空）**；基线命令运行期间未跟踪项仅 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`（本轮实施计划），`build`/`test:coverage` 前后 `git status --short --branch` 完全一致；之后并行子 Agent 的报告（69、本报告 72）才出现在未跟踪列表，不影响已跟踪基线 [亲自验证]

## 2. 门禁实跑结果（2026-12-20）

| 门禁 | 结果 | 备注 |
| --- | --- | --- |
| `git log -1 --oneline` | `acff248 docs(autonomous-dev): record round 8 banner settings action` | 与 `origin/feat/autonomous-dev` 同步 [亲自验证] |
| `npm run typecheck` | exit 0，0 错误 | `tsc --noEmit` [亲自验证] |
| `npm run lint` | exit 0，0 errors / 0 warnings | `eslint . --max-warnings=0` [亲自验证] |
| `npm run lint:obsidian` | exit 0，**0 errors / 1 warning** | 既有 warning：`src/settings-tab.ts:6:14` `obsidianmd/settings-tab/prefer-setting-definitions` [亲自验证] |
| `npm run test:coverage`（2 次） | exit 0；**40 文件 / 492 用例全过**（两次一致） | 见下覆盖率说明 [亲自验证] |
| `npm run build`（2 次） | exit 0；`[verify-bundle] OK: main.js 284743 bytes (< 294912), obsidian external, version 0.3.2.` | 两次 `main.js` SHA-256 相同（构建确定）[亲自验证] |
| `node scripts/verify-bundle.mjs` | exit 0 | 输出同上，独立复跑确认 [亲自验证] |

- 覆盖率 All files（两次运行）：
  - Run 1：**87.51% Stmts / 80.62% Branch / 90.24% Funcs / 87.51% Lines**
  - Run 2：**87.51% Stmts / 80.60% Branch / 90.24% Funcs / 87.51% Lines**（与 `STATE.md:54`、`EVALUATION.md:239` 记录的 80.60 一致）
  - 说明：两次仅 Branch 相差 0.02 pp，Stmts/Funcs/Lines 与用例数完全一致；计划门槛“不低于 87.51/80.60/90.24/87.51”两次均满足。记录基线沿用 **87.51/80.60/90.24/87.51**，并标注 v8 Branch 存在 ±0.02 pp 观测抖动 [亲自验证]
- 关键文件覆盖率（Run 2）：`src/ui/sidebar-model.ts` **100 / 97.64 / 100 / 100**；`src/t3/protocol-v2.ts` **95.11 / 77.31 / 94.28 / 95.11**；`src/t3/backend.ts` **100 / 100 / 100 / 100**；`src/ui/ObsidianT3CodeView.ts` **82.28 / 75.17 / 85.84 / 82.28**；per-file 100% 阈值（`src/context.ts`、`src/t3/{rpc,transcript}.ts`）通过 [亲自验证 + 源码确认 `vitest.config.mts:18-21`]

## 3. 包体与发布基线

| 指标 | 实测值 | 证据 |
| --- | --- | --- |
| `main.js` 字节 | **284,743 B** | `stat`、`verify-bundle` [亲自验证] |
| `main.js` SHA-256 | `83bde754faffc030569d19c9ef08135fb5c617b8444e7f220a0554a17f7f9e99` | 两次 build 一致 [亲自验证] |
| 门禁 | **294,912 B**（288 KiB）；`sizeBytes >= MAX_BUNDLE_BYTES` 即失败 | `scripts/bundlePolicy.mjs:6,18` [源码确认] |
| 余量 | **10,169 B（3.45%）**；实际最大可再增 10,168 B（最大可通过 294,911 B） | 294,912 − 284,743 [亲自验证 + 源码确认] |
| 已用门禁比例 | 96.55% | 284,743 / 294,912 [亲自验证] |
| 版本 / external | 0.3.2（manifest = package）；`obsidian` 外部化；`require("obsidian")` 检查通过 | `manifest.json:4`、`package.json:3`、`bundlePolicy.mjs:24` [亲自验证] |
| 运行时依赖 | **0**（无 dependencies/peer/optional；devDependencies 11） | `package.json` [亲自验证] |
| bundle 输入 | 33 个，全部在 `src/`，0 个 `node_modules`/`tests/` | 只读 metafile [亲自验证] |
| 模块贡献（minified） | `protocol-v2.ts` 18,290 B；`sidebar-model.ts` 8,973 B；`backend.ts` 267 B | 只读 metafile [亲自验证] |
| `styles.css`（工作副本） | **54,329 B**，已跟踪且无改动（`git diff` 为空） | `stat` [亲自验证] |
| 压缩配置 | production minify、`charset: 'utf8'`、`sourcemap: false`、`treeShaking: true` | `esbuild.config.mjs:15-20` [源码确认] |

- 与第 8 轮报告 62 的差异：报告 62 记录的是未提交 BL-004 工作区 284,566 B（HEAD `6212f80`）；复核修复后提交 `06c24ab`/`acff248`，当前 HEAD 为 284,743 B（+177 B），`styles.css` 54,329 B（报告 62 为 54,356 B）。本报告以 HEAD `acff248` 为准 [亲自验证 + 文档描述 `62-r8-bundle-audit.md:8,30`]

## 4. BL-066 包体影响估算（实施前，非实测构建）

计划改动仅 `src/t3/protocol-v2.ts` + `src/t3/backend.ts`（`usageBreakdown` 解析与聚合）与 `src/ui/sidebar-model.ts`（`formatContextUsage` 命中率/本轮/会话行），不改 `ObsidianT3CodeView.ts`、不改 `styles.css`（`docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md:9-37`）[文档描述]。

| 场景（十进制 KB） | 增量 | 新 `main.js` | 余量 | 余量占门禁 | 消耗现余量 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 基线（HEAD `acff248`） | 0 | 284,743 B | 10,169 B | 3.45% | — |
| 协议解析（`protocol-v2.ts`/`backend.ts`） | +0.8–1.5 KB（800–1,500 B） | 285,543–286,243 B | 8,669–9,369 B | 2.94–3.18% | 7.9–14.8% |
| 用量 UI（`sidebar-model.ts`） | +0.6–1.2 KB（600–1,200 B） | 285,343–285,943 B | 8,969–9,569 B | 3.04–3.24% | 5.9–11.8% |
| **合计** | **+1.5–2.7 KB（1,500–2,700 B）** | **286,243–287,443 B** | **7,469–8,669 B** | **2.53–2.94%** | **14.8–26.6%** |

- 若按二进制 KB 计（1,536–2,765 B），合计新体积 286,279–287,508 B，余量 7,404–8,633 B（2.51–2.93%）[推测，按字节换算]。
- 估算依据：`TokenUsageTotals`/`TokenUsageBreakdown` 为 TS 接口，编译后擦除；增量主要来自 `extractContextUsage` 中按 active `providerThreadId` 过滤的 turn 遍历/求和/字段校验（复用已有 `num()`/`str()`，属性名如 `usageBreakdown`/`latestTurn`/`session`/`cacheCreationTokens` 在 minify 下保留）与 `formatContextUsage` 新增模板字符串及中文文案（UTF-8 3 B/字，约 15–20 个新汉字）[源码确认 `protocol-v2.ts:331-420`、`sidebar-model.ts:206-233`；推测增量]。
- **收紧要求（flag）**：是。落地后已用门禁约 97.1–97.5%，余量跌破 3%（2.5–2.9%）。实施须：① 严格只改计划列出的 3 个源文件，不改 view/CSS、不新增依赖；② 复用 `num()`、`toLocaleString('en-US')` 与现有字符串片段，不新增正则表/大段文案；③ 不新增仅测试用的生产代码；④ 实现后立即 `npm run build` + `node scripts/verify-bundle.mjs` 实测并记录新字节；若实测增量 >2.7 KB，需在复核中说明并评估裁剪；⑤ BL-013（软预警）仍未落地，建议本轮或紧随其后排期 [推测]。

## 5. 构建副作用与工作区状态

- `npm run build` 依次执行 `sync-skills` → esbuild production → verify-bundle；仅重生成 gitignored 的 `main.js`；`src/skills/skill-content.generated.ts` 重写后与已跟踪内容一致（`git diff --stat` 为空）[亲自验证]
- `npm run test:coverage` 仅重生成 gitignored 的 `coverage/`（text + html，未生成 json summary）[亲自验证]
- build 后 `git status --short --branch`：`## feat/autonomous-dev...origin/feat/autonomous-dev` + `?? docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`，与 build 前一致（并行子 Agent 报告随后出现，属预期）[亲自验证]

## 6. 关键要点

- 第 9 轮起点（HEAD `acff248`）：typecheck 0、lint 0、lint:obsidian 0 errors/1 既有 warning（`src/settings-tab.ts:6:14`）、**40 文件 / 492 用例全过**、覆盖率 **87.51/80.60/90.24/87.51**（Branch 两次实测 80.60–80.62）、运行时依赖 0、版本 0.3.2 [亲自验证]。
- `main.js` **284,743 B**，门禁 294,912 B，余量 **10,169 B（3.45%）**，已用 96.55%；两次 build SHA-256 一致，构建确定；`styles.css` 54,329 B [亲自验证]。
- BL-066 预计 +1.5–2.7 KB，落地后余量约 **7.5–8.7 KB（2.53–2.94%）**，可行但必须收紧：只改 `protocol-v2.ts`/`backend.ts`/`sidebar-model.ts`，不加 CSS/依赖/正则表，实现后实测 [推测 + 文档描述]。
- 工作区已跟踪文件干净，仅未跟踪本轮计划文件；build/coverage 只写 gitignored 产物，前后 `git status` 不变 [亲自验证]。

## 7. 候选 Backlog 项（7 项评分；`U×I×E×F/(D+M+R)`）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-013 | 包体积预警与 esbuild metafile 报告（软告警；不改硬门禁） | 3 | 4 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 余量 10,169 B（3.45%）、已用 96.55%，BL-066 后预计跌破 3%，无软预警时触顶只能构建失败 [沿用 `BACKLOG.md:51`，亲自验证现状] |
| BL-066 | 用量 UI：提示缓存命中率 + 本轮/会话累计 | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | **14.40** | 本轮实施项；现有代码已解析所需字段，包体估 +1.5–2.7 KB 可承受但须收紧 [沿用 `BACKLOG.md:80`，亲自验证基线 + 推测增量] |
| R9-FU1 | BL-013 阈值校准：以当前 96.55% 为基线设增量/绝对软告警（或上调至 98%） | 2 | 3 | 0.9 | 4 | 1 | 1 | 1 | **7.20** | 若 BL-013 按旧 90%/95% 阈值落地会立即告警，需随 BL-013 一并校准 [推测] |

## 8. 待验证问题

1. BL-066 真实包体增量是否落在 +1.5–2.7 KB？实现后须重跑 `npm run build` + `verify-bundle` 记录新字节与 SHA-256；超 2.7 KB 需复核原因 [推测]。
2. v8 Branch 覆盖率两次运行 80.60 vs 80.62 的抖动来源（哪一分支计数不稳定）及是否影响后续“不低于基线”判断；是否需要固定并发/顺序 [推测]。
3. `coverage/` 未输出 `coverage-summary.json`（仅 text/html），是否需要在 `vitest.config.mts` 增加 `json-summary` 以便机器读取基线与对比（非本轮范围）[源码确认 + 推测]。
4. BL-013 软告警阈值如何与当前 96.55% 已用比例兼容（绝对 95% 会立即触发，增量告警或 98% 阈值更合理）[推测]。
5. 未跟踪的 `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md` 是否随第 9 轮文档提交一并入库（当前不在 HEAD）[亲自验证]。
