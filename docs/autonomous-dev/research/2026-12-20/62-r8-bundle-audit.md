# 62 — 第 8 轮 BL-004 包体与静态资源影响审计（r8-bundle-auditor）

- 角色/日期：`r8-bundle-auditor`（只读审计，仅写本报告，不改源码/测试/配置）；2026-12-20；分支 `feat/autonomous-dev`，HEAD `6212f80`（Round 7 末），审计对象为当前工作区的 BL-004 未提交改动（`git diff --stat`：8 个已跟踪文件，+380/−6）[亲自验证]。
- 方法：PowerShell 下实跑 `npm run build`、`node scripts/verify-bundle.mjs`、`npm run test:coverage`、`npm run lint`、`npm run lint:obsidian`；把 `git archive HEAD` 导出到临时目录（外链 `node_modules`，用后已删除）重建基线以复核报告 58；只读 esbuild metafile（`write:false`）拆分模块贡献；对基线与当前 minified `main.js` 做字节片段归因。未访问真实 Vault[亲自验证]。

## 1. 结论

- BL-004 使 `main.js` **282,801 B → 284,566 B（+1,765 B，+0.62%）**；门禁 294,912 B（288 KiB）通过，余量 **10,346 B（3.51%）**；`styles.css` 54,298 → 54,356 B（+58 B）[亲自验证]。
- 增量 100% 来自两个 UI 源文件：`sidebar-model.ts` +1,404 B（其中中文错误消息正则表 + 分类函数 1,153 B，占 65%）、`ObsidianT3CodeView.ts` +361 B；其余 31 个 bundle 输入 0 变化[亲自验证]。
- 无新增依赖（`package.json`/`package-lock.json` diff 为 0 行）、无 debug 输出、无内联样式、无多余 CSS 类；两套 lint 全过。代码规模合理，不建议为省几十字节牺牲可读性或测试钩子[亲自验证 + 源码确认]。
- 余量足以容纳 BL-066（用量 UI，估算 +1.5–3.5 KB），无需调整门禁、CSS 方案或引入压缩改造；但当前已占门禁 96.49%，后续 1–2 个 UI 轮次可能触顶，应排期 BL-013 预警[亲自验证 + 推测]。

## 2. 门禁实跑结果（当前工作区，2026-12-20）

| 门禁 | 结果 | 备注 |
| --- | --- | --- |
| `npm run build` | exit 0 | `sync-skills` → esbuild production → verify-bundle；连续两次构建 `main.js` SHA-256 相同（构建确定）；未产生额外已跟踪文件改动[亲自验证] |
| `node scripts/verify-bundle.mjs` | exit 0 | `OK: main.js 284566 bytes (< 294912), obsidian external, version 0.3.2.`[亲自验证] |
| `npm run test:coverage` | exit 0 | **40 文件 / 491 用例全过**（基线 481，+10）；见 §5[亲自验证] |
| `npm run lint` | exit 0 | 0 errors / 0 warnings[亲自验证] |
| `npm run lint:obsidian` | exit 0 | 0 errors / 1 既有 warning（`src/settings-tab.ts:6:14`，与基线一致）[亲自验证] |
| 版本 / external | 通过 | manifest = package = 0.3.2；`require("obsidian")` 外部化[亲自验证] |

## 3. 基线 vs 实现后

基线由临时目录重新构建得到 282,801 B、SHA-256 `cde358c7…`，与报告 58 完全一致[亲自验证]。

| 指标 | 基线（HEAD `6212f80`） | 实现后（工作区） | 变化 |
| --- | --- | --- | --- |
| `main.js` 字节 | 282,801 B（SHA `cde358c7…a921ebe`） | **284,566 B**（SHA `e506490e…f3a5f95`） | **+1,765 B（+0.62%）** |
| 门禁（`bundlePolicy.mjs:6`） | 294,912 B | 294,912 B | — |
| 余量（占门禁） | 12,111 B（4.11%） | **10,346 B（3.51%）** | −1,765 B |
| 最大可再增（`>=` 即失败，`:18`） | 12,110 B | **10,345 B** | −1,765 B |
| 已用门禁比例 | 95.89% | 96.49% | +0.60 pp |
| `styles.css` | 54,298 B | **54,356 B**（SHA `fac38b81…`） | **+58 B（+0.11%）** |
| bundle 输入数 / 非 `src/` 输入 | 33 / 0 | 33 / 0 | 0 |
| `sidebar-model.ts` 贡献 | 7,525 B | 8,929 B | +1,404 B |
| `ObsidianT3CodeView.ts` 贡献 | 131,533 B | 131,894 B | +361 B |
| 运行时依赖 / devDependencies | 0 / 11 | 0 / 11（lock 429 包） | 0 |
| 测试文件 / 用例 | 40 / 481 | 40 / 491 | +10 |
| 覆盖率 All（Stmts/Branch/Funcs/Lines） | 87.39 / 80.48 / 90.07 / 87.39 | 87.5 / 80.59 / 90.24 / 87.5 | 略升 |

