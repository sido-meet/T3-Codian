# 93 — 第 10 轮 BL-007 / SEC-1 包体与构建审计（r10-bundle）

- 角色/日期：`r10-bundle`（只读构建/包体审计；仅写本报告，不改源码/测试/配置/文档，不提交，不写 `main.js`）；审计执行于本地 2026-12-21 00:10–00:16 TST，归档于 `2026-12-20` 目录；分支 `feat/autonomous-dev` @ `8af4150b3a98bcc10883d88134c36901e89d56c2`（`docs(autonomous-dev): record round 9 usage cache ui`）[亲自验证]
- 环境：Windows 11 Pro for Workstations（10.0.26300）、Git Bash / PowerShell 7、Node v22.23.1；未运行 `npm run build` 与 `npm run test:coverage`（QA 负责，避免并发写 `main.js`/`coverage/`），仅读取既有 `main.js` 与 `.autonomous-dev/r10-build.log`、独立只读运行 `node scripts/verify-bundle.mjs`、用与 `esbuild.config.mjs` 相同的配置做内存 esbuild 探针（`write: false, metafile: true`）[亲自验证]
- 审计范围：未提交 diff 相对 HEAD `8af4150`；源码改动仅 `src/ui/markdown.ts`（+6,683 B / +247 行）、`src/ui/ObsidianT3CodeView.ts`（+761 B / +14 行），另有 `tests/markdown.test.ts`、`tests/sidebar-view.test.ts`、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`（不进包）[亲自验证 + 源码确认]
- 结论：**PASS（硬门禁内，超出 Wave A 自设目标）**。`main.js` **291,324 B** < 294,912 B（288 KiB），较基线 288,117 B **+3,207 B**；余量 **3,588 B（1.22%）**，最大可再增 **3,587 B**；`styles.css` 未变（54,329 B）；版本 0.3.2；构建确定（磁盘产物与两次内存构建字节/SHA-256 完全一致）；33 个输入全部在 `src/`、0 个 `node_modules`、0 运行时依赖；增量全部来自 `markdown.ts`（+2,676 B）与 `ObsidianT3CodeView.ts`（+531 B），其余 31 个模块 0 B。**风险**：增量超过报告 87 的“硬上限 ≤3 KB”约 135 B（按 3 KiB=3,072 B）且超过“目标 ≤2 KB”约 1.2 KB，余量 1.22% 已远低于报告 87 的 3.5% 触发线；**BL-013（包体软预警 + esbuild metafile）紧迫，应作为下一轮首选**。

## 1. 结论摘要

1. **门禁通过**：`main.js` **291,324 B（284.496 KiB）**，硬门禁 **294,912 B（288 KiB）**，余量 **3,588 B = 1.2166%（约 1.22%）**，已用门禁 **98.7834%（约 98.78%）**；由于判定为 `sizeBytes >= MAX_BUNDLE_BYTES` 即失败（`scripts/bundlePolicy.mjs:18`），最大可通过 294,911 B，实际最大可再增 **3,587 B**[源码确认 + 亲自验证]。
2. **基线可复现**：磁盘既有 `main.js` **291,324 B** / SHA-256 `a96e8a2e75bcd90a03b36a890681c36a43b03b679b4c23765a29cfc0f9266cca`；内存构建 1 与构建 2 均输出相同字节与 SHA-256（0 warning）；用 `git show HEAD:` 在内存替换两个改动源文件重建的基线恰为 **288,117 B** / SHA-256 `3a8500229f2430e8f5da9af5279e1d871bcc5f3c6ab1193c1b46f6ead3bad9a8`，与报告 87 基线完全一致。未写任何文件 [亲自验证]。
3. **增量归因清晰**：`main.js` 288,117 → **291,324 B（+3,207 B，+1.113%）**，消耗原余量的 47.20%（3,207 / 6,795）。`src/ui/markdown.ts` 4,216 → **6,892 B（+2,676 B，占增量 83.44%）**；`src/ui/ObsidianT3CodeView.ts` 132,027 → **132,558 B（+531 B，占增量 16.56%）**；其余 31 个输入模块增量均为 **0 B**；运行时包装固定 440 B 未变。输入合计 287,677 → 290,884 B（+3,207 B）[亲自验证]。
4. **无异常增长/泄漏**：输入 33 → 33 个且集合相同，全部在 `src/`、0 个 `node_modules`、0 个非 `src/` 输入；无新模块文件、无新导入（`markdown.ts` 仍只导入 `obsidian`；视图仅在既有 `./markdown` 导入中追加 `sanitizeMarkdownForInsertion`）；测试与文档不进入 `main.js`（`40,001` 等测试边界串不在包内）；无 `console.*`、无 `debugger`、无注释、无 sourcemap[亲自验证 + 源码确认]。
5. **预算对照**：报告 87 §6.2 建议“目标 ≤2 KB（理想 1–1.5 KB）、硬上限 ≤3 KB；若增量 >3 KB 或余量 <3.5%（约 10,300 B 以下），先停下做体积裁剪或按 ADR-0009 记录评估”。实测 +3,207 B **超出 ≤3 KB 约 135 B（按 3 KiB=3,072 B；按 3,000 B 计超 207 B）**、超出 ≤2 KB 约 1.2 KB；余量 3,588 B（1.22%）远低于 3.5%（约 10,322 B）。**硬门禁未破，但自设预算触发线已越过**，建议接受该安全增量并记录 ADR-0009 评估，同时把 BL-013 排到下一轮首位，不得静默调整门禁[文档描述 + 亲自验证]。
6. **增量偏高原因**：`markdown.ts` 源码 296 → 543 行（+247 行），实际重写了共享净化核心（括号匹配、带引号括号、引用定义/容器围栏、数学定界、计数），并非仅做薄包装；报告 87 的代表性探针按 60–140 行外推 +1.1–2.5 KB，实际 +247 行 × 约 10.8 B/行 = +2,676 B，量级一致但超出探针上限。视图 +531 B 比探针 +308 B 多 223 B，主要是两条 68 B 的“超长未插入”Notice 文案逐字重复（包内出现 2 次，esbuild 未去重，原始 136 B）与两条含计数的模板文案（原始 99 B + 84 B）[亲自验证 + 源码确认 + 推测]。
7. **BL-013 状态**：仍未实现（`esbuild.config.mjs` 无 `metafile`；`bundlePolicy.mjs`/`verify-bundle.mjs` 无软预警阈值；grep 仅命中无关注释）。当前余量 3,588 B，仅相当于最近三轮单轮增量（Round 8 +1,942 B、Round 9 +3,374 B、Round 10 +3,207 B）的一个量级：再来一个 Round 9 规模功能仅剩 214 B，两个 Round 6/8 规模功能（约 +1.9–2.0 KB/个）即撞门禁。**紧迫度：高**[亲自验证 + 文档描述 + 推测]。
8. **门禁与忽略规则未变**：`scripts/`、`.github/`、`esbuild.config.mjs`、`package.json`、`package-lock.json`、`manifest.json`、`styles.css`、`versions.json`、`.gitignore` 相对 HEAD 均 0 diff；`verify-bundle.mjs` 只读复跑通过（含 tag 0.3.2 通过、0.3.1 失败）；`main.js` 与 `*.map` 被 `.gitignore:10-11` 忽略；无新增被跟踪构建产物；未跟踪文件仅为文档（本报告写入前 10 个，写入后 11 个，均为 `docs/` 下）[亲自验证 + 源码确认]。

## 2. 基线 vs 新包体

| 指标 | 基线（HEAD `8af4150`，内存重建） | 当前工作区（BL-007/SEC-1） | 变化 | 证据 / 说明 |
| --- | ---: | ---: | ---: | --- |
| `main.js` 字节 | 288,117 B（281.364 KiB） | **291,324 B**（284.496 KiB） | **+3,207 B（+1.113%）** | `stat` + 内存 metafile `outputFiles[0].contents.length`[亲自验证] |
| 硬门禁 `MAX_BUNDLE_BYTES` | 294,912 B（288 KiB） | 294,912 B | 0 | `scripts/bundlePolicy.mjs:6`[源码确认] |
| 余量（名义） | 6,795 B（2.304%） | **3,588 B（1.217%）** | −3,207 B | 294,912 − 大小；3,588/294,912 = 1.2166%[亲自验证] |
| 余量（KiB） | 6.635 KiB | **3.504 KiB** | −3.131 KiB | 284.496 / 288 KiB[亲自验证，按字节换算] |
| 已用门禁 | 97.696% | **98.783%** | +1.087 pp | 大小 / 294,912[亲自验证] |
| 最大可通过 / 最大可再增 | 294,911 B / 6,794 B | 294,911 B / **3,587 B** | −3,207 B | `>=` 即失败（`bundlePolicy.mjs:18`）[源码确认 + 亲自验证] |
| 余量消耗 | — | **47.20%** | — | 3,207 / 6,795[亲自验证] |
| `main.js` SHA-256 | `3a8500229f2430e8f5da9af5279e1d871bcc5f3c6ab1193c1b46f6ead3bad9a8` | `a96e8a2e75bcd90a03b36a890681c36a43b03b679b4c23765a29cfc0f9266cca` | 变化 | 磁盘产物、内存构建 1、构建 2 一致；基线与报告 87 记录一致[亲自验证] |
| 构建确定性 | 是 | 是（3 次字节/SHA 一致，0 warnings） | — | 见 §3[亲自验证] |
| `styles.css` | 54,329 B；SHA-256 `2c75e6829f7af017140365a03988d446c0d9a4f5b5d8fa511da2386bdcc2ba39` | 54,329 B；同 SHA-256 | **0（未变）** | `stat`、`git diff` 无 `styles.css`[亲自验证 + 源码确认] |
| 版本 | `0.3.2`（manifest = package） | `0.3.2`（未变） | 0 | `manifest.json:4`、`package.json:3`；`r10-build.log` 输出 version 0.3.2[亲自验证 + 源码确认] |
| `versions.json` | `0.3.0/0.3.1/0.3.2 → 1.7.2` | 未变 | 0 | `git diff` 无记录[亲自验证] |
| `minAppVersion` | 1.7.2 | 1.7.2 | 0 | `manifest.json:5`[源码确认] |
| `main.js.map` | 不存在 | 不存在 | — | 生产 `sourcemap: false`（`esbuild.config.mjs:19`）；包内 `sourceMappingURL` 计数 0[亲自验证 + 源码确认] |
| 运行时依赖 | 0 | 0 | 0 | `package.json` 无 `dependencies`/`peerDependencies`/`optionalDependencies`；devDependencies 11 个未变[亲自验证 + 源码确认] |
| 打包输入 | 33 个，全在 `src/`，0 个 `node_modules` | 33 个，全在 `src/`，0 个 `node_modules` | 0 | 内存 metafile，输入集合相同[亲自验证] |
| 输出/输入差额（运行时包装） | 440 B | 440 B | 0 | 288,117 − 287,677；291,324 − 290,884[亲自验证] |

- 数据来源：只读内存 esbuild（配置与 `esbuild.config.mjs:8-22` 相同：`entryPoints: ['src/main.ts']`、`bundle: true`、`format: 'cjs'`、`platform: 'browser'`、`target: 'es2022'`、`outfile: 'main.js'`、`charset: 'utf8'`、`external: ['obsidian','electron','node:*',...builtinModules]`、`minify: true`、`sourcemap: false`、`treeShaking: true`，另加 `write: false, metafile: true`）；未落盘、未覆盖 `main.js`[亲自验证 + 源码确认]。
- 版本门禁一致：`manifest.version === package.version === 0.3.2`；`r10-build.log` 记录 `[verify-bundle] OK: main.js 291324 bytes (< 294912), obsidian external, version 0.3.2.`（2026-12-21 00:07 生成），与当前磁盘 `main.js` 的 291,324 B 一致[亲自验证 + 文档描述]。

## 3. 构建确定性与只读方法

1. **磁盘既有产物**：`main.js` 291,324 B，SHA-256 `a96e8a2e75bcd90a03b36a890681c36a43b03b679b4c23765a29cfc0f9266cca`。首次读取时 mtime 为本地 00:07；审计期间（约 00:10）mtime 变为 00:10，但字节数与 SHA-256 不变——应为并行 QA/协调者按同内容重跑 `npm run build`，未影响结论[亲自验证 + 推测]。
2. **内存构建 ×2**：均 exit 0、0 warnings，字节数 291,324、SHA-256 `a96e8a2e...`，与磁盘产物一致；`DETERMINISTIC: true`、`MATCHES_EXISTING: true`[亲自验证]。
3. **基线重建**：用 esbuild `onLoad` 插件把 `src/ui/markdown.ts` 与 `src/ui/ObsidianT3CodeView.ts` 在内存中替换为 `git show HEAD:<path>` 内容，重建输出恰为 288,117 B / SHA-256 `3a850022...`，与报告 87 基线（`87-r10-bundle-budget.md:26,31`）逐字节一致；这同时证明当前工作区在 `src/main.ts` 依赖图上除该两文件外与 HEAD 无差异（README/测试/文档不进包）[亲自验证]。
4. **为什么不用磁盘构建**：任务约束明确禁止与 QA 并发写 `main.js`/`coverage`；内存探针与真实构建在相同 esbuild 版本/配置/源码下输出相同字节与 SHA（已由磁盘既有产物核对），足以支撑归因；真实 `npm run build` + `verify-bundle` 结果由 QA 复跑确认，并已有 `.autonomous-dev/r10-build.log` 佐证[亲自验证 + 推测]。

## 4. 模块归因（只读 metafile）

| 模块 | 基线 bytesInOutput | 当前 bytesInOutput | 增量 | 占增量比 | 占输出比（当前） | 备注 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `src/ui/markdown.ts` | 4,216 B | **6,892 B** | **+2,676 B** | 83.44% | 2.37% | 共享净化核心重写 + 插入中性化 + 计数；+63.5% |
| `src/ui/ObsidianT3CodeView.ts` | 132,027 B | **132,558 B** | **+531 B** | 16.56% | 45.50% | 两条插入路径接入、超长拒绝与 Notice 文案 |
| 其余 31 个模块 | 151,434 B | 151,434 B | **0 B** | 0% | 51.98% | 全部 0 增量（含 `rpc-backend.ts` 23,719、`protocol-v2.ts` 19,682、`backend-manager.ts` 11,444、`sidebar-model.ts` 10,947 等） |
| 运行时包装（固定） | 440 B | 440 B | 0 | 0% | 0.15% | — |
| **合计（输出 `main.js`）** | **288,117 B** | **291,324 B** | **+3,207 B** | 100% | 100% | 与 `stat` 一致[亲自验证] |

- 完整输入：33 个（基线 33 个、当前 33 个，集合相同），全部为 `src/` 下 `.ts`；`node_modules` 输入 0；非 `src/` 输入 0[亲自验证]。
- 大模块（当前）：`ObsidianT3CodeView.ts` 132,558 B、`rpc-backend.ts` 23,719 B、`protocol-v2.ts` 19,682 B、`backend-manager.ts` 11,444 B、`sidebar-model.ts` 10,947 B、`markdown.ts` 6,892 B、`auth.ts` 6,314 B、`discovery.ts` 5,424 B、`main.ts` 5,079 B、`skill-content.generated.ts` 4,961 B[亲自验证]。
- 独立构建 `markdown.ts` 单模块（相同压缩选项）：HEAD 4,762 B → 当前 7,432 B（+2,670 B）；与包内 +2,676 B 相差 6 B（跨模块标识符重命名次生效应）[亲自验证]。
- 源码规模：`markdown.ts` HEAD blob 10,366 B / 296 行（LF）→ 17,049 B / 543 行（+6,683 B / +247 行）；`ObsidianT3CodeView.ts` 220,368 B / 5,103 行 → 221,129 B / 5,117 行（+761 B / +14 行）[亲自验证]。注：报告 87 记录基线 `markdown.ts` 为 10,662 B（比 `git show HEAD:` 的 10,366 B 多 296 B，疑为当时工作副本 CRLF 计数差异），但压缩后基线 4,216 B 与本审计一致，不影响结论[亲自验证 + 文档描述]。

### 4.1 预期增长 vs 异常增长

- **在预期内**：只有两个被改动的 UI 模块增长；无新模块、无新依赖、无新导入、无新 CSS、无测试/文档代码漏入；其余 31 个模块 0 B（比 Round 9 中未改动模块 +8 B 的次生漂移更干净）[亲自验证]。
- **预期之外但可解释**：
  1. `markdown.ts` +2,676 B **超过**报告 87 代表性探针的上限（B2 约 90 行 +1,088 B；140 行外推 +2.0–2.5 KB）。实际源码 +247 行（296 → 543），约 10.8 B/行，说明实现把共享净化核心整体重构（括号匹配/转义、引号感知括号、嵌套标签、引用定义、容器/任务/脚注围栏、数学定界、事件计数），而非仅在既有净化器外包一层；这部分同时服务渲染路径，属于合理的安全修复范围，但确实是**超出“插入专用包装”的共享核心改动**，Reviewer 与事实核查应知悉[亲自验证 + 源码确认 + 推测]。
  2. 视图 +531 B，比报告 87 的 B1/B2 视图探针（+308 B）多 223 B。逐项核对新文案（UTF-8，`charset: 'utf8'`）：
     - `回复超过 40,000 字符，未插入；请复制后分段插入。` = **68 B**，在两条路径各出现一次，包内实测出现 **2 次（136 B），esbuild 未去重**；
     - `已插入历史回复到当前光标处（已中性化 ` = 55 B 与 ` 处不安全内容，Ctrl+Z 可撤销）。` = 44 B（后者包内出现 2 次）；
     - `已插入当前光标处（已中性化 ` = 40 B；
     - 既有成功提示 64 B（历史面板）与 49 B（整条回复）保留。
     新文案原始字节合计 136 + 99 + 84 = 319 B，其余约 212 B 为分支/模板/拒绝写入逻辑；总计 531 B，与实测吻合[亲自验证 + 源码确认 + 推测]。
- **“仅新增预期运行时代码”核对**：`markdown.ts` 新函数/常量（`URL_RE`、`DANGEROUS_MATH`、`LINE_RE`、`fenceInfo`、`isEscaped`、`bracketMatch`、`matchParen`、`neutralizeImages`、`fixLabel`、`neutralizeLinks`、`parseDefDest`、`neutralizeRefDefs`、重写的 `rewriteImagesAndLinks`/`transformPlain`/`sanitizeProseBlock`/`sanitizeCore`、`sanitizeUntrustedMarkdown`、`sanitizeMarkdownForInsertion`）均在依赖链上被调用，无未引用辅助函数；`MarkdownInsertionSanitization` 为类型，编译后擦除；`markdown.ts` 仍只导入 `obsidian`（既有）；视图只新增一个既有模块的命名导入，并在两条插入路径各调用一次。测试边界串 `40,001` 不在包内；`sanitizeMarkdownForInsertion` 导出名在 `main.js` 中因压缩为 0 次出现，但插入专属标记（`&lt;%` ×1、`(blocked math)` ×2、`blocked link reference` ×1、`blocked image` ×2、`blocked link` ×2、`blocked embed` ×2、`includegraphics` ×1、`cssId` ×1、`neutralizedCount` ×6、`inertFallback` ×7、首行 frontmatter 正则 `---[ \t]` ×1）均在包内，确认插入路径代码已实际进入产物[亲自验证 + 源码确认]。
- **包内容洁净度**：`console.*` 0 处、`debugger` 0 处、`/*` 注释 0 处；包内 12 处 `//` 全部位于字符串/正则（URL、`https?://` 正则、转义斜杠正则），无行注释；无 `sourceMappingURL`[亲自验证]。

## 5. 余量风险、BL-013 紧迫度与回收选项

### 5.1 余量是否构成风险

- **现状**：余量 **3,588 B（1.22%）**，最大可再增 **3,587 B**。历史单轮增量：Round 6 +2,026 B、Round 7 +6,388 B、Round 8 +1,942 B、Round 9 +3,374 B、Round 10 +3,207 B（`EVALUATION.md:105,120,240,257` 与本审计）。最近三轮均值约 2,841 B，任意一个 Round 9 规模功能（+3,374 B）后仅剩 214 B，随后任何非平凡改动都会硬失败；两个 Round 6/8 规模功能（约 +1.9–2.0 KB）叠加也会失败[亲自验证 + 文档描述 + 推测]。
- **判断**：当前提交本身**不构成门禁风险**（余量 3,588 B，且已确定通过）；风险在于**下一轮及之后**：无软预警时超限只在 `verify-bundle` 硬失败时暴露，且本轮增量已越过报告 87 自设预算触发线（>3 KB、余量 <3.5%）。按 ADR-0009“若接近新门槛，应先做体积剖析并再次通过 ADR 记录调整”，本轮审计与报告 87 已提供剖析；建议接受本轮安全增量，在 EVALUATION/journal/STATE 记录预算超限说明，并在下一轮优先落地 BL-013（不改硬门禁）[源码确认 + 文档描述 + 推测]。

### 5.2 BL-013（包体软预警 + esbuild metafile）紧迫度：高

- **实现现状**：未实现。`esbuild.config.mjs:8-22` 无 `metafile`；`scripts/bundlePolicy.mjs` 只有 `MAX_BUNDLE_BYTES` 硬失败与 obsidian/version/releaseTag 检查；`scripts/verify-bundle.mjs` 仅打印 OK/FAIL；`grep -riE 'metafile|soft.?warn|threshold|WARN_|headroom' scripts esbuild.config.mjs package.json .github` 仅命中 `scripts/autonomous-dev/runner.mjs:28` 的无关注释；仓库根无 `meta.json`/`*.meta.json` 产物[亲自验证 + 源码确认]。
- **为什么现在做**：软预警本身不改运行时代码（构建脚本不进 `main.js`，0 包体增量），成本低；当前 98.78% 会立即触发任何合理阈值（95%/97%/余量 <5%/<3%），属预期信号。BL-013 已在 `BACKLOG.md:52` 为 Active、15.20；`STATE.md:71` 列为下一轮首选之一；本轮后余量进一步从 6,795 B 降至 3,588 B，优先级应继续上调[源码确认 + 文档描述]。
- **实现提示（供 BL-013 参考，非本报告改动）**：
  - 软预警放在 `bundlePolicy.mjs`/`verify-bundle.mjs`（`npm run build` 链已调用，`tests/verify-bundle.test.ts` 已有硬策略测试，可扩展）；保持硬门禁语义与 `MAX_BUNDLE_BYTES = 294,912` 不变，软预警只打印 warning、不改变 exit code[源码确认 + 推测]。
  - metafile 输出到已忽略目录（`.autonomous-dev/` 或 `dist/`）或补充 `.gitignore`；当前 `.gitignore` 无 `meta.json`/`*.meta.json` 规则，若直接写到仓库根会污染工作区[亲自验证 + 源码确认]。
  - 阈值需按现状校准（当前已用 98.78%、余量 1.22%）；建议同时输出 headroom 字节/百分比与模块 top-N 归因，便于每轮直接写入 EVALUATION[推测]。

### 5.3 可回收字节的选项（仅内存探针验证，未改源码）

| 选项 | 性质 | 探针结果 | 说明 |
| --- | --- | ---: | --- |
| `PASSIVE_CODE_LANGUAGES` 改为空格分隔字符串再 `.split(' ')` | 行为等价 | **−95 B** | 53 个语言名；独立构建与整包探针均为 −95 B[亲自验证] |
| 视图把两条超长 Notice 提为单一模块常量 | 行为等价（文案不变） | **−62 B** | 消除 68 B 字符串的重复副本[亲自验证] |
| 超长 Notice 文案缩短为 `回复超过 40,000 字符，未插入。`（41 B） | 文案变更（需 UX/文档同步） | −54 B | 两处各短 27 B[亲自验证] |
| 提常量 + 缩短文案 | 文案变更 | −89 B | 组合探针[亲自验证] |
| 中性化提示后缀 ` 处不安全内容，Ctrl+Z 可撤销）。` → ` 处，Ctrl+Z 可撤销）。` | 文案变更 | −30 B | 两处各短 15 B[亲自验证] |
| 上述等价项 + 后缀缩短组合 | 部分文案变更 | **−187 B**（291,137 B） | 全组合后余量 3,775 B（1.28%），仍不足以改变“余量紧张”判断[亲自验证] |
| esbuild 配置现状核查 | 构建选项 | 0 B | `legalComments: 'none'` 0、`drop: ['console']` 0、`drop: ['debugger']` 0、`target: 'esnext'` 0（包内本就无 console/debugger/注释）；`charset: 'ascii'` **+25,577 B**（更差，确认 `utf8` 最优）[亲自验证] |

- 结论：构建选项已无免费杠杆（`minify: true` 已同时启用空白/语法/标识符压缩，`treeShaking: true`、无注释/日志/调试器/sourcemap）。可回收空间主要在源码文案与常量编码（最多约 −150～−200 B，量级有限）；更大的结构性回收需动 `skill-content.generated.ts`（4,961 B 打包技能内容）或削减视图功能，属产品决策，不在本报告建议范围[亲自验证 + 源码确认 + 推测]。
- 若后续确实需要更高天花板，唯一合规路径是按 ADR-0009 做剖析并提交新 ADR（且涉及项目门禁/治理边界，需用户确认），**不得**在实现 PR 中静默修改 `MAX_BUNDLE_BYTES`；本报告不建议调整门禁[文档描述 + 源码确认]。

## 6. 门禁脚本语义与验证

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `git diff HEAD -- scripts .github esbuild.config.mjs package.json package-lock.json manifest.json styles.css versions.json .gitignore` | 空（0 文件变化） | 门禁策略、构建配置、CI/发布流、依赖锁、版本与忽略规则均未改[亲自验证] |
| `MAX_BUNDLE_BYTES` | `288 * 1024 = 294,912` | `scripts/bundlePolicy.mjs:6`[源码确认] |
| 超限判定 | `sizeBytes >= MAX_BUNDLE_BYTES` 即失败；最大可通过 294,911 B | `scripts/bundlePolicy.mjs:18-22`[源码确认] |
| `obsidian` external 检查 | 正则 `/require\(\s*["']obsidian["']\s*\)/`；包内 8 处 `require("obsidian")` | `scripts/bundlePolicy.mjs:24-28`；`main.js` grep[确认] |
| 版本一致性 | `manifest.version === package.version === 0.3.2` | `bundlePolicy.mjs:30-34`；`manifest.json:4`、`package.json:3`[亲自验证] |
| `node scripts/verify-bundle.mjs`（只读复跑） | exit 0；`[verify-bundle] OK: main.js 291324 bytes (< 294912), obsidian external, version 0.3.2.` | 与 `.autonomous-dev/r10-build.log` 输出一致[亲自验证] |
| `node scripts/verify-bundle.mjs 0.3.2` | exit 0；OK | releaseTag 语义正常[亲自验证] |
| `node scripts/verify-bundle.mjs 0.3.1` | exit 1；`[verify-bundle] FAIL: release tag "0.3.1" must match the manifest version "0.3.2" in x.y.z format.` | 负向路径正常[亲自验证] |
| CI / Release 调用点 | `ci.yml:48` `npm run build`、`:52-54` 检查产物；`release.yml:25` 构建、`:27` `node scripts/verify-bundle.mjs "$GITHUB_REF_NAME"`、`:38` 发布 `main.js` | 未改动（`git diff` 空）[源码确认] |
| `tests/verify-bundle.test.ts` | 覆盖硬策略（≥ 门禁失败、obsidian external、版本不一致、releaseTag、一次报告全部违规） | 本轮未改测试；BL-013 扩展时应保持通过[源码确认] |

- 说明：`verify-bundle.mjs` 只读取 `main.js`、`manifest.json`、`package.json`，不写文件；本审计**未执行** `npm run build`/`npm run test:coverage`，其通过结论来自 `.autonomous-dev/r10-build.log`（00:07）与 QA 并行重跑（00:10 产物同 SHA）以及本人只读复跑 `verify-bundle.mjs`[亲自验证]。

## 7. 构建产物、`.gitignore` 与工作区

- **已跟踪构建相关文件**：`manifest.json`、`styles.css`、`versions.json`（`git ls-files`）；本轮均未改[亲自验证]。
- **忽略规则**：`main.js`（`.gitignore:10`）、`*.map`（`:11`）、`dist/`（`:13`，目录）、`build/`（`:14`，目录）、`coverage/`（`:65`）、`/.autonomous-dev/`（`:73`，含 `r10-build.log`）[亲自验证 + 源码确认]。注：对不存在的路径 `dist`/`build`（无尾斜杠）执行 `git check-ignore` 会报未忽略，因为 git 无法判断其是否为目录；带斜杠的 `dist/`/`build/` 匹配，实际目录创建后会被忽略[亲自验证]。
- **未忽略的构建类文件**：`meta.json`、`*.meta.json` 不在 `.gitignore`（BL-013 实现时需输出到已忽略目录或补规则）；`styles.css`/`manifest.json`/`versions.json` 为发布需跟踪文件，不应忽略[亲自验证]。
- **未跟踪文件**：全部在 `docs/` 下。本报告写入前为 10 个：`research/2026-12-20/81..88-r10-*.md`（8 个）、`96-r10-release-check.md`、`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md`；本报告写入后为 11 个（含 `93-r10-bundle-audit.md`）。无任何源码/配置/产物文件未跟踪[亲自验证]。
- **已跟踪改动集合**（7 个，与计划预期一致）：`src/ui/markdown.ts`、`src/ui/ObsidianT3CodeView.ts`、`tests/markdown.test.ts`、`tests/sidebar-view.test.ts`、`CHANGELOG.md`、`README.md`、`README.zh-CN.md`；`git diff --stat` 仅显示这些文件与文档未跟踪项[亲自验证]。
- **无新产物污染**：根目录无 `main.js.map`、无 metafile 文件；`main.js` 被忽略且未改变跟踪状态；`coverage/`、`.autonomous-dev/` 被忽略[亲自验证]。

## 8. 风险清单（按优先级）

1. **余量仅 3,588 B（1.22%），BL-013 仍未实现**（高）：下一次任何 >3,587 B 的净增长都会使 `npm run build` 硬失败；无软预警与 metafile 归因。建议下一轮优先实现 BL-013（0 运行时字节），并在提交前持续用只读 metafile 探针核算增量[亲自验证 + 源码确认 + 推测]。
2. **增量 +3,207 B 超过报告 87 自设预算（≤3 KB 硬上限、≤2 KB 目标）**（中）：按 3 KiB 超 135 B（按 3,000 B 超 207 B），余量 1.22% 低于 3.5% 触发线。按报告 87 §6.2 约定应“体积裁剪或按 ADR-0009 记录评估”；本审计认为裁剪仅能回收约 100–200 B、意义有限，建议在 ADR/EVALUATION 记录“接受该安全增量 + 剖析结果 + BL-013 下一轮”，不静默修改门禁[亲自验证 + 文档描述 + 推测]。
3. **共享净化核心重写扩大了改动面**（中，供 Reviewer 关注）：`markdown.ts` +2,676 B 主要来自 `sanitizeCore`/`rewriteImagesAndLinks`/`sanitizeProseBlock` 重写，渲染与插入共用；几何/性能/语义正确性由 Reviewer/QA 覆盖，包体侧仅确认其被正确打包且无重复副本/死代码；如评审要求把核心重写拆出本轮，需重新核算包体（预计回落至报告 87 的 +1.1–2.5 KB 区间）[亲自验证 + 源码确认 + 推测]。
4. **“超长未插入”Notice 文案在两条路径逐字重复**（低）：68 B × 2 = 136 B（esbuild 未去重）；提为模块常量可省 62 B（行为等价），可选优化，不阻塞合并[亲自验证 + 推测]。
5. **`.gitignore` 未覆盖 metafile 文件**（低，BL-013 前置）：实现 BL-013 时必须写往 `.autonomous-dev/`/`dist/` 或补 ignore 规则，避免污染工作区[亲自验证 + 源码确认]。

## 9. Round 10 EVALUATION 快照（可直接粘贴）

- **包体指标行**：
  - `main.js` 字节：288,117 → **291,324**（**+3,207 B**，+1.11%）；门禁 294,912 B（288 KiB）通过；余量 6,795 B（2.30%）→ **3,588 B（1.22%，3.504 KiB / 288 KiB）**；已用门禁 97.70% → **98.78%**；最大可再增 **3,587 B**；`main.js` SHA-256 `a96e8a2e75bcd90a03b36a890681c36a43b03b679b4c23765a29cfc0f9266cca`；构建确定（磁盘、2 次内存构建、00:10 并行重建一致）。
  - 归因：`src/ui/markdown.ts` 4,216 → 6,892 B（+2,676 B）；`src/ui/ObsidianT3CodeView.ts` 132,027 → 132,558 B（+531 B）；其余 31 个模块 0 B；输入 33 个全在 `src/`、0 个 `node_modules`、0 运行时依赖。
  - 其他：`styles.css` 54,329 B（未变）；版本 0.3.2；`main.js.map` 不存在；`verify-bundle.mjs` 语义未变；无新增 tracked 构建产物；`BL-013` 仍未实现。
  - 结论/备注：硬门禁通过；增量略超 Wave A 自设 ≤3 KB 预算（+135 B，按 3 KiB）并低于余量 3.5% 触发线，建议记录 ADR-0009 评估并把 BL-013 列为下一轮首选；余量仅 1.22%，后续任何 >3.5 KB 净增长将直接触发硬失败。

## 10. 方法与来源

- 只读命令与探针（均在仓库根目录执行，未写仓库文件）[亲自验证]：
  - `git status --short`、`git diff --stat`、`git diff -- src/ui/ObsidianT3CodeView.ts src/ui/markdown.ts`、`git rev-parse HEAD`、`git show HEAD:<path>`、`git ls-files`、`git check-ignore -v`。
  - `stat` / `sha256sum` / Node `readFileSync`：`main.js` 291,324 B、`styles.css` 54,329 B、`manifest.json`、`versions.json`；`main.js.map` 不存在。
  - 内存 esbuild JS 探针（`write:false, metafile:true`，配置对齐 `esbuild.config.mjs`）：当前工作区构建 ×2、HEAD 覆盖构建 ×1、模块归因、选项探针（`legalComments`/`target`/`charset`/`drop`）与回收探针（Notice 去重、文案缩短、`PASSIVE_CODE_LANGUAGES` 字符串化）。
  - `node scripts/verify-bundle.mjs`（无参、`0.3.2`、`0.3.1`）。
  - 读取 `.autonomous-dev/r10-build.log`（未运行 `npm run build` 或 `npm run test:coverage`）。
- 源码 [源码确认]：
  - `esbuild.config.mjs:5-22`；`package.json:1-30`；`manifest.json:1-9`；`versions.json`。
  - `scripts/bundlePolicy.mjs:1-41`；`scripts/verify-bundle.mjs:1-38`；`tests/verify-bundle.test.ts:1-61`；`.github/workflows/ci.yml:48-54`、`release.yml:25-38`。
  - `.gitignore:10-14,65,73`（及 `:51,70` 的 `t.manifest.json` 规则）。
  - `src/ui/markdown.ts:1-544` 与 `git diff -- src/ui/markdown.ts`；`src/ui/ObsidianT3CodeView.ts` 改动两处（`:1204-1215`、`:4888-4899`）及 `:58` 导入；`src/ui/markdown.ts` 导出 `MAX_RICH_MARKDOWN_CHARS`、`sanitizeUntrustedMarkdown`、`sanitizeMarkdownForInsertion`、`hardenRenderedMarkdown`、`renderSafeMarkdown`。
- 文档/历史 [文档描述]：
  - `docs/autonomous-dev/research/2026-12-20/87-r10-bundle-budget.md:5-16,93-128,141-154`（基线 288,117 B / 余量 6,795 B、Option B 估算、预算触发条件）。
  - `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:18,34-74,85-89`（验收、最终契约、增量目标 ≤3 KB）。
  - `docs/adr/0009-bundle-budget-288kib.md:10-20`（288 KiB 决策与“接近新门槛先剖析并再次通过 ADR”）。
  - `docs/autonomous-dev/EVALUATION.md:105,120,240,257,262`（历史单轮增量与 Round 9 快照）；`docs/autonomous-dev/BACKLOG.md:52`（BL-013）；`docs/autonomous-dev/STATE.md:8,65,71,113`；`docs/autonomous-dev/research/2026-12-20/96-r10-release-check.md:18,79,94`（发布检查一致性）。
