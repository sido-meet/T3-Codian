# 87 — 第 10 轮 Wave A：BL-007 包体预算与构建基线审计（r10-bundle-budget）

- 角色/日期：`r10-bundle-budget`（只读构建/包体审计；仅写本报告，不改源码/测试/配置/其它文档，不提交）；2026-12-20；分支 `feat/autonomous-dev` @ `8af4150`（`docs(autonomous-dev): record round 9 usage cache ui`）[亲自验证]
- 环境：Windows 11 Pro for Workstations（10.0.26300）、PowerShell 7、Node v22.23.1、npm 10.9.8 [亲自验证]
- 任务：BL-007 / SEC-1（插入回复/历史回复写笔记前的净化边界）实施前的构建基线与包体预算；同时核查 BL-013（包体软预警 / esbuild metafile）现状 [亲自验证]
- 结论：基线 `main.js` **288,117 B**，硬门禁 294,912 B（288 KiB），余量 **6,795 B（2.30%）**，最大可再增 **6,794 B**；`styles.css` 54,329 B；版本 0.3.2；33 个打包输入全在 `src/`、0 个 `node_modules`；构建确定性已由 3 次 SHA-256 一致验证。三种候选设计均在余量内、**不会威胁 288 KiB 硬门禁**：Option A（直接复用现有净化器）约 +0.3–0.8 KB；Option B（插入专用包装/中性化）约 +0.8–2.5 KB；Option C（复用现有确认弹窗）单独约 +0.3–0.7 KB，但单独确认不满足 BL-007 的“中性化”验收，只能作为 A/B 的附加 UX。**BL-013 尚未实现**（无 metafile、无软预警阈值）。建议 Wave B 采用紧凑的 Option B（复用 `sanitizeUntrustedMarkdown`，不复制规则、不新建 modal、0 新 CSS），总增量目标 ≤2 KB、硬上限 ≤3 KB，并在实现后重新实测字节与 SHA-256。

## 1. 结论摘要

1. **基线稳定且可复现**：`npm run build` 连续两次输出 `[verify-bundle] OK: main.js 288117 bytes (< 294912), obsidian external, version 0.3.2.`；构建前既有 `main.js` 与两次新构建的 SHA-256 均为 `3a8500229f2430e8f5da9af5279e1d871bcc5f3c6ab1193c1b46f6ead3bad9a8`（3 次一致）[亲自验证]。与 Round 9 记录（`EVALUATION.md:257`、`STATE.md:65`、`docs/STATUS.md:572`）完全一致 [亲自验证 + 文档描述]。
2. **余量口径**：门禁 294,912 B（`scripts/bundlePolicy.mjs:6`），判定为 `sizeBytes >= MAX_BUNDLE_BYTES` 即失败（`:18`），故最大可通过 294,911 B，实际可再增 **6,794 B**；名义余量 6,795 B（2.30%），已用 97.70%，折算 281.36 KiB / 288 KiB（余 6.64 KiB）[亲自验证 + 源码确认]。
3. **候选方案增量（内存 esbuild 探针，write:false，不改仓库文件）** [亲自验证方法 + 推测设计]：
   - **Option A**（视图直接复用 `sanitizeUntrustedMarkdown` + 最小 Notice）：探针 **+344 B** → 288,461 B，余量 6,451 B（2.19%）；`markdown.ts` 0 B、`ObsidianT3CodeView.ts` +344 B。源码行数约 10–30 行视图代码、0 新 markdown 逻辑。
   - **Option B**（`markdown.ts` 增加插入专用包装/中性化 + 视图改动）：紧凑包装（约 40 行）探针 **+810 B**（`markdown.ts` +502 B、视图 +308 B）；约 90 行包装 + 辅助函数探针 **+1,396 B**（`markdown.ts` +1,088 B、视图 +308 B）；按 60–140 行外推约 **+1.1–2.5 KB**（140 行约 +2.0–2.5 KB）。即使按上限 2.5 KB 计，仍余约 4.3 KB（1.46%），不会触门禁。
   - **Option C**（复用现有 `confirm-modal.ts` / `requestConfirmation` 加确认）：仅确认路径探针 **+373 B** → 288,490 B，余量 6,422 B（2.18%）；`confirm-modal.ts` 已打包（794 B bytesInOutput），增量 0，且 `.t3c-confirm-text` 已有样式（`styles.css:1893`），0 新 CSS。与 A/B 叠加时约再加 +0.3–0.5 KB。**注意：单独确认仍会原样写入危险 Markdown，不满足 BL-007 的中性化验收，只能作为 UX 补充** [源码确认 + 推测]。