（基线分项贡献取自报告 58 的 metafile 实测；实现后分项由本次只读 metafile 重建得到。两文件增量之和 1,404 + 361 = 1,765 B 与总增量精确相等[亲自验证]。）

## 4. 增量归因（minified `main.js` 字节片段实测）

| 片段 | 字节 | 所在模块 |
| --- | ---: | --- |
| 正则表 + `isConfigurationErrorMessage`（`var hs=[…];function Ke(s){…}`） | 1,153 | `sidebar-model.ts` |
| 其中 CJK 字符贡献（278 字 × 3 B，UTF-8） | ≈834 | 同上 |
| 设置按钮创建片段（`button()` + `addClass` 55 + `title` 77 + `hidden=!0`） | 247 | `ObsidianT3CodeView.ts` |
| `this.bannerSettingsBtn.hidden=!c?.showSettings` | 46 | `ObsidianT3CodeView.ts` |
| 调用点 `blocksVaultNeedsSettings:!0,blocksVaultRetry:!s.cliOnlyMode,` | 60 | `ObsidianT3CodeView.ts` |
| `showSettings:!0` 条件展开 4 处（`...Ke(n/s.error/s.threadError/s.fallbackReason)?{…}:{}`：29/35/41/44） | 149 | `sidebar-model.ts` |
| `...s.blocksVaultNeedsSettings?{showSettings:!0}:{},` | 51 | `sidebar-model.ts` |
| `showRetry:s.blocksVaultRetry??…` 相对旧表达式 | 20 | `sidebar-model.ts` |
| `!ready` 分支改写为 `let n=…;message:n`（已扣该处 Ke 展开 29） | 9 | `sidebar-model.ts` |
| 归因残差（顶层标识符压缩重排的 1–2 B 级差异） | ≈30 | 两文件 |

- 结论：真实增量 **1,765 B** 高于报告 58 的 372–1,000 B 估算（约 2 倍），主因是 1,153 B 的锚定中文错误消息正则表（报告 58 仅估 60–150 B）[亲自验证 + 文档描述]。
- 可裁剪性评估（当前余量下均**不建议**裁剪）[源码确认 + 推测]：
  - 正则表 1,153 B：做前缀合并最多省几十字节，反而降低可读性；真正能省 ~1.1 KB 的方案是在抛出点改用错误码/显式标志（如已采用的 `blocksVaultNeedsSettings`），但需改 8 个生产文件、风险与成本远超收益。中文文案不可缩短（用户可见 UX）。
  - `title` 提示 77 B 为无障碍/可发现性收益；`.t3c-banner-settings` 类 55 B 是 6 处测试选择器钩子，且可作未来样式锚点，保留。
  - `blocksVaultNeedsSettings`/`blocksVaultRetry` 两标志共 111 B（模型 51+20+view 60 的近似归属），显式布尔比继续扩正则更清晰，保留。
- 无 `console.*`、`debugger`、`innerHTML`、`style=`/`setAttribute('style')` 新增；两套 lint 通过（工程未定义独立 inline-style 规则，依赖 `eslint-plugin-obsidianmd` recommended，无新增告警）[亲自验证 + 源码确认 `eslint.config.mjs`、`eslint.obsidian.config.mjs`]。

## 5. 覆盖率（`npm run test:coverage`，exit 0）

