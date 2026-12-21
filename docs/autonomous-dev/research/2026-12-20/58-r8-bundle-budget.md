# 58 — 第 8 轮 BL-004 基线审计：包体预算与工程门禁（r8-bundle-budget）

- 角色/日期：`r8-bundle-budget`（只读基线审计；仅写本报告，不改源码/测试/配置/其它文档）；2026-12-20；分支 `feat/autonomous-dev` @ `6212f808aeb9cee82096d4a1d938ee8eac160543`（`docs(autonomous-dev): record round 7 minimax evaluation`，2026-12-20T19:00:45+09:00），与 `origin/feat/autonomous-dev` 同步；已跟踪文件全程无改动，审计结束时 `git status --short` 仅列出未跟踪文件（并行子 Agent 报告及本报告）[亲自验证]
- 环境：Windows 11 Pro for Workstations（10.0.26300）、PowerShell 7.6.11、Node v22.23.1、npm 10.9.8 [亲自验证]
- 结论：Round 8 起点与 Round 7 记录完全一致，所有门禁通过；`main.js` 282,801 B / 门禁 294,912 B，余量 12,111 B（4.11%）。BL-004 预计仅增约 0.4–1 KB JS、可 0 CSS（复用现有 `openPluginSettings()`、`this.button()` 与 `.t3c-banner-actions`），实施后仍余约 3.8–4.0%，无需改 ADR-0009 门禁或引入依赖。

## 1. 范围与方法

- 只读执行：`npm run typecheck`、`npm run lint`、`npm run lint:obsidian`、`npm run test:coverage`、`npm run build`、`node scripts/verify-bundle.mjs`、`git status/log/cat-file/ls-files`、只读 esbuild metafile（`write:false`，不落盘）[亲自验证]
- 副作用仅限 gitignored 产物：build 重生成 `main.js`（`.gitignore:10`），coverage 重生成 `coverage/`（`.gitignore:65`）；`npm run build` 内部的 `scripts/sync-skills.mjs` 会重写 `src/skills/skill-content.generated.ts`，但输出与原文件一致、git diff 为空 [亲自验证]
- 未做：未启动 Obsidian 桌面、未接触真实 Vault、未修改任何源码/测试/配置 [亲自验证]

## 2. 门禁实跑结果（PowerShell 7.6.11，2026-12-20）

| 门禁 | 结果 | 耗时（单次，仅参考） | 备注 |
| --- | --- | --- | --- |
| `npm run typecheck` | exit 0，0 错误 | 10.5 s | `tsc --noEmit` [亲自验证] |
| `npm run lint` | exit 0，0 错误 0 警告 | 27.8 s | `eslint . --max-warnings=0` [亲自验证] |
| `npm run lint:obsidian` | exit 0，**0 errors / 1 warning** | 39.5 s | 既有 warning 位于 `src/settings-tab.ts:6:14`（`obsidianmd/settings-tab/prefer-setting-definitions`）；终端勾号显示为“鉁?”是 PowerShell 管道编码显示问题，不影响计数 [亲自验证] |
| `npm run test:coverage` | exit 0；**40 个测试文件 / 481 个用例全过**（两次独立运行结果一致） | Vitest `Duration 19.20s`；PowerShell wall 约 21.2–21.7 s | All files **87.39% Stmts / 80.48% Branch / 90.07% Funcs / 87.39% Lines**；`sidebar-model.ts` 100/97.46/100/100，`ObsidianT3CodeView.ts` 82.03/74.96/85.38/82.03；per-file 100% 阈值见 `vitest.config.mts:18-21`（`src/context.ts`、`src/t3/{rpc,transcript}.ts`，均通过）[亲自验证] |
| `npm run build` | exit 0（1.3 s） | — | 流程 `sync-skills` → esbuild production（`esbuild.config.mjs:8-22`）→ verify-bundle；输出 `[verify-bundle] OK: main.js 282801 bytes (< 294912), obsidian external, version 0.3.2.` [亲自验证] |
| `node scripts/verify-bundle.mjs` | exit 0 | — | 输出同上，独立复跑确认 [亲自验证] |

与 Round 7 记录对比：40 文件 / 481 用例、87.39/80.48/90.07/87.39、`main.js` 282,801 B、0 运行时依赖均一致（`EVALUATION.md:204-213`、`STATE.md:47`）[文档描述]；本次实跑结果与之一致 [亲自验证]。表内耗时均为单次 PowerShell wall 时间，仅作参考、非基准 [亲自验证]。