4. **BL-013 状态：未实现**。`esbuild.config.mjs` 无 `metafile`、无 `--metafile`、无告警阈值；`scripts/bundlePolicy.mjs` 与 `scripts/verify-bundle.mjs` 只有硬失败逻辑，无软预警；仓库根目录无任何 metafile 产物；`.gitignore` 也未忽略 `meta.json`/`*.meta.json`（仅忽略 `main.js`、`*.map`、`dist/`、`build/`、`.autonomous-dev/`）[亲自验证 + 源码确认]。当前已用 97.70%，若按旧 90%/95% 阈值会立即告警；BL-013 应把软预警放在 `bundlePolicy.mjs`/`verify-bundle.mjs`，metafile 报告写到已忽略路径（如 `dist/` 或 `.autonomous-dev/`）或补充 `.gitignore` [推测]。
5. **体积敏感点**：`esbuild.config.mjs:16` 设 `charset: 'utf8'`，中文文案以原始 UTF-8 写入 `main.js`，每个 CJK 字符 3 B；实测 43 字中文 Notice 为 95 B [亲自验证]。因此新增 Notice/确认文案应短、复用既有成功提示；不要新建 modal 文件或新 CSS；不要把 `markdown.ts` 的规则复制一份（复制净化逻辑预计多花约 2.5–3.5 KB）[推测]。

## 2. 基线实测表

实测时间 2026-12-20；命令均在仓库根目录 PowerShell 执行；除 gitignored `main.js` 外未写任何文件，构建后 `git status --short` 仅显示未跟踪文档（计划与并行 Wave A 报告），已跟踪文件无改动 [亲自验证]。

| 指标 | 实测值 | 证据 / 说明 |
| --- | --- | --- |
| 分支 / 提交 | `feat/autonomous-dev` @ `8af4150b3a98bcc10883d88134c36901e89d56c2` | `git rev-parse HEAD`；工作区已跟踪文件干净 [亲自验证] |
| `main.js` 字节 | **288,117 B**（281.36 KiB） | `stat`；`npm run build` 输出；metafile `outputBytes` [亲自验证] |
| 硬门禁 `MAX_BUNDLE_BYTES` | **294,912 B**（288 KiB） | `scripts/bundlePolicy.mjs:6`；`sizeBytes >= MAX_BUNDLE_BYTES` 即失败（`:18`）[源码确认] |
| 余量（名义） | **6,795 B（2.30%）** | 294,912 − 288,117；6795/294912 = 2.304% [亲自验证] |
| 最大可通过 / 最大可再增 | 294,911 B / **6,794 B** | `>=` 失败；294,911 − 288,117 [源码确认 + 亲自验证] |
| 已用门禁 | **97.70%** | 288,117 / 294,912 = 97.696% [亲自验证] |
| `main.js` SHA-256 | `3a8500229f2430e8f5da9af5279e1d871bcc5f3c6ab1193c1b46f6ead3bad9a8` | 既有产物、build 1、build 2 三次一致 [亲自验证] |
| 构建确定性 | 是（3 次 SHA 相同） | 两次 `npm run build` 均 exit 0；输出一致 [亲自验证] |
| `styles.css` | **54,329 B**；1,893 行（`wc -l`），LF、无 CRLF；SHA-256 `2c75e6829f7af017140365a03988d446c0d9a4f5b5d8fa511da2386bdcc2ba39` | `stat`/`wc`/node；与 Round 9 记录一致（未变）[亲自验证 + 文档描述] |
| `main.js.map` | 不存在 | 生产模式 `sourcemap: false`（`esbuild.config.mjs:19`）；`.gitignore:11` 忽略 `*.map` [亲自验证 + 源码确认] |
| 版本 | `0.3.2`（`manifest.json` = `package.json`）；`minAppVersion` 1.7.2 | `verify-bundle` 输出；`manifest.json:4`、`package.json:3` [亲自验证] |
| 打包输入数 | **33**，全部在 `src/`，**0 个 `node_modules`** | 只读 esbuild metafile（`write:false`）[亲自验证] |
| 运行时依赖 | 0（无 `dependencies`/`peerDependencies`/`optionalDependencies`） | `package.json:1-30` [亲自验证 + 源码确认] |
| esbuild metafile | **未配置、无产物** | `esbuild.config.mjs:8-22` 无 `metafile`；根目录 `*meta*` 无匹配 [亲自验证 + 源码确认] |
| BL-013 软预警 | **未实现** | `scripts/`、`.github/`、`esbuild.config.mjs` 无软阈值/metafile 逻辑 [亲自验证] |
| 构建后工作区 | 已跟踪文件 0 改动；仅未跟踪文档 | `git status --short` / `git diff --stat` [亲自验证] |