- 40 文件 / **491** 用例全过；All files **87.5 / 80.59 / 90.24 / 87.5**（基线 87.39 / 80.48 / 90.07 / 87.39）[亲自验证]。
- `src/ui/sidebar-model.ts`：**100 Stmts / 97.62 Branch / 100 Funcs / 100 Lines**（基线 100 / 97.46 / 100 / 100）；报告列出的未覆盖行仅 `315, 320-324, 426`，均在既有 `shortenWorkspacePath`/`reconnecting` 默认文案处，不在本次新增行（新增 57-85、415-418、431-465），新增分类器与 `showSettings` 分支全部被测到[亲自验证]。
- `src/ui/ObsidianT3CodeView.ts`：82.28 / 75.11 / 85.84 / 82.28（基线 82.03 / 74.96 / 85.38 / 82.03）[亲自验证]。
- per-file 100% 阈值（`vitest.config.mts:18-21`：`src/context.ts`、`src/t3/{rpc,transcript}.ts`）三者均 100/100/100/100，进程 exit 0，阈值仍通过[亲自验证 + 源码确认]。
- 测试文件不进入 bundle（metafile 33 个输入全部为 `src/`，0 个 `node_modules`、0 个 `tests/`）[亲自验证]。

## 6. styles.css 与依赖

- `styles.css` diff 仅 1 行：`.t3c-banner-actions` 增加 `flex-wrap: wrap; justify-content: flex-end; min-width: 0;` 并把 `flex-shrink: 0` 改为 `1`（+58 B）；工作区 LF，与 git 对象同大小；门禁不检查 `styles.css`（`bundlePolicy.mjs:15-40`）[亲自验证 + 源码确认]。
- `.t3c-banner-settings` 在 `styles.css` 中无规则，仅作测试选择器（`tests/sidebar-view.test.ts:3695,3728,3739,3740,3766`），新按钮复用 `.t3c-banner-actions` 与宿主 button 样式，无 CSS 膨胀[亲自验证 + 源码确认]。
- `git diff -- package.json package-lock.json` 为空；`package.json` 无 `dependencies/peerDependencies/optionalDependencies/bundledDependencies`，11 个 devDependencies 不变；lockfileVersion 3、429 包[亲自验证]。

## 7. 门禁策略、余量与 BL-066 可行性

- 门禁口径（`scripts/bundlePolicy.mjs:6,18-38`、ADR-0009）：`sizeBytes >= 294,912` 硬失败；要求 `obsidian` 外部化；manifest = package 版本；可选 releaseTag 校验。`verify-bundle.mjs:37` 与 CI/release 共用同一常量[源码确认 + 文档描述]。
- 余量与预警：余量从 4.11% 降到 **3.51%**；当前已用 96.49%，若 BL-013 按 90%/95% 设软告警，现状即已越过 95% 线，BL-013 落地时需校准阈值或接受立即告警。`bundlePolicy` 无任何软告警；ADR-0009 文中“约 272 KB / 余量约 22 KB”（`0009-bundle-budget-288kib.md:18`）已过时（基线时即过时）[亲自验证 + 文档描述]。
- **BL-066（用量 UI）可行性：可行，无需提额/改压缩/CSS 收紧**。依据：`formatContextUsage`（`sidebar-model.ts:205-235`）已解析 `inputTokens/cachedInputTokens/outputTokens/reasoningOutputTokens`，`protocol-v2.ts:333-395` 已解析 `tokenUsage` 与 `cachedInputTokens`；BL-066 主要是新增纯格式化/命中率计算 + `renderUsagePopover`（`ObsidianT3CodeView.ts:2578-2635`）几行文案 + 可能的 `turnTokenUsage` 字段透传，复用现有 `.t3c-muted-note` 可 0 CSS 或极小 CSS。按本轮 +1.7 KB 中文密集型量级估算 **+1.5–3.5 KB**，落地后余量约 6.8–8.8 KB（2.3–3.0%）；不引入依赖即可完成。若与下一两个 UI 功能连续落地则可能逼近门禁，建议 BL-013 与 BL-066 同期或更早排期[推测，未实测]。
- 当前压缩配置（`esbuild.config.mjs:15-20`）：production minify、`charset: 'utf8'`（避免中文被转义成 `\uXXXX` 膨胀）、`sourcemap: false`、`treeShaking: true`；无 Terser。已无低风险“免费”压缩空间，后续控体积主要靠功能取舍与正则/文案复用[源码确认]。

## 8. 风险

