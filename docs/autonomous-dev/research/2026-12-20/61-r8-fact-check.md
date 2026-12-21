# 61 · Round 8（BL-004）独立事实核查：横幅「打开设置」

- 角色：`r8-fact-checker`；日期：2026-12-20；分支：`feat/autonomous-dev`，工作区基于 `6212f80`（8 个已修改文件，`git diff --stat` +380/−6，未提交）。只读核查，仅写本报告，未 commit/push。
- 核查对象：`src/ui/sidebar-model.ts`、`src/ui/ObsidianT3CodeView.ts`、`src/main.ts`、`src/t3/backend-manager.ts`、`styles.css`、`tests/sidebar-model.test.ts`、`tests/sidebar-view.test.ts`、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`；参考同轮报告 51–58、64–65。
- 方法：`git diff` + 源码逐行；用 `node --experimental-strip-types` 直接 import `src/ui/sidebar-model.ts` 运行探针（49 条配置文案、106 条排除文案、22 个 `resolveStatusBanner` 场景）；`npx vitest run tests/sidebar-model.test.ts tests/sidebar-view.test.ts`（72 通过）；PowerShell 7 实跑 `npm run test:coverage`、`npm run build`、`node scripts/verify-bundle.mjs`、`npm run typecheck`、`npm run lint`、`npm run lint:obsidian`。
- 行号均为当前工作区；基线 `6212f80` 的 `ObsidianT3CodeView.ts:4625-4626` 对应当前 `:4632-4633`（diff 下移 +7）。
- 环境说明：首次 coverage 与并行 QA 进程冲突（`ENOENT coverage/.tmp/coverage-27.json`），并发结束后独立重跑通过；`.autonomous-dev/qa/logs/test-coverage.log` 结果一致 `[亲自验证]`。
- **注意**：第 1–5 节为修复前初查记录；修复后复核见文末「复核补记（修复后二次核查）」及 A1–A3，二者冲突处以补记与最终门禁为准。

## 1. 分类行为

| # | 声明 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 配置类文案显示 `showSettings` | confirmed | `sidebar-model.ts:66-85`（7 条正则、5 组注释）；应用于 `:436,:451,:459,:492`；探针 49/49 配置文案为 true（含 `BM:246` 拼接串）；表驱动测试 `tests/sidebar-model.test.ts:530-599` `[源码确认 + 亲自验证]`。与报告 57 的 50 条差异：C* `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。` 有意排除（`:577,628-635`），故为 7 组而非报告 57 建议的 8 组；测试标题 “all 8 pattern groups”（`:588`）与代码不符（minor）。 |
| 2 | 排除消息不显示设置 | confirmed | 探针 106/106 排除文案为 false：协议 v2（`discovery.ts:294-295`）、service not found（`discovery.ts:244`）、通用 Vault 阻断（`sidebar-model.ts:432`）、BM:351（`backend-manager.ts:351`）、view 4632/4633、超时/重连/不确定、缺笔记 actionError（如 `ObsidianT3CodeView.ts:3750,3775,4873`）。`reconnecting` 分支 `:423-429`、`hasUncertainDispatch` 分支 `:439-445` 无 `showSettings`；实际不确定场景（`ready=true`，或 `ready=false, checking=true` 且无 error）均无设置按钮 `[亲自验证 + 源码确认]`。 |
| 3 | `fallback-cli` 原因分类 | confirmed | `sidebar-model.ts:487-494` 对原始 `fallbackReason` 调分类器；探针：配置原因 → `showSettings:true`，非配置/`service not found`/真实 4633/BM:351 → 无；测试 `:687-711`。与报告 57 §4「不要对 fallbackReason 直接套用」相反，但符合本轮任务要求（有意扩展）`[源码确认 + 亲自验证]`。 |
| 4 | CLI-only Vault 阻断传 `blocksVaultNeedsSettings:true, blocksVaultRetry:false` | confirmed | `ObsidianT3CodeView.ts:4615-4633`：`blocksVaultNeedsSettings: true`、`blocksVaultRetry: !cliOnlyMode`；CLI-only（`backendPreference==='cli'`）→ `showRetry:false, showSettings:true`；测试 `tests/sidebar-model.test.ts:713-727`、`tests/sidebar-view.test.ts:3745-3775`（首按钮仍为「重试」但 `hidden=true`，设置按钮可见可点）`[源码确认 + 亲自验证]`。 |
| 5 | fallback-cli 重叠 Vault 保留重试+设置 | confirmed | `blocksVaultRetry: true` → `sidebar-model.ts:466-467` 得 `showRetry:true, showSettings:true`；测试 `:729-742`；探针一致 `[源码确认 + 亲自验证]`。 |
| 6 | 默认 Vault 阻断不变 | confirmed | 未传 flags 时 `showRetry = connectionPhase==='fallback-cli'`、无 `showSettings`；探针：默认 `showRetry:false`、fallback-cli 通用文案 `showRetry:true` 均无设置；既有精确对象断言未改（`tests/sidebar-model.test.ts:156-269,434-473`；测试 `:744-752`；报告 65 §2）`[源码确认 + 亲自验证]`。 |
| 7 | 测试样例保真度 | gap（minor） | `tests/sidebar-model.test.ts:581` 的 “CLI 降级模式…” 是混合串，非真实 `ObsidianT3CodeView.ts:4633` 文案（真实文案在 `:729` 仅用于 blocksVault 分支，未经分类器）；`backend-manager.ts:351` 真实文案未进测试。探针已确认两条真实文案均为 false `[源码确认 + 亲自验证]`。 |

## 2. 视图行为

| # | 声明 | 结论 | 证据 |
| --- | --- | --- | --- |
| 8 | 按钮顺序 Retry 在前（选择器兼容） | confirmed | `ObsidianT3CodeView.ts:778-783` 顺序 `重试 → 打开设置 → 外链`；11 处既有 `.t3c-banner-actions button` 首按钮选择器（`tests/sidebar-view.test.ts:1055,1263,1382,1386,1390,1858,1876,1889,2037,2325,2371`）全部通过；定向 72、全量 491 通过 `[源码确认 + 亲自验证]`。 |
| 9 | `.t3c-banner-settings` 的 `hidden = !banner?.showSettings` | confirmed | 初始 `hidden=true`（`:782`）；`refreshBanner` 在 `if (banner)` 外设置 `this.bannerSettingsBtn.hidden = !banner?.showSettings`（`:4640`）；`styles.css:14` `.obsidian-t3-code [hidden]{display:none!important}`；测试 `:3720-3743`（非配置横幅 hidden、节点复用）`[源码确认 + 亲自验证]`。 |
| 10 | 点击调用 `openPluginSettings`（`app.setting.open()` 后 `openTabById(manifest.id)`） | confirmed | `:779` → `:1606-1613`：`closePopovers(false)` → `setting?.open()` → `setting?.openTabById?.(this.plugin.manifest.id)`；`manifest.json:2` id=`t-three-codian`；测试 `:3704-3707` 断言各一次、`open` 先于 `openTabById`、id 正确、横幅文本未被覆盖 `[源码确认 + 亲自验证]`。 |
| 11 | title 文案 | confirmed | `:781` `title="打开 T3-Codian 插件设置"`；测试 `:3700` `[源码确认 + 亲自验证]`。 |
| 12 | 无 disabled 卡死 | confirmed | 全仓无 `bannerSettingsBtn.disabled` 赋值；`refreshBanner` 仅禁用 Retry（`:4645`）；测试断言 `disabled===false`（`:3699,3768`）；恢复后 `hidden=true`（`:4640`）`[源码确认 + 亲自验证]`。 |

## 3. 文档真实性

| # | 声明 | 结论 | 证据 |
| --- | --- | --- | --- |
| 13 | README EN/ZH：连接或配置错误时横幅在「重试」旁提供「打开设置」 | overclaim / inaccurate（需改） | `README.md:206`、`README.zh-CN.md:206`。实际仅配置类文案（及 CLI-only 重叠 Vault 警告）显示；瞬态连接错误（超时、重连、协议 v2 不支持、service not found、WebSocket 失败）不显示（探针 + 报告 57 分类）。且 ready-state 配置错误 `showRetry:false`（`sidebar-model.ts:446-453`，如 `远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。`）与 CLI-only 重叠横幅（`:466`、视图 `:4630`）无可见 Retry，“next to 重试”不成立 `[文档描述 + 源码确认 + 亲自验证]`。 |
| 14 | CHANGELOG：配置类错误在 Retry 旁显示设置；CLI-only 重叠横幅以设置替代 no-op Retry；保存修正后的后端设置自动重连 | 部分 overclaim + 其余 confirmed | `CHANGELOG.md:12`：① “next to Retry” 同 #13 不成立（ready-state 配置错误、CLI-only 横幅无 Retry）。② “CLI-only … instead of a no-op Retry” confirmed：基线 `showRetry = connectionPhase==='fallback-cli'`，CLI-only 在 `backend-manager.ts:203-211,228-236` 也写 `fallback-cli`，点 Retry 走 `retryFromBanner → check → connectCliOnly` 仍回 CLI-only（`ObsidianT3CodeView.ts:3020-3093`）；现 `blocksVaultRetry: !cliOnlyMode` 隐藏 Retry。③ 自动重连 confirmed（限 5 个后端字段的实际变化）：`main.ts:74-78` 仅比较 `cliPath/projectPath/projectId/serverUrl/backendPreference`，`:96-98` 调 `view.backendChanged()` → `resetForBackend()`（`ObsidianT3CodeView.ts:1435-1507`）→ `void this.check()`（`:1507`）；无变化保存不触发（G2）；仅改 `allowVaultNonApproval` 走 `permissionsChanged()`（`:503-511`）、仅改模型走 `modelsChanged()`（`:1510-1520`），均不重连；视图不可见时 `backendChanged()` 早退（`:1428-1433`）`[文档描述 + 源码确认 + 亲自验证]`。 |
| 15 | 已知缺口：`actionError` 在 safety/model 保存后未清理（报告 53 G1） | gap（未关闭） | `permissionsChanged()`/`modelsChanged()` 不清 `this.actionError`、不 `check()`。本轮按钮路径影响有限：BM:351 不显示设置按钮；CLI-only 重叠横幅由 `blocksVaultSend` 派生，保存 `allowVaultNonApproval` 后 `permissionsChanged → refreshControls → refreshBanner` 会重算并隐藏（`ObsidianT3CodeView.ts:4483-4494,4760`）；但手动打开设置改高风险开关/模型后，`actionError` 类横幅仍残留 `[源码确认]`。 |
| 16 | 自动重连端到端测试 | gap（测试覆盖） | `tests/sidebar-view.test.ts:3711-3716` 直接改 `settings.projectId` 并调 `view.backendChanged()`，未经过 `plugin.updateSettings`；`tests/smoke.test.ts:232-260` 仅验证 `updateSettings({projectId})` 对 stub view 调 `backendChanged` 一次，未验证 `check → 横幅隐藏` `[源码确认 + 亲自验证]`。 |

## 4. 数字与门禁（PowerShell 7 实跑）

| 指标 | 声明 | 实测 | 结论 |
| --- | --- | --- | --- |
| 测试文件/用例 | 40 / 491 | `Test Files 40 passed (40)`、`Tests 491 passed (491)`（exit 0；较基线 481 +10 = 7 model + 3 view） | confirmed `[亲自验证]` |
| 覆盖率 Stmts/Branch/Funcs/Lines | 87.50 / 80.59 / 90.24 / 87.50 | All files 87.5 / 80.59 / 90.24 / 87.5；`sidebar-model.ts` 100/97.62/100/100；`ObsidianT3CodeView.ts` 82.28/75.11/85.84/82.28；per-file 100% 阈值通过 | confirmed `[亲自验证]` |
| `main.js` | 284,566 B | `npm run build` exit 0；`verify-bundle` exit 0：`OK: main.js 284566 bytes (< 294912), obsidian external, version 0.3.2.`；余量 10,346 B（3.51%） | confirmed `[亲自验证]` |
| `styles.css` | 54,356 B | `Get-Item` 54,356 B；仅 `:428` 一行改动（较基线 54,298 B +58 B） | confirmed `[亲自验证]` |
| 其他门禁 | — | `typecheck`/`lint`/`lint:obsidian` 均 exit 0；`lint:obsidian` 0 error / 1 既有 warning `src/settings-tab.ts:6:14`；build 后 `git status` 仅预期 8 文件 | confirmed `[亲自验证]` |
| 与报告 58 估算 | 预计 JS +0.4–1 KB、可 0 CSS | 实际 JS +1,765 B、CSS +58 B | 估算偏低（观察项，不影响门禁）`[亲自验证]` |

## 5. 必需修复与建议

**必需（P1，文档措辞，提交/发布前改）**
1. `README.md:206`、`README.zh-CN.md:206`：把 “connection or configuration error / 连接或配置错误” 收窄为配置类错误（及仅 CLI 模式的重叠 Vault 警告）；不要写死 “next to 重试 / 在重试旁”，改为「打开设置（有重试时并列显示）」；自动重连改为 “saving a changed backend setting (CLI path, project path, project ID, server URL, or backend mode) reconnects automatically”，英中同步。
2. `CHANGELOG.md:12`：去掉 “next to Retry” 的普遍化（ready-state 配置错误与 CLI-only Vault 横幅无可见 Retry）；保留已核实的 “CLI-only … instead of a no-op Retry”；自动重连限定为“changed backend setting”。

**建议（P2，非阻断）**
3. 测试保真：将 `tests/sidebar-model.test.ts:581` 换成真实 `ObsidianT3CodeView.ts:4633` 文案；把 `backend-manager.ts:351` 真实文案加入 `NON_CONFIGURATION_MESSAGES`；`:588` 标题 “all 8 pattern groups” 改为 7 组（或按产品决定补回 C* 规则）；补一条 ready-state 配置错误视图用例（设置可见、Retry 隐藏）。
4. G1/G2：决定是否让 `permissionsChanged()`/`modelsChanged()` 清理 `actionError`（必要时 `!ready` 时 `check()`），并用测试固化「无变化保存不重连」；若本轮不做，在 CHANGELOG 或后续 backlog 记录边界。
5. 更新报告 58 的包体估算（实际 +1,765 B JS / +58 B CSS），避免下一轮沿用偏低预算。

## 关键要点

- BL-004 分类器与视图接线按本轮任务要求工作：49 条配置文案全部 true、106 条排除文案全部 false；配置类、fallback-cli、CLI-only 重叠 Vault、fallback-cli 重叠均符合预期，默认 Vault 阻断不变。
- 视图层按钮顺序、hidden 切换、`openPluginSettings` 调用顺序与 `t-three-codian`、title、未禁用状态均经源码 + 72 定向测试 + 491 全量测试确认，11 处旧首按钮选择器兼容。
- 文档有两处过度概括：README/CHANGELOG 的 “connection or configuration error” 与 “next to Retry” 不适用于瞬态连接错误、ready-state 配置错误（无 Retry）和 CLI-only Vault 横幅（Retry 隐藏）；“saving corrected backend settings reconnects automatically” 仅对 5 个后端字段的实际变化成立。
- 门禁数字全部属实（40/491、87.50/80.59/90.24/87.50、`main.js` 284,566 B、`styles.css` 54,356 B；typecheck/lint/lint:obsidian 通过）；实际包体增量 +1,765 B 高于报告 58 估算但仍余 10,346 B。
- 低风险缺口：测试用混合文案替代真实 4633 文案、缺 BM:351 样例、标题 8 组 vs 7 正则、自动重连用例绕过 `updateSettings`；报告 53 G1（safety/model 保存不清 `actionError`）仍未处理。

## 建议 Backlog（7 项评分：U/I/E/F/D/M/R；Priority = U×I×E×F/(D+M+R)）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 理由（一行） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004-FU1 | 修正 README EN/ZH + CHANGELOG 对连接错误/「重试旁」/自动重连的过度概括 | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 公开文档与代码不一致，措辞修正成本极低且直接关系用户预期 |
| BL-004-FU2 | 测试保真：真实 4633/BM:351 文案、ready-state 视图用例、标题 7 组 | 3 | 2 | 0.9 | 4 | 1 | 1 | 1 | **7.20** | 固化分类边界，防止新增文案或重构回归 |
| BL-004-FU3 | 处理 G1/G2：safety/model 保存清 `actionError`、无变化保存是否重检 | 4 | 3 | 0.9 | 4 | 2 | 2 | 2 | **7.20** | 闭合「打开设置→保存→恢复」链路，避免横幅残留与文档边界模糊 |
| BL-004-FU4 | 隔离 Obsidian 实测：设置深链跳转 + 240px 三按钮换行布局 | 3 | 2 | 0.8 | 4 | 2 | 1 | 1 | **4.80** | 目前仅 fake DOM/asar 验证，真实渲染与跳转仍是验证缺口 |

## 待验证问题

1. `backend-manager.ts:172`（`VaultSecurityError`：项目 ID 指向当前知识库目录但与项目目录不一致）被分类为配置类并显示「打开设置」；报告 57 §7 要求安全评审确认，本轮未见明确结论，需确认或排除。
2. C* `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。` 被有意排除（报告 57 建议作为第 8 组纳入）；产品是否最终确认不显示设置？
3. `hasUncertainDispatch` + `!ready` 配置类错误的优先级边界：`!ready` 分支（`sidebar-model.ts:430-438`）先于 uncertain 分支（`:439-445`），若存在陈旧 `uncertainCommandId` 会显示设置；正常流程 `UncertainWriteError` 置 `actionError=undefined` 且保持 `ready=true`（`ObsidianT3CodeView.ts:4265-4270`），推测不可达，需测试确认。
4. 真实 Obsidian 1.15.1 隔离 Vault 中 `app.setting.open()` + `openTabById('t-three-codian')` 的实际跳转、以及 240px 窄栏三按钮换行/焦点顺序未实测（报告 53 仅以 asar 核实 API；报告 65 标注视觉缺口）。
5. G1/G2 产品决策：`allowVaultNonApproval`/模型保存是否应清 `actionError` 并重检，或仅在文档中说明边界？

---

## 复核补记（修复后二次核查，2026-12-20）

- 触发：协调者通知 Round 8 修复已应用。方法：`git diff` 全量重读；`node --experimental-strip-types` 重跑探针（47 条应为 true、72 条应为 false，0 偏差）；`npx vitest run tests/sidebar-model.test.ts tests/sidebar-view.test.ts tests/onboarding-surface.test.ts`（3 文件 / 108 用例）；PowerShell 7 重跑 `test:coverage`、`build`、`verify-bundle`、`typecheck`、`lint`、`lint:obsidian`。工作区仍仅 8 个预期修改文件 + 未跟踪报告 `[亲自验证]`。
- 说明：报告 60/62/63 写于本轮修复前，仍引用 491 用例 / `main.js` 284,566 B / `styles.css` 54,356 B 与旧措辞；最终数字以本补记实测为准。

### A1 已核实修复

| 声明 | 结论 | 证据 |
| --- | --- | --- |
| 分类器 negative-first：`不支持 Orchestrator 协议 v2`、`版本与运行时文件不匹配` | confirmed | `sidebar-model.ts:82-88`（`:86` 先返回 false）；探针：协议 v2/版本不匹配单独及与 CLI 路径拼接均 false；`tests/sidebar-model.test.ts:592-595,615-626` `[源码确认 + 亲自验证]` |
| `仅允许连接本机回环地址…` 已移除（返回 false） | confirmed | `sidebar-model.ts:66-79` 不再含该短语；探针 false；`tests/sidebar-model.test.ts:591` `[源码确认 + 亲自验证]`。该文案仅由 `discovery.ts:46,258` 对 `server-runtime.json` 的 origin 抛出，不属插件设置可修复项 `[源码确认]`。 |
| 组合错误：service-not-found+CLI-path 为 true；protocol/version+CLI-path 为 false | confirmed | `tests/sidebar-model.test.ts:579,594-595`；探针 `showSettings:true/false` 一致 `[亲自验证]` |
| 源码字面量正例：`.cmd` 变体、配对链接、settings-tab RPC 地址 | confirmed | `tests/sidebar-model.test.ts:548,556-562,568-577`；对应 `settings-tab.ts:67`、`remote.ts:100-135`、`discovery.ts:111-183`；探针 47/47 true `[源码确认 + 亲自验证]` |
| 安全/网络负例补充 | confirmed | `tests/sidebar-model.test.ts:591,598-602,605-610`（loopback、远程超时/证书/DNS/连接、真实 view:4633 与 BM:351、vault-guard）；探针 72/72 false；此前测试保真缺口（混合串、缺 BM:351、标题 8 组）已关闭（标题现为 “all 7 anchored regexes”，`:615`）`[源码确认 + 亲自验证]` |
| 视图 `mod-cta` / `aria-label` / title | confirmed | `ObsidianT3CodeView.ts:779-784`（`mod-cta` `:781`、`aria-label="打开设置：T3-Codian 插件设置"` `:782`、title `:783`）；测试 `tests/sidebar-view.test.ts:3702-3704` `[源码确认 + 亲自验证]` |
| 样式 tone 仅边框 + 正文 normal 色 | confirmed | `styles.css:425-427`：tone 只设 `border-color`，`.t3c-banner-text` 设 `color: var(--text-normal)`；无测试断言颜色（视觉/读屏未实测）`[源码确认]` |
| 新增 fallback-CLI 配置原因视图测试 | confirmed | `tests/sidebar-view.test.ts:3783-3815`：mock RPC 抛 `T3 服务地址不是有效的 URL。` → warning `CLI 降级模式：…`，重试可见 + 设置可见可点；`sidebar-view` 51 用例通过 `[源码确认 + 亲自验证]` |
| README EN/ZH:206、row 254、CHANGELOG:12 新措辞 | confirmed（无阻断性过度声称） | 新措辞与代码一致：仅配置可修复错误显示设置（有重试时并列）；瞬态连接错误仅重试；CLI-only 重叠横幅仅设置（无重试）；保存**已改动的后端设置**自动重连（`main.ts:74-78,96-98`）；tone 由边框表达（`styles.css:425-427`）`[文档描述 + 源码确认]` |

### A2 门禁复测（PowerShell 7）

| 指标 | 通知值 | 实测 | 结论 |
| --- | --- | --- | --- |
| 测试文件/用例 | 40 / 492 | 40 files / 492 passed；定向 3 文件 108（onboarding 35、sidebar-model 22、sidebar-view 51） | confirmed `[亲自验证]` |
| 覆盖率 | 87.51 / 80.60 / 90.24 / 87.51 | All files 87.51 / 80.6 / 90.24 / 87.51；`sidebar-model.ts` 100/97.64/100/100；`ObsidianT3CodeView.ts` 82.28/75.11/85.84/82.28 | confirmed `[亲自验证]` |
| `main.js` | 284,743 B；余量 10,169 B / 3.45% | build/verify-bundle exit 0：`OK: main.js 284743 bytes (< 294912), obsidian external, version 0.3.2.`；294,912−284,743=10,169（3.45%）；较 HEAD 282,801 +1,942 B | confirmed `[亲自验证]` |
| `styles.css` | 54,329 B | 54,329 B（HEAD 54,298 → +31 B） | confirmed `[亲自验证]` |
| 其他门禁 | typecheck 0；lint 0；lint:obsidian 0 err/1 warn | 全部 exit 0；warning 仍为既有 `src/settings-tab.ts:6:14`；`git diff --check` 无输出 | confirmed `[亲自验证]` |
| README/onboarding | 289/289 行、26 标题、表 10/8；onboarding 35 | `wc -l` 289/289；标题 26（1/13/12）；配置 10 行 / 排障 8 行；onboarding 35/35 | confirmed `[亲自验证]` |

### A3 残余观察（不阻断）
- **非瞬态非配置连接错误**（协议 v2/版本不匹配、service not found、loopback）同样仅保留「重试」；README/CHANGELOG 的 “transient connection errors keep 重试 only” 为真但非穷尽，可改为 “non-configuration connection errors” 更精确 `[源码确认 + 亲自验证]`。
- **fallback-CLI 重叠 Vault 横幅**（auto 模式、active CLI、新会话）同时显示「重试 + 打开设置」（`ObsidianT3CodeView.ts:4630`、`sidebar-model.ts:466-467`）；README 只点名 CLI-only 重叠横幅，属遗漏而非错误 `[源码确认]`。
- **组合串边界**：协议/版本不匹配 + CLI 路径错误按 negative-first 不显示设置（根因是升级 T3 Code）；文档未承诺组合串行为，建议在排障或后续说明中记录 `[源码确认 + 亲自验证]`。
- **仍未关闭**：报告 53 G1（`permissionsChanged`/`modelsChanged` 不清 `actionError`）、G2（无变化保存不重连）、自动重连视图用例仍直接调 `backendChanged()`（`tests/sidebar-view.test.ts:3712-3716`）、真实 Obsidian 隔离 Vault 的深链跳转与 240px 布局未实测；报告 61 的 BM:172 安全评审、C* 排除、uncertain+`!ready` 边界仍待确认 `[源码确认]`。

### 关键要点（复核后）

- 分类器修复已核实：negative-first 覆盖协议/版本组合串，loopback 退出配置类，源码字面量正例与安全/网络负例补齐；探针 47 true / 72 false 零偏差，此前测试保真缺口全部关闭。
- 视图与样式修复已核实：`mod-cta`、`aria-label`、tone 仅边框 + 正文 normal 色、fallback-CLI 配置原因视图用例（51 用例）；按钮顺序/隐藏/点击行为未回归。
- 文档三处（README EN/ZH:206、row 254、CHANGELOG:12）已与代码对齐，无阻断性过度声称；仅有“transient”未穷尽与 fallback-CLI 重叠横幅未点名的轻微不完整。
- 所有门禁数字属实：40/492、87.51/80.60/90.24/87.51、`main.js` 284,743 B（余量 10,169 B / 3.45%）、`styles.css` 54,329 B；typecheck/lint/lint:obsidian 通过；README 289/289、26 标题、表 10/8、onboarding 35。
- 报告 60/62/63 为修复前快照（491/284,566/54,356），最终记录应引用本补记或更新后的门禁输出。

### 建议 Backlog（更新状态）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 理由（一行） |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004-FU3 | 处理 G1/G2：safety/model 保存清 `actionError`、无变化保存是否重检 | 4 | 3 | 0.9 | 4 | 2 | 2 | 2 | **7.20** | 仍开放；闭合「打开设置→保存→恢复」链路，避免横幅残留 |
| BL-004-FU4 | 隔离 Obsidian 实测：设置深链跳转 + 240px 三按钮换行布局 | 3 | 2 | 0.8 | 4 | 2 | 1 | 1 | **4.80** | 仍开放；仅 fake DOM/asar 验证，真实渲染与跳转未测 |
| BL-004-FU5 | 文档微调：non-configuration 连接错误措辞 + fallback-CLI 重叠横幅说明 | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 消除 A3 两处轻微不完整，成本极低 |
| BL-004-FU6 | 组合串边界说明/测试：协议/版本 + CLI 路径 negative-first 的产品预期 | 2 | 2 | 0.85 | 4 | 1 | 1 | 1 | **4.53** | 防止后续把 negative-first 误当回归或遗漏真实修复路径 |

（原 BL-004-FU1 文档措辞、BL-004-FU2 测试保真已关闭。）

### 待验证问题（复核后）

1. 报告 61 原问题仍有效：BM:172 `VaultSecurityError` 是否允许触发「打开设置」（安全评审）；C* service-not-found 是否最终排除；uncertain+`!ready` 优先级边界；真实 Obsidian 隔离 Vault 深链/240px 布局。
2. 组合串 `协议/版本不匹配 + CLI 路径错误` 按 negative-first 不显示设置：产品是否接受“升级优先、设置入口暂不出现”？若需同时提示 CLI 路径，需要改为分段判定或调整文案。
3. `仅允许连接本机回环地址…` 退出配置类后，使用自定义 `T3 服务地址` 覆盖该场景的用户将只看到「重试」；需确认文档/排障是否应给出设置指引。
4. 样式改为 tone 仅边框 + 正文 normal 色后，外链 `在 T3 Code 中打开 ↗` 是否不再继承 tone 颜色（现可能为默认链接色）未实测，需在真实主题下确认对比度/视觉层级 `[推测]`。