关键模块 `bytesInOutput`（当前基线，只读 metafile）[亲自验证]：

| 模块 | bytesInOutput | 占比（约） | 备注 |
| --- | ---: | ---: | --- |
| `src/ui/ObsidianT3CodeView.ts` | 132,027 B | 45.8% | 两条插入路径所在模块 |
| `src/t3/rpc-backend.ts` | 23,719 B | 8.2% | — |
| `src/t3/protocol-v2.ts` | 19,682 B | 6.8% | Round 9 增长项之一 |
| `src/t3/backend-manager.ts` | 11,444 B | 4.0% | — |
| `src/ui/sidebar-model.ts` | 10,947 B | 3.8% | Round 9 增长项之一 |
| `src/ui/markdown.ts` | **4,216 B** | 1.5% | 现有净化器/渲染器；Option B 将在此增量 |
| `src/ui/confirm-modal.ts` | **794 B** | 0.3% | 已打包，可复用；Option C 增量 0 模块字节 |
| 其余 26 个输入 | — | — | 合计 84,848 B（含 `skill-content.generated.ts` 4,961 B）；另有 440 B 运行时包装（输出 288,117 − 输入合计 287,677） |

- 输出文件与输入合计：metafile 的 `outputs['main.js'].bytes` = 288,117 B，与 `stat` 一致；输入全部为 `src/` 下 33 个 `.ts` 文件 [亲自验证]。
- 与 Round 9 审计报告 76 的差异说明：报告 76（`76-r9-bundle-audit.md:5,28`）记录的是 BL-066 落地过程中的中间工作区 **287,396 B**（较 284,743 B +2,653 B）；最终提交后的 Round 9 快照为 **288,117 B**（+3,374 B，`EVALUATION.md:257`、`STATE.md:65`），后续评审修复又增加了约 721 B。本报告以当前 HEAD 实测 288,117 B 为准 [亲自验证 + 文档描述]。

## 3. 构建/门禁机制说明

1. **esbuild 配置**（`esbuild.config.mjs:8-22`）[源码确认]：
   - 入口 `entryPoints: ['src/main.ts']`（`:10`），`bundle: true`（`:11`），`format: 'cjs'`（`:12`），`platform: 'browser'`（`:13`），`target: 'es2022'`（`:14`），输出 `outfile: 'main.js'`（`:15`），`charset: 'utf8'`（`:16`）。
   - `external: ['obsidian', 'electron', 'node:*', ...builtinModules]`（`:17`）；`minify: production`（`:18`）；生产模式 `sourcemap: false`（`:19`）；`treeShaking: true`（`:20`）。
   - **无 `metafile` 选项、无 `--metafile` 参数、无告警阈值**；`logLevel: 'info'`（`:21`）[源码确认]。
2. **构建链**（`package.json:8`）[源码确认]：`npm run build` = `node scripts/sync-skills.mjs` → `node esbuild.config.mjs --production` → `node scripts/verify-bundle.mjs`。`sync-skills` 会重写 `src/skills/skill-content.generated.ts`，但本次构建后 `git diff` 为空（输出一致）[亲自验证]。测试/文档不进入 `main.js`（Vitest 仅开发期）[源码确认]。
3. **硬门禁策略**（`scripts/bundlePolicy.mjs:1-41`）[源码确认]：
   - `MAX_BUNDLE_BYTES = 288 * 1024`（`:6`，注释说明 ADR-0007/0009 演进）。
   - `collectBundleViolations`（`:15-40`）检查：① `sizeBytes >= MAX_BUNDLE_BYTES` 失败（`:18-22`）；② `main.js` 必须匹配 `/require\(\s*["']obsidian["']\s*\)/`，不得内联 obsidian（`:24-28`）；③ `manifest.version === package.version`（`:30-34`）；④ 可选 `releaseTag` 必须等于 manifest 版本且为 `x.y.z`（`:36-38`）。
   - **不检查** `styles.css`、`versions.json`、依赖数量；**无软预警阈值/无 metafile 报告** [源码确认]。