## 3. 包体积、门禁与构建机制

- ADR-0009（`docs/adr/0009-bundle-budget-288kib.md:10-20`）：门禁从 256 KiB 调整为 **288 KiB（294,912 B）**；保持 0 新增运行时依赖与 `obsidian` external；仍是 `npm run build` 硬失败条件。文中“约 272 KB / 余量约 22 KB”已过时 [文档描述]；当前实测 282,801 B / 余量 12,111 B [亲自验证]。
- `scripts/bundlePolicy.mjs:6`：`MAX_BUNDLE_BYTES = 288 * 1024`；`collectBundleViolations`（`:15-40`）检查：
  1. `sizeBytes >= MAX_BUNDLE_BYTES` 即失败（`:18`）→ 最大可通过 294,911 B（当前实际可再增 **12,110 B**；名义余量 294,912 − 282,801 = 12,111 B）；无软告警阈值。
  2. bundle 文本必须匹配 `/require\(\s*["']obsidian["']\s*\)/`（`:24`，不得内联 Obsidian）。
  3. `manifest.version === package.version`（`:30-33`，当前均 0.3.2）。
  4. 可选 releaseTag（`:36-38`）：传入时须等于 manifest 版本且匹配 `x.y.z`。
  不检查 `styles.css`、`versions.json` 或依赖数量 [源码确认]。
- `scripts/verify-bundle.mjs`：缺 `main.js` 即失败（`:13-15`）；任一违规打印 `[verify-bundle] FAIL: ...` 并 exit 1（`:8-11,31-35`）；成功打印 `:37` 的 OK 行。调用点：`npm run build`（`package.json:8`）、CI 的 `npm run build`（`.github/workflows/ci.yml:48`）、release 带 tag 调用 `node scripts/verify-bundle.mjs "$GITHUB_REF_NAME"`（`.github/workflows/release.yml:27`）[源码确认]。
- 当前 `main.js`：**282,801 B**；占门禁 **95.89%**，余量 **12,111 B（4.11%）**；版本 0.3.2（`manifest.json:4`、`package.json:3`，`minAppVersion 1.7.2`）；SHA-256 `cde358c78b5aa23dd0cf5530ef890bc3048ae2ed76319d15216c064a3a921ebe` [亲自验证]。
- 构建确定性：build 前后 `main.js` SHA-256 完全一致（仅 mtime 变为 19:12:40）；build 后无已跟踪文件改动（`git diff` 为空）[亲自验证]。
- 只读 metafile 重建（`write:false`，参数同 `esbuild.config.mjs`）：输出 282,801 B；33 个输入全部在 `src/` 下，**0 个 `node_modules` 输入**；贡献前列：`ObsidianT3CodeView.ts` 131,533 B（46.5%）、`rpc-backend.ts` 23,719 B（8.4%）、`protocol-v2.ts` 18,290 B（6.5%）、`backend-manager.ts` 11,444 B（4.0%）、`sidebar-model.ts` 7,525 B（2.7%）[亲自验证]。06 报告的 128,145 / 7,471 B 为旧基线，已随迭代 5 等改动增长。
- 运行时依赖：`package.json:1-30` 无 `dependencies` / `peerDependencies` / `optionalDependencies`；11 个 devDependencies（`package.json:17-29`）[亲自验证]。

## 4. styles.css 与行尾口径

- 工作区 `styles.css`：**54,298 B**、1,893 行、SHA-256 `641e93f039a1b7cc77545ace55ac351e408c7387c51d78816eec7703aa9a5d27`；mtime 13:06:58（本轮未修改）[亲自验证]。
- git 对象与行尾：`HEAD:styles.css` blob `84d3c3f7e66bff3f4260e59c8f5b8bb7fba069c8`，`git cat-file -s` = **54,298 B**；`git ls-files --eol` 为 `i/lf w/lf attr/text=auto eol=lf`；`.gitattributes` 首行 `* text=auto eol=lf`（仅 `*.ps1/*.cmd/*.bat` 强制 CRLF）。本工作区为 LF，git 对象与工作副本同大小，**无 CRLF 差异** [亲自验证]。
- 历史口径：`EVALUATION.md:16` 与 06 报告的 54,199 B 是提交 `7383a13` 时的大小；`73a7dfc`（迭代 1）后为 54,298 B（+99 B）。后续对比请以 54,298 B 为准 [亲自验证 `git log`/`git cat-file`]。
- 门禁不检查 `styles.css`，但发布包仍包含它，应避免无谓 CSS 增长 [源码确认 `bundlePolicy.mjs:15-40`]。