1. **余量消耗节奏**：本轮 +1,765 B ≈ 余量的 17%；若保持每轮 ~1.7 KB，约 5–6 个同等规模 UI 轮次触顶；无软告警，触顶表现为 `npm run build` 直接失败[亲自验证 + 推测]。
2. **估算偏差**：报告 58 预测 0.4–1 KB JS、0 CSS，实际 +1.765 KB JS、+58 B CSS；后续预算评审应对中文正则/文案常量按 3 B/字计并留 2× 裕度[亲自验证]。
3. **文档漂移**：ADR-0009 的“约 272 KB/22 KB”与 `EVALUATION.md` 旧 `styles.css` 数字已与现状不符（非阻断）[文档描述]。
4. 无阻断性风险：门禁、lint、覆盖率阈值、依赖与 external 约束全部通过；未发现调试代码、内联样式或无效资源。

## 9. 关键要点

- BL-004 实测 `main.js` **284,566 B（+1,765 B）**、余量 **10,346 B（3.51%）**、`styles.css` +58 B；门禁 294,912 B、0.3.2、obsidian external、0 依赖全部通过，构建两次哈希一致[亲自验证]。
- 增量 65% 来自 `sidebar-model.ts` 的中文错误消息正则表（1,153 B，278 个 CJK 字 ≈ 834 B）；其余为设置按钮（247 B）、隐藏切换（46 B）、标志与 `showSettings` 展开（≈240 B）；视图+模型贡献 361+1,404=1,765 B 精确闭合[亲自验证]。
- 代码合理、无可裁剪的“免费字节”：正则表换错误码代价过高，`title`/测试类仅 ~130 B 且有 UX/测试价值；无 debug 输出、无内联样式，`lint` 与 `lint:obsidian` 通过，`styles.css` 仅 1 行换行布局调整[亲自验证 + 源码确认]。
- 覆盖率阈值仍通过：40 文件/491 用例、`sidebar-model.ts` 100/97.62/100/100、全部 per-file 100% 阈值达标；新增行与分支均被覆盖[亲自验证]。
- BL-066 用量 UI 在现余量下可行（估算 +1.5–3.5 KB，[推测]），但当前已超门禁 95%，建议尽快排期 BL-013 预警并重新校准阈值。

## 10. 候选 Backlog 项（7 项评分；`U×I×E×F/(D+M+R)`）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-013 | 包体积预警与 esbuild metafile 报告（软告警；不改硬门禁） | 3 | 4 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 余量降至 10,346 B（3.51%）且已超 95% 线，无预警时触顶只能构建失败；落地需把 95% 预警校准到当前基线[沿用 `BACKLOG.md:51`，亲自验证现状] |
| BL-066 | 用量 UI：提示缓存命中率与整轮聚合 | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | **14.40** | 现有代码已解析所需字段，包体估 +1.5–3.5 KB 可承受，无需改门禁或压缩策略[沿用 `BACKLOG.md:80`，亲自验证可行性 + 推测增量] |
| R8-FU3 | 同步 ADR-0009 体积基线数字（或加“当前实测”注记） | 1 | 1 | 1 | 3 | 1 | 1 | 1 | **1.00** | ADR-0009 仍写“约 272 KB/余量 22 KB”，与 284,566 B/10,346 B 不符；低成本文档纠偏 |

## 11. 待验证问题

1. BL-066 真实包体增量尚未实测（本报告仅依据现有函数与中文文案密度估算 +1.5–3.5 KB）；实现后须重跑 `npm run build` + `verify-bundle`[推测]。
2. 若实施 BL-013，90%/95% 预警阈值如何设定：当前 96.49% 会立即触发 95% 告警，需决定“基线之上增量告警”或上调阈值[推测]。
3. 1,153 B 正则表长期维护成本：错误文案改动是否会被测试矩阵（`tests/sidebar-model.test.ts` 新增用例）同步约束，避免正则漂移；后续可考虑在抛出点引入配置类错误码替代消息匹配[推测]。
4. `EVALUATION.md:16` 等旧 `styles.css` 54,199 B 记录是否在 Round 8 快照中统一更新为当前 54,356 B[文档描述]。
5. 新横幅按钮在 240px 窄栏与第三方主题下的实际换行/外观未由本审计做桌面实测（沿用 51/52/56 验证缺口）[推测]。