4. **校验脚本**（`scripts/verify-bundle.mjs:1-38`）[源码确认]：缺 `main.js` 即失败（`:13-15`）；任一违规打印 `[verify-bundle] FAIL: ...` 并 exit 1（`:8-11,31-35`）；成功打印 `[verify-bundle] OK: main.js <bytes> bytes (< 294912), obsidian external, version 0.3.2.`（`:37`）。字节数来自 `statSync(bundlePath).size`（`:18`），与 `bundlePolicy` 的 `sizeBytes` 同一口径 [源码确认 + 亲自验证]。
5. **CI / 发布调用点**：`.github/workflows/ci.yml:48` 运行 `npm run build`，`:52-54` 检查 `main.js`/`manifest.json`/`styles.css` 存在；`.github/workflows/release.yml:25` 构建、`:27` 带 tag 调用 `node scripts/verify-bundle.mjs "$GITHUB_REF_NAME"`、`:37-40` 发布 `main.js`/`manifest.json`/`styles.css` [源码确认]。
6. **ADR-0009**（`docs/adr/0009-bundle-budget-288kib.md`）：硬门禁 288 KiB（`:12`），保持零新增运行时依赖与 `obsidian` external（`:13`）；若接近新门槛，应先做体积剖析并再次通过 ADR 记录调整（`:19`）。当前 97.70% 已进入“接近门槛”区间 [文档描述 + 亲自验证]。
7. **构建产物与 `.gitignore`**：`main.js`（`.gitignore:10`）、`*.map`（`:11`）、`dist/`（`:13`）、`build/`（`:14`）、`coverage/`（`:65`）、`.autonomous-dev/`（`:73`）均被忽略；**没有** `meta.json` / `*.meta.json` / `metafile.json` 规则 [亲自验证 + 源码确认]。
8. **BL-013 现状与建议**：`BACKLOG.md:52` 记为 Active（Priority 15.20，备注“迭代 9 后 `main.js` 288,117 B、余量仅 6,795 B（2.30%）”），`STATE.md:71` 列为下一轮首选之一；但 `scripts/`、`.github/`、`esbuild.config.mjs` 中未发现任何软阈值或 metafile 实现（`grep -i metafile|warning|threshold` 仅命中 `bundle: true`）[亲自验证 + 文档描述]。建议（供 BL-013 排期参考，非本报告改动）：软预警放在 `bundlePolicy.mjs`/`verify-bundle.mjs`（`npm run build` 链已调用），阈值按现状校准（例如已用 ≥95% 或 ≥97%、余量 <3% 告警），metafile 输出到 `dist/` 或 `.autonomous-dev/`（已忽略）或补 `.gitignore`，且不改变硬门禁语义；当前 97.70% 会立即触发告警，属预期信号 [推测]。

## 4. 方案增量估算

### 4.1 估算方法

- 使用只读 esbuild JS API，在内存中以与 `esbuild.config.mjs:8-21` 相同的配置重建（`write: false`、`metafile: true`），通过 `onLoad` 插件对目标文件做内存字符串替换，**不落盘、不修改任何已跟踪文件**；未打补丁时重建输出恰为 **288,117 B**，与 `stat main.js` 一致 [亲自验证]。
- 字节口径：esbuild `outputFiles[0].contents` 为 `Uint8Array`，其 `.length` 即 UTF-8 字节数；已用 `Buffer.byteLength(Buffer.from(contents))` 与 `stat` 双重核对（三者均 288,117）[亲自验证]。因此中文文案按实际 UTF-8 字节计入，不存在 UTF-16 字符数低估。
- 探针代码是**代表性实现**（按计划描述的规模与规则编写），不是最终实现；实际字节会因代码密度、标识符长度、正则/字符串长度、评审修复而变化。必须按约定在 Wave B 后重新实测 [推测]。

校准参考 [亲自验证 + 源码确认]：

| 源文件 | 源字节 / 行数（`wc -l`） | 压缩后 bytesInOutput | 压缩率 / 每行 |
| --- | ---: | ---: | ---: |
| `src/ui/markdown.ts` | 10,662 B / 296 行 | 4,216 B | 39.5% / 约 14.2 B/行 |
| `src/ui/confirm-modal.ts` | 1,518 B / 61 行 | 794 B | 52.3% / 约 13.0 B/行 |
| `src/ui/ObsidianT3CodeView.ts` | 220,368 B / 5,103 行 | 132,027 B | 59.9% / 约 25.9 B/行 |

历史单轮增量参考：Round 8 +1,942 B（`EVALUATION.md:240`）；Round 9 +3,374 B（`EVALUATION.md:257`）；Round 9 中间审计 +2,653 B（`76-r9-bundle-audit.md:28`）。中文文案实测：43 字 Notice 字符串 = 95 B（3 B/字，`charset: 'utf8'`）[亲自验证]。