## 5. BL-004 包体预算影响估算

BL-004（`BACKLOG.md:26`）：配置类错误横幅提供「打开设置」+ 回归测试。以下为源码确认与 minified 模式长度的推算，**未改源码、非实测构建**：

- **现成能力复用**：`openPluginSettings()` 已存在于 `ObsidianT3CodeView.ts:1601-1608`；已有 3 处「打开设置」按钮调用它（`:2470, :2587, :2760`）；该 helper 在 `main.js` 中仅 119 B 且已打包，增量 0 [亲自验证 main.js 片段 + 源码确认]。
- **JS 增量估算**：现有 banner「重试」按钮创建片段 70 B minified（`this.bannerRetryBtn=this.button(o,"重试",()=>this.retryFromBanner())`）；新增「打开设置」按钮同构约 76–100 B；`hidden` 状态更新约 50–65 B；`StatusBanner` 增加 `showSettings?: boolean`（TS 接口编译后擦除，0 B），在若干配置类返回分支加 `showSettings:!0`（每处约 17 B）及分类条件约 60–150 B。按 minified 片段估算合计 **≈0.4–1 KB（保守上限 <1 KB；细算约 370–600 B）**；测试代码不进 `main.js` [源码确认 + 推测]。
- **CSS 影响**：`.t3c-banner-actions` 已是 `display:flex; align-items:center; gap:6px; flex-shrink:0`（`styles.css:428`）；`button()` helper 生成普通 `<button type="button">`（`ObsidianT3CodeView.ts:1397-1405`），与现有 banner「重试」按钮完全同款，新按钮可直接继承外观与布局，**可零 CSS 变更**（`styles.css` 维持 54,298 B）；若额外加专属样式约 +30–80 B，但不影响 `main.js` 门禁 [源码确认 + 推测；视觉/主题效果未实测]。
- **余量影响**（以基线 282,801 B 计）：+372 B → 283,173 B（余量 11,739 B / 3.98%）；+500 B → 283,301 B（11,611 B / 3.94%）；+1,000 B → 283,801 B（11,111 B / 3.77%）；均远低于 294,912 B 门禁，**无需修改 ADR-0009 或门禁** [推测]。
- **建议**：保持最小实现——`StatusBanner` 只加单个布尔动作位（如 `showSettings?: boolean`），仅对确属配置错误的分支置 true；视图复用 `openPluginSettings()` 与 `this.button()`；分类逻辑放在 `sidebar-model.ts` 纯函数中（便于单测、minify 更省）；不引入新依赖、图标库或新样式块。Round 8 完成后须重跑 `npm run build` + `verify-bundle` 实测字节，不得沿用本估算 [推测]。
- **风险提示**：余量仅 12,111 B（4.11%），约 1–2 个 UI 迭代即可能触顶（06 报告已指出；ADR-0009 记录 0.3.0 曾仅余 2,446 B）。已有 BL-013（包体积预警与 metafile 报告，Priority 11.40），建议适时排期，避免再次被动提额 [文档描述 + 推测]。

## 6. 关键要点

- 第 8 轮起点与 Round 7 记录完全一致：typecheck/lint 0、lint:obsidian 0 errors·1 既有 warning、40 文件/481 用例全过、覆盖率 87.39/80.48/90.07/87.39、`main.js` 282,801 B、运行时依赖 0；HEAD `6212f80`，已跟踪文件无改动（未跟踪项仅并行子 Agent 报告及本报告）[亲自验证]。
- 门禁口径：`main.js < 294,912 B`（ADR-0009 288 KiB；`bundlePolicy.mjs:18` 用 `>=` 硬失败），当前余量 12,111 B（4.11%），最大可通过体积 294,911 B（实际可增 12,110 B），无软告警 [亲自验证 + 源码确认]。
- BL-004 预计仅增约 0.4–1 KB JS 且可 0 CSS（复用 `openPluginSettings()`、`this.button()`、`.t3c-banner-actions`），实施后余量约 11.1–11.7 KB（3.77–3.98%），无需 ADR 提额 [推测]。
- `styles.css` 当前 54,298 B、1,893 行，LF，git 对象与工作副本同为 54,298 B；`EVALUATION.md:16`/06 报告的 54,199 B 为旧提交值 [亲自验证]。
- 构建确定性已验证：build 前后 `main.js` SHA-256 相同；仅重生成 gitignored 的 `main.js`/`coverage/`，不污染工作树（`sync-skills` 0 diff）[亲自验证]。