### 4.2 探针结果（当前基线 288,117 B）[亲自验证方法 + 推测设计]

| 方案 | 探针内容 | 总增量 | `markdown.ts` | `ObsidianT3CodeView.ts` | 落地后 `main.js` | 余量 B / % |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 基线 | 无改动 | 0 | 0 | 0 | 288,117 B | 6,795 B / 2.30% |
| **A** | 视图直接调用 `sanitizeUntrustedMarkdown`；约 13 行辅助方法 + 两条调用点 + Notice；`inertFallback` 时拒绝插入 | **+344 B** | 0 | +344 B | 288,461 B | 6,451 B / 2.19% |
| **B1** | `markdown.ts` 约 40 行插入包装（复用 `sanitizeUntrustedMarkdown`，追加 `$=`/HTML 注释/Obsidian 注释/frontmatter 规则与计数）+ 视图 helper（+308 B） | **+810 B** | +502 B | +308 B | 288,927 B | 5,985 B / 2.03% |
| **B2** | `markdown.ts` 约 90 行（3 个辅助函数 + 计数 + 包装）+ 同一视图 helper | **+1,396 B** | +1,088 B | +308 B | 289,513 B | 5,399 B / 1.83% |
| **B 外推（140 行）** | 按 B2 每行约 11.6 B 线性外推，并留密度余量 | **约 +2.0–2.5 KB** | 约 +1.7–2.2 KB | +308 B | 约 290.1–290.6 KB | 约 4.3–4.8 KB / 1.46–1.63% |
| **C** | 仅用现有 `requestConfirmation`/`confirmWithModal` 对两条插入加确认；消息为中文；无新 modal 文件、无新 CSS | **+373 B** | 0 | +373 B | 288,490 B | 6,422 B / 2.18% |
| **A + C** | 净化 + 确认叠加（两探针改同一调用点，实际叠加略低于相加） | 约 **+0.6–0.9 KB** | 0 | 约 +0.6–0.9 KB | 约 288.7–289.0 KB | 约 5.9–6.2 KB / 2.0–2.1% |
| **B + C** | 插入中性化 + 确认叠加（按 B1/B2 区间） | 约 **+1.6–2.3 KB** | 约 +0.5–1.1 KB | 约 +0.6–0.8 KB | 约 289.7–290.4 KB | 约 4.5–5.2 KB / 1.5–1.8% |

说明：
- Option A 的 `markdown.ts` 增量为 0，是因为 `sanitizeUntrustedMarkdown` 已被 `renderSafeMarkdown` 使用并打包；视图侧只需在既有 `import { renderSafeMarkdown } from './markdown';`（`ObsidianT3CodeView.ts:58`）追加命名导入，esbuild 不新增模块字节 [亲自验证 + 源码确认]。
- Option B 的 `markdown.ts` 增量按探针实测：B1（约 40 行）+502 B、B2（约 90 行）+1,088 B，约 11.6–12.6 B/行；视图 helper 与两条调用点约 +308 B（若文案更短或复用既有成功提示，可再省约 50–150 B）[亲自验证 + 推测]。
- Option C 的 `confirm-modal.ts` 保持 794 B 不变；`requestConfirmation` 已存在（`ObsidianT3CodeView.ts:4307-4314`），`iconButton`/`button` 已支持 `() => void | Promise<void>`（`:1404,1414`），异步确认无需新增包装器；`.t3c-confirm-text` 样式已存在（`styles.css:1893`），0 新 CSS [亲自验证 + 源码确认]。
- 若 Option C 改为**新建**一个 modal 文件（而非复用 `confirm-modal.ts`），预计额外增加约 +0.6–0.9 KB JS（参考 `confirm-modal.ts` 794 B 的体量）+ 新 CSS（`styles.css` 不受硬门禁检查，但会增加发布包体积）[推测]。

### 4.3 方案语义与体积要点

- **Option A（最小改动）**：直接复用 `sanitizeUntrustedMarkdown`（`markdown.ts:168-220`）可覆盖现有渲染净化的全部规则（`![[...]]`、图片、非被动围栏、原始 HTML、危险协议/引用链接；`markdown.ts:41-116,162-220`），且历史回复预览（`renderReplyPreview`，`ObsidianT3CodeView.ts:1155-1179`）本就经 `renderSafeMarkdown` → `sanitizeUntrustedMarkdown`，插入与预览改写一致 [源码确认]。限制：① `>40,000` 字符返回 `inertFallback: true` 且 `markdown === raw`（`markdown.ts:4,169-171`），视图必须拒绝插入或另行处理，绝不能原样写入；② 只能判断 `markdown !== raw`，没有中性化计数；③ 不额外处理行内 `` `$= ...` ``（`sanitizeProseBlock` 保留行内代码，`markdown.ts:118-160`）、HTML 注释 `<!--`（`escapeHtmlLeading` 的正则 `:20-22` 不匹配 `<!--`）、Obsidian 注释 `%%`、开头 frontmatter `---`；若 Wave A 威胁模型/净化目录要求这些规则，需升级到 Option B [源码确认 + 推测]。
- **Option B（推荐方向）**：在 `markdown.ts` 增加一个插入专用包装，内部调用现有 `sanitizeUntrustedMarkdown` 后再做少量插入专属规则与计数，避免复制/重写现有净化逻辑。探针显示 60–140 行规模约 +1.1–2.5 KB，完全在余量内 [亲自验证 + 推测]。**不要**把 `rewriteImagesAndLinks`/`sanitizeProseBlock`/围栏逻辑复制一份：现有 `markdown.ts` 压缩后 4,216 B 中大部分是这些规则，复制预计额外 +2.5–3.5 KB，会显著吞噬余量 [推测]。也**不要**为计数重构 `sanitizeUntrustedMarkdown` 的返回结构（需改渲染路径且增加内部计数代码）；用包装层 + 行差异/布尔标记更省 [推测]。
- **Option C（仅确认）**：成本低（+373 B），但“用户确认后仍原样写入”不能替代中性化；若产品要求“插入前知情确认”，应在 A/B 之后叠加，并保持确认文案简短（中文 3 B/字）。另外确认弹窗会打断每次插入，需由 UX/威胁模型报告定稿是否只在检测到危险构造时弹出（条件弹出还需计数/变更检测，成本已含在 B 的计数逻辑中）[推测]。

### 4.4 余量影响汇总

| 情景 | `main.js` | 门禁余量 | 余量 % | 结论 |
| --- | ---: | ---: | ---: | --- |
| 当前基线 | 288,117 B | 6,795 B | 2.30% | 已用 97.70%，BL-013 紧迫 |
| Option A（+344 B） | 288,461 B | 6,451 B | 2.19% | 安全，余量消耗 5.1% |
| Option B 紧凑（+810 B） | 288,927 B | 5,985 B | 2.03% | 安全，余量消耗 11.9% |
| Option B 中等（+1,396 B） | 289,513 B | 5,399 B | 1.83% | 安全，余量消耗 20.5% |
| Option B 上限（+2,500 B） | 290,617 B | 4,295 B | 1.46% | 仍安全，余量消耗 36.8% |
| Option B + C（约 +1.8–2.3 KB） | 约 289,917–290,417 B | 约 4,495–4,995 B | 1.52–1.69% | 安全；需严控文案/规则 |
| 单轮增量 6,794 B | 294,911 B | 1 B | 0.0003% | 极限；6,795 B 即失败（`>=`） |

## 5. 风险与限制

1. **余量已低于 3%**：仅 6,795 B（2.30%），任何单轮 >6,794 B 的增量会直接使 `npm run build` 失败；BL-007 本身可控，但若同轮追加其它 `src/` 功能或评审修复较大，仍可能撞门禁。建议把本轮总增量控制在 ≤2–3 KB，并预留 ≥1 KB 评审修复余量 [亲自验证 + 推测]。
2. **探针非最终实现**：+344 / +810 / +1,396 B 是基于代表性代码的内存探针；实际增量取决于最终规则数量、正则/字符串长度、标识符与压缩分配次生效应（Round 9 观察到未改动的 `knowledge-sessions.ts` +8 B，`76-r9-bundle-audit.md:47`）。实现后必须重跑 `npm run build` + `verify-bundle` 实测，误差预期 ±50–150 B [亲自验证 + 推测]。
3. **中文文案成本**：`charset: 'utf8'` 下中文按 3 B/字写入；两条长 Notice 或长确认说明可能占 100–300 B。建议无中性化时复用既有成功提示（`已插入当前光标处（Ctrl+Z 可撤销）。` / `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`），中性化时用一条简短共享提示 [亲自验证 + 推测]。
4. **`>40,000` 字符语义**：`sanitizeUntrustedMarkdown` 的 `inertFallback` 原样返回文本（`markdown.ts:169-171`）；若插入路径忘记处理，会把超长原文直接写入笔记，既违背 BL-007 验收也绕过净化。Option A 探针按“拒绝插入 + Notice”处理；若产品要求“分段中性化后插入”，需额外代码（预计 +0.3–0.8 KB）[源码确认 + 推测]。
5. **预览与落盘一致性**：当前历史回复预览经 `renderSafeMarkdown` 净化（`ObsidianT3CodeView.ts:1166-1178`），侧栏消息渲染同理（`:5078`）。若插入使用同一 `sanitizeUntrustedMarkdown`（Option A）或包装（Option B），预览与写入文本一致；若 Option B 追加了预览未应用的规则（如 `$=`/注释/frontmatter），预览与落盘会再次不一致。可选让 `renderReplyPreview` 先走同一包装（预计 +50–150 B）[源码确认 + 推测]。
6. **未实测范围**：本次未启动 Obsidian 桌面、未触碰真实 Vault、未做隔离 Vault 视觉/行为验证；包体结论不依赖桌面验证 [亲自验证]。
7. **BL-013 缺失的运营风险**：无软预警时，下一次超限只能硬失败；`.gitignore` 未覆盖 metafile 文件，若 BL-013 直接把 `meta.json` 写到仓库根会污染工作区。当前已用 97.70%，建议紧随本轮或并行落地 BL-013（不改硬门禁）[源码确认 + 推测]。
8. **版本/发布联动**：`verify-bundle.mjs` 还校验 `manifest.version === package.version` 与可选 release tag；BL-007 不应改版本号（当前 0.3.2），也不应新增运行时依赖或把 `obsidian` 内联 [源码确认]。