## 7. 候选 Backlog 项（7 项评分；`U×I×E×F/(D+M+R)`）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004 | 配置类错误横幅提供「打开设置」（复用 `openPluginSettings()` + 回归测试） | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 基线实测通过且余量充足；约 0.4–1 KB JS、0 CSS 的最小改动即可解除首次配置卡点，建议作为第 8 轮首选 [亲自验证基线 + 推测增量]。 |
| BL-013 | 包体积预警与 esbuild metafile 报告（软告警 90%/95%，不改硬门禁） | 3 | 4 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 余量已从 06 报告的 21,892 B 缩至 12,111 B（4.11%），预警可在不改门禁语义下防止再次被动提额，与 BL-004 不冲突。 |

（评分沿用 `BACKLOG.md:26,51`；本报告不新增重复条目。）

## 8. 待验证问题

1. BL-004 实现后的真实 `main.js` 增量是否 ≤1 KB？实施后须重跑 `npm run build` + `node scripts/verify-bundle.mjs`，记录实测字节、余量与 SHA-256 [推测]。
2. 新增横幅「打开设置」按钮在窄栏/长文案下是否与「重试」/外链按钮自然换行、不溢出？本轮未做桌面/隔离 Vault 视觉验证，零 CSS 仅为源码推断 [推测]。
3. `resolveStatusBanner` 中哪些分支应显示「打开设置」（如 `!ready` 连接错误、`blocksVaultSend`、`fallback-cli` 等）需与 05 报告 F2/B1 对齐并确认，避免非配置类错误被误判为可设置修复 [推测]。
4. 新增按钮在默认与第三方 Obsidian 主题下的外观（`button()` 不附带自定义 class，依赖宿主按钮样式）是否可接受，还是需要最小 CSS；需视觉验证 [推测]。
5. 既有文档（`EVALUATION.md:16`、06 报告）仍写 `styles.css` 54,199 B，是否在下一轮快照中同步为 54,298 B [推测]。

## 9. 基线汇总表（供 EVALUATION / journal 对比）

| 指标 | Round 8 起点实测（2026-12-20，HEAD `6212f80`） | Round 7 记录（EVALUATION） | 证据 |
| --- | --- | --- | --- |
| 分支 / 工作区 | `feat/autonomous-dev` @ `6212f80`，与 `origin/feat/autonomous-dev` 同步；已跟踪文件干净（仅并行子 Agent 未跟踪报告及本报告） | 同分支 | [亲自验证] |
| typecheck / lint | exit 0 / exit 0（0 错误 0 警告） | 0 / 0 | [亲自验证] |
| lint:obsidian | exit 0；0 errors / 1 warning（`src/settings-tab.ts:6:14` 既有） | 0 errors / 1 warning | [亲自验证] |
| 测试文件 / 用例 | **40 / 481** 全过（Vitest Duration 19.20s；PowerShell wall 约 21.2–21.7 s） | 40 / 481 | [亲自验证] |
| 覆盖率 Stmts / Branch / Funcs / Lines | **87.39 / 80.48 / 90.07 / 87.39** | 同左 | [亲自验证] |
| `main.js` 字节 / 门禁 / 余量 | **282,801 B** / 294,912 B（288 KiB）/ 12,111 B（4.11%）；SHA-256 `cde358c7…` | 282,801 / 12,111 B（4.11%） | [亲自验证] |
| `obsidian` external / 版本 | 通过 / 0.3.2（manifest=package=0.3.2，minAppVersion 1.7.2） | 通过 / 0.3.2 | [亲自验证] |
| 运行时依赖 | 0（无 dependencies/peer/optional；33 个 bundle 输入全为 `src/`，0 node_modules） | 0 | [亲自验证] |
| `styles.css` | **54,298 B**（1,893 行，LF；git blob `84d3c3f7…` 同 54,298 B） | 文档记 54,199 B（旧提交） | [亲自验证] |
| BL-004 预算影响估算 | 约 +0.4–1 KB JS、+0 B CSS；实施后余量约 11.1–11.7 KB（3.77–3.98%） | — | [推测] |