## 6. 对 Wave B 的体积约束

建议把以下约束写入最终实现契约 / 交给 `r10-impl-core`、`r10-impl-view` 与 Reviewer/QA：

1. **单一共享实现**：两条插入路径（`ObsidianT3CodeView.ts:1207` 与 `:4884`）调用同一个插入中性化函数；函数放在 `src/ui/markdown.ts`，内部复用 `sanitizeUntrustedMarkdown`、`PASSIVE_CODE_LANGUAGES`、`rewriteImagesAndLinks` 等既有能力；**不要**复制/分叉净化规则，**不要**新增独立模块文件（新文件虽开销不大，但无必要）[源码确认 + 推测]。
2. **硬性预算**：`main.js` 总增量目标 **≤2 KB**（理想 1–1.5 KB），硬上限 **≤3 KB**；若实现后增量 >3 KB 或余量 <3.5 KB（约 10,300 B 以下），先停下做体积裁剪或按 ADR-0009 记录评估，不得静默修改门禁 [推测]。
3. **视图侧最小化**：复用 `ObsidianT3CodeView.ts:58` 既有 `./markdown` import；仅改两条调用点 + 一个小 helper；需要确认时复用 `this.requestConfirmation`（`:4307-4314`）或 `confirmWithModal`（`:29`），**不新建 modal 文件**；利用 `iconButton`/`button` 已支持 async 回调（`:1404,1414`），无需额外包装 [源码确认]。
4. **零新 CSS**：确认弹窗使用既有 `.t3c-confirm-text`（`styles.css:1893`），插入按钮使用既有 `.t3c-msg-actions`（`:142-152`）；`styles.css` 保持 54,329 B 不变（虽无门禁，但发布包含它，且避免无谓增长）[源码确认 + 推测]。
5. **文案控制**：每条新增 Notice/确认文案尽量 ≤20–25 个中文字符（约 60–75 B）；无中性化时复用既有成功提示；中性化提示可在两条路径共享同一句；不要新增英文/中文双语长文案（文档不进 `main.js`）[亲自验证 + 推测]。
6. **类型与常量**：TS 接口/类型编译后擦除，不占体积；但避免新增会保留到运行时的导出常量表/大数组（被动语言集合已存在，直接复用）；正则字面量尽量短且复用；避免新增 `new RegExp` 动态构造带来的字符串与逻辑成本 [源码确认 + 推测]。
7. **超长处理**：优先“拒绝插入 + 简短 Notice”（最省字节、最安全）；若 Wave A 要求分段/逐段中性化，需单独预算 +0.3–0.8 KB 并说明 [推测]。
8. **计数/变更检测**：若需要 `neutralizedCount`，在包装层实现（如行差异或重写回调计数），不要重构 `sanitizeUntrustedMarkdown` 返回契约；若只显示“已中性化”则用布尔判断最省 [推测]。
9. **预览一致性（可选）**：若契约要求预览展示“将写入的文本”，在 `renderReplyPreview`（`:1166`）复用同一中性化函数；预计 +50–150 B，须计入总预算 [推测]。
10. **实现后必须实测并记录**（写入 EVALUATION / journal / STATE / 本轮快照）：`npm run build` 与 `node scripts/verify-bundle.mjs` 输出；`main.js` 前后字节与增量、余量 B/%、SHA-256；`styles.css` 字节（应为 54,329 B）；按模块的 metafile 归因（`markdown.ts` vs `ObsidianT3CodeView.ts`，可用只读 `write:false` 探针或 BL-013 报告）；确认 `git status` 无未忽略的构建产物/元数据；若增量超预算或触发门禁风险，先裁剪再提交 [亲自验证 + 推测]。

## 7. 来源

- 亲自执行命令与输出 [亲自验证]：
  - `npm run build` ×2（PowerShell）：均输出 `[verify-bundle] OK: main.js 288117 bytes (< 294912), obsidian external, version 0.3.2.`；`BUILD1/BUILD2` 均 288,117 B，SHA-256 `3a8500229f2430e8f5da9af5279e1d871bcc5f3c6ab1193c1b46f6ead3bad9a8`，`DETERMINISTIC: True`；构建前既有 `main.js` 同大小同 SHA。
  - `node scripts/verify-bundle.mjs` 经 `npm run build` 调用并通过；`git status --short` 仅未跟踪计划/并行报告；`git diff --stat` 为空。
  - `Get-Item`/`node` 统计：`styles.css` 54,329 B、1,893 行（`wc -l`）、LF；`manifest.json` 0.3.2 / `package.json` 0.3.2；`main.js.map` 不存在。
  - 只读 esbuild JS API（`write:false, metafile:true`）：基线 288,117 B、33 个输入、0 `node_modules`；模块 `bytesInOutput` 表；Option A/B1/B2/C 内存探针增量与分模块归因；`outputFiles[0].contents` 为 `Uint8Array`，`.length` = 字节数，与 `Buffer.byteLength` 和 `stat` 一致。
- 源码 [源码确认]：
  - `esbuild.config.mjs:5-22`（入口/输出/external/minify/sourcemap/treeShaking，无 metafile）。
  - `package.json:3,8,17-29`（版本、build 链、0 运行时依赖）。
  - `scripts/bundlePolicy.mjs:6,15-40`（288 KiB 硬门禁、`>=`、obsidian external、版本、releaseTag）。
  - `scripts/verify-bundle.mjs:7-37`（缺失失败、FAIL/OK 输出、stat 字节）。
  - `.github/workflows/ci.yml:48,52-54`；`.github/workflows/release.yml:25,27,37-40`。
  - `.gitignore:10-14,65,73`（`main.js`/`*.map`/`dist/`/`build/`/`coverage/`/`.autonomous-dev/`；无 metafile 规则）。
  - `src/ui/markdown.ts:4,6-14,16-39,41-116,118-160,162-220,222-253,259-296`（现有净化/渲染能力与 `MAX_RICH_MARKDOWN_CHARS`/`inertFallback`）。
  - `src/ui/ObsidianT3CodeView.ts:29,58,1155-1179,1197-1211,1404-1422,4307-4314,4858-4888,5078`（导入、两条插入路径、预览、确认 helper、async 回调支持）。
  - `src/ui/confirm-modal.ts:1-61`（现有确认弹窗；bytesInOutput 794 B）。
  - `styles.css:142-152,428,1893`（`.t3c-msg-actions`、`.t3c-banner-actions`、`.t3c-confirm-text`）。
- 文档/历史记录 [文档描述]：
  - `docs/adr/0009-bundle-budget-288kib.md:10-20`。
  - `docs/autonomous-dev/EVALUATION.md:240,257,262`（Round 8 +1,942 B；Round 9 +3,374 B、余量 6,795 B/2.30%、BL-013 未实现）。
  - `docs/autonomous-dev/STATE.md:65,71,113`；`docs/STATUS.md:572-573`；`docs/autonomous-dev/BACKLOG.md:35,52`。
  - `docs/autonomous-dev/research/2026-12-20/76-r9-bundle-audit.md:5,28,47,76-78`（Round 9 中间审计 287,396 B、模块归因、BL-013 缺失、后续约束）。
  - `docs/autonomous-dev/research/2026-12-20/58-r8-bundle-budget.md:26-57`（Round 8 基线 282,801 B、门禁机制、估算方法）。
  - `docs/autonomous-dev/research/2026-12-20/81-r10-insertion-paths.md:9-15,53-58,76-93`（两条绕过路径、预览/落盘错位、函数契约建议、>40k 与 `$=` 开放问题）。
  - `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:1-36`（本轮目标、验收、文件所有权与预算提示）。
