# 63 · Round 8 文档核对：README EN/ZH 对称性、后端重连声明与 CHANGELOG 条目（BL-004）

- 日期：2026-12-20；分支：`feat/autonomous-dev`（HEAD `6212f80`，工作区含未提交改动）；核对范围：`git diff -- README.md README.zh-CN.md CHANGELOG.md` 与重连声明对应的源码链路。
- 边界：只读核对，未改产品文件/配置，未 commit/push；仅写本报告。
- 证据等级：`[亲自验证]`＝本轮运行命令/脚本核实；`[源码确认]`＝直接读到当前工作区文件行号；`[测试源码确认]`＝读到测试断言但本轮未运行该测试文件；`[文档描述]`＝既有报告记述；`[推测]`＝需真机/后续验证。

## 1. 结论摘要（TL;DR）

- **结构全部通过**：两版 README 各 289 行（`wc -l`），26 个标题（1/13/12）序列一致，4 个代码块逐字节相同，配置表 10 行 / 排障表 8 行；14 个相对链接、7 个页内锚点全部可解析；禁用字符串在两版 README 中均未出现；`git diff` 在 EN/ZH 各只改 Configuration 引入段 1 行（`README.md:206`、`README.zh-CN.md:206`），含义对齐。
- **测试通过**：`npx vitest run tests/onboarding-surface.test.ts` → **35/35 passed** `[亲自验证]`；`git diff --check` 无输出，三文件均 LF、以换行结尾。
- **重连声明属实**：`src/main.ts:74-78,96-98` 把 `cliPath/projectPath/projectId/serverUrl/backendPreference` 定义为后端字段，变化即调 `view.backendChanged()` → `resetForBackend()` → `check()` → `manager.connect()`；README「saving corrected backend settings reconnects automatically」与配置表的后端字段吻合，**不算过度声明**；`allowVaultNonApproval`/模型字段不重连，但不属于 "backend settings"。
- **CHANGELOG 条目基本准确**：4 个示例（项目 ID、CLI 路径、服务地址、配对）均命中真实分类正则；仅 CLI 模式重叠 Vault 新会话横幅确实显示「打开设置」并隐藏空操作「重试」；无「已桌面/UI 验证」字样；位于 `[Unreleased] → ### Added` 正确；版本号未动（manifest/package `0.3.2`，`versions.json` 未变）。
- **建议 1 处低风险措辞修正（非阻塞）**：README EN/ZH 的 "connection or configuration error / 连接或配置错误" 范围过宽——纯连接错误（T3 Code 未运行、协议 v2 过旧、RPC 超时）只给「重试」不给「打开设置」；且 `ready=true` 动作错误与仅 CLI 模式重叠横幅里「打开设置」并不与「重试」并排。建议收窄为配置错误并加「或单独显示」（见 §5）。

## 2. 工作区 diff 与结构核对

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| diff 范围 | `CHANGELOG.md +1`（新条目在 `:12`，`### Added` 末条）；`README.md`、`README.zh-CN.md` 各 1 行替换（`:206` Configuration 引入段） | `git diff` `[亲自验证]` |
| 行数 | 两版均 289 行（`wc -l`；文件以换行结尾，按 `\r?\n` 拆分为 290 个元素属正常）；HEAD 同为 289 | `wc -l`、`git show HEAD:README.md \| wc -l` `[亲自验证]` |
| 标题 | 26 个，序列相同：h1×1、h2×13、h3×12 | 脚本 + `tests/onboarding-surface.test.ts:323-331` `[亲自验证]` |
| 代码块 | 4 个（共 8 个围栏行），EN/ZH 逐字节相同 | 脚本 + 测试 `:333-338` `[亲自验证]` |
| 表格行数 | Configuration/配置 10 行、Troubleshooting/常见问题 8 行（两版一致） | 脚本 + 测试 `:340-345` `[亲自验证]` |
| 相对链接 | 每版 14 个，全部存在；CHANGELOG 3 个相对链接也全部存在 | 脚本 + 测试 `:90-101` `[亲自验证]` |
| 锚点 | EN 7 个、ZH 7 个全部解析；EN `#privacy--security` 符合 GitHub slug 规则（`&` 去除后两空格→两连字符） | 按 GitHub slug 规则重跑脚本 `[亲自验证]` |
| 禁用字符串 | 两版 README 均无 `3425`/`3773`/`not listed`/`尚未上架`/`未上架`/`file:///`/`E:\Documents` | 脚本 + 测试 `:380-397` `[亲自验证]` |
| 禁用字符串（CHANGELOG） | `:16` 出现 `` `3425` ``、`:17` 出现 `` `file:///` ``，均为描述历史改动的正常行文，测试只对 README 断言禁用串，**非违规** | `[亲自验证]` |
| 新增句 EN/ZH 对齐 | EN「When a connection or configuration error needs attention, … offers **打开设置** (*Open settings*) next to **重试** (*Retry*); saving corrected backend settings reconnects automatically.」↔ ZH「遇到连接或配置错误时，侧栏横幅会在 **重试** 旁提供 **打开设置**；保存修正后的后端设置后会自动重新连接。」含义一一对应 | `README.md:206` / `README.zh-CN.md:206` `[亲自验证]` |
| 空白/换行 | `git diff --check` 无输出；三文件均 LF、末尾有换行 | `[亲自验证]` |

## 3. 事实声明核对

### 3.1 「saving corrected backend settings reconnects automatically」

| 保存字段 | 是否触发重连 | 代码链路 | 证据 |
| --- | --- | --- | --- |
| `cliPath`、`projectPath`、`projectId`、`serverUrl`、`backendPreference` | **是** | `src/main.ts:74-78` 严格比较 → `:96-98` `view.backendChanged()` → `ObsidianT3CodeView.ts:1428-1433` → `resetForBackend` `:1435-1508`（`:1437` `ready=false`、`:1507` `void this.check()`）→ `check()` `:2955-3018` `:2972` `manager.connect(vaultPath, projectPath, projectId)` → `backend-manager.ts:192-226` 用 `getSettings()`（`:200`）读取新 `serverUrl`/`cliPath`/`backendPreference`（RPC 侧 `rpc-backend.ts:810-811`） | `[源码确认]` |
| 仅 `allowVaultNonApproval` | 否 | `main.ts:81,96-101` → `view.permissionsChanged()`（`ObsidianT3CodeView.ts:502-512`）→ `refreshControls()` `:4750-4760`；CLI 重叠新会话横幅因 `cliVaultNewSessionBlocked`（`:4476-4481`）变 false 而隐藏 | `[源码确认]` |
| 仅 `provider`/`model`/`modelPresets` | 否 | `main.ts:79-80,96-101` → `view.modelsChanged()`（`ObsidianT3CodeView.ts:1510-1521`） | `[源码确认]` |
| 无字段实际变化（空保存/仅归一化差异） | 否 | `changedBackend/changedModels/changedSafety` 均为严格不等；不通知视图（同 `53-r8-settings-save-flow.md` G2） | `[源码确认]` |

- 判定：README/CHANGELOG 用词 **"backend settings" / 「后端设置」** 正好对应 5 个后端字段，与配置表中的后端连接类设置一致；"corrected" 隐含确有改动，覆盖 G2 边界。**可接受，无需修改。**
- 可选收紧（非必须）：改为列举「连接设置（服务地址、CLI 路径、项目目录或 ID、连接模式）」，可消除把「默认模型/Provider」误读为后端设置的歧义，但会拉长句子且需同步 ZH。
- 残余边界（不属文档问题，见 Backlog）：G1 `changedSafety`/`changedModels` 保存不清 `actionError`；G3 保存与在途连接竞态（报告 53）；视图不可见时 `backendChanged()` 直接返回（`ObsidianT3CodeView.ts:1429`），下次 `onOpen` 才重连（`:476-477`）；配对错误保存后端字段后仍会重连并再次提示配对，需点「配对连接」（`settings-tab.ts:97-136`）才真正连上——句子只说「reconnects automatically」，未声称保存即可完成配对。

### 3.2 「配置/连接错误横幅提供打开设置」

- 显示「打开设置」的分支（`sidebar-model.ts`）：`!ready` 错误且命中 `isConfigurationErrorMessage`（`:430-438`，保留重试）；`ready` 动作错误命中（`:446-453`，**无重试**）；`threadError` 命中（`:454-461`）；`blocksVaultSend` 且视图传 `blocksVaultNeedsSettings`（`:462-470`；仅 CLI 模式 `blocksVaultRetry=false` → 无重试）；`fallback-cli` 原因命中（`:487-494`）。分类正则见 `:66-85`。 `[源码确认]`
- 视图接线：`refreshBanner()` `ObsidianT3CodeView.ts:4604-4650`（`:4640` `bannerSettingsBtn.hidden = !banner?.showSettings`；`:4630` `blocksVaultRetry: !cliOnlyMode`）；按钮创建 `:779-782`，`openPluginSettings()` `:1606-1613`（先 `open()` 再 `openTabById(manifest.id)`，`id = t-three-codian`）。 `[源码确认]`
- **不显示「打开设置」的连接错误反例**（README 现句「connection or configuration error」覆盖过宽）：`未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。`、`本地 T3 Code 服务不支持 Orchestrator 协议 v2。`、`连接超时`、`RPC 离线`、`本地 T3 Code 未连接。`——均为「仅重试」；`tests/sidebar-model.test.ts:556-575` 的 `NON_CONFIGURATION_MESSAGES` 明确断言这些返回 false，`:3720` view 测试断言非配置横幅隐藏设置按钮。 `[源码确认]`/`[测试源码确认]`
- 「next to Retry」并非所有场景成立：`ready=true` 配置类动作错误（如发送时 `请输入 T3 项目绝对路径。` 经 `ensureVaultAccessDisclosure` → `setActionError`，`ObsidianT3CodeView.ts:4287-4292`）走 `:446-453` 无重试；仅 CLI 模式重叠 Vault 新会话横幅重试被隐藏（`:4630`；测试 `tests/sidebar-view.test.ts:3745`）。 `[源码确认]`/`[测试源码确认]`

### 3.3 CHANGELOG `[Unreleased]` 条目（`CHANGELOG.md:12`）

| 子句 | 判定 | 证据 |
| --- | --- | --- |
| "configuration-class errors … (missing T3 project ID, CLI path, server URL, or pairing requirement)" | 准确：四例分别命中 `请在插件设置绑定.*项目 ID`、`请检查插件设置中的 CLI 路径`、`T3 服务地址不是有效的 URL`、`需要一次性配对码授权` | `sidebar-model.ts:66-85`；`tests/sidebar-model.test.ts:529-545` `[源码确认]` |
| "now show an 打开设置 button next to Retry" | 对列出的四例准确（均为 `showRetry: true` + `showSettings: true`）；泛化到全部配置类时略有出入：`ready=true` 配置动作错误单独显示设置（`:446-453`） | `[源码确认]` |
| "CLI-only overlapping-vault banners show the settings action instead of a no-op Retry" | 对新会话横幅准确（`cliVaultBlock` 要求 `!tab.thread && activeMode==='cli'`，`ObsidianT3CodeView.ts:4615` → `blocksVaultRetry:false`、`blocksVaultNeedsSettings:true`，`:4629-4630`；旧逻辑 `connectionPhase==='fallback-cli'` 必为真故重试确为空操作 `backend-manager.ts:203-211,236`；测试 `tests/sidebar-view.test.ts:3745`） | `[源码确认]`/`[测试源码确认]` |
| 同上——边界 | **已有非审批 CLI 会话 + 重叠 Vault + 仅 CLI 模式**（如快照恢复或 T3 项目默认权限非审批）：`tab.thread` 存在 → `cliVaultBlock=false`（`:4615`）→ 走默认文案分支，`blocksVaultRetry` 未传、`connectionPhase==='fallback-cli'` → 仍显示空操作「重试」且无设置按钮（`threadBlocksSending` `:4483-4493`，`cliVaultNewSessionBlocked` `:4476-4481`；`sidebar-model.ts:462-470`） | `[源码确认]`（未运行该边界用例 `[推测]` 可达） |
| "Saving corrected backend settings reconnects automatically." | 准确（见 §3.1） | `[源码确认]` |
| 无桌面/UI 验证声明 | 通读新条目与 README 新句，无 verified/实测/已验证 字样 | `[亲自验证]` |
| 分区与版本 | `[Unreleased]` → `### Added` 正确（新增能力）；manifest/package `0.3.2`、`versions.json` 未动 | `[亲自验证]` |

## 4. 本轮实跑命令

- `npx vitest run tests/onboarding-surface.test.ts` → `Test Files 1 passed (1)`、`Tests 35 passed (35)` `[亲自验证]`。该文件覆盖：活跃文档无 `file:///`/盘符/家目录路径（`:40`）、相对链接存在（`:90-101`）、README 对称性（`:319-398`）、CHANGELOG `[Unreleased]` 必含串（`:400-416`）。
- 结构/链接/锚点/禁用串/表格行数/行尾由本轮 Node 一次性脚本核对（结果见 §2） `[亲自验证]`。
- 未运行：`tests/sidebar-model.test.ts`、`tests/sidebar-view.test.ts`、全量门禁（由 QA 子 Agent 负责）；未启动 Obsidian。

## 5. 建议的文案修正（低风险、非阻塞）

1. **README EN/ZH 第 206 行（建议改，保持两版同行）**
   - EN：`When a configuration error needs attention (for example a missing **T3 项目 ID**, **T3 CLI 路径**, or **T3 服务地址**), the sidebar banner offers **打开设置** (*Open settings*) next to **重试** (*Retry*), or on its own when retrying would not help; saving corrected backend settings reconnects automatically.`
   - ZH：`遇到配置错误时（例如缺少 **T3 项目 ID**、**T3 CLI 路径** 或 **T3 服务地址**），侧栏横幅会在 **重试** 旁提供 **打开设置**（重试无济于事时则单独显示）；保存修正后的后端设置后会自动重新连接。`
   - 理由：去掉不成立的 "connection"；覆盖无重试场景；示例与 CHANGELOG、分类器一致。改后仍为单行、不改标题/表格/代码块，不影响对称性测试。
2. **CHANGELOG 第 12 行（可选微调）**：`button next to Retry` → `button next to Retry (or on its own when Retry is hidden)`；`CLI-only overlapping-vault banners` → `new-session banners for an overlapping vault in CLI-only mode`。理由：见 §3.3 两处边界。不改也不构成阻塞。
3. **Troubleshooting 第 254/258 行（可选，既有文本）**：`Then click 重试 (Retry) in the banner` 与「保存后自动重连」略重复，可保留（修复失败时仍需重试），不改无碍。

## 关键要点

- 工作区文档改动干净、对称性与链接/禁用串检查全部通过；`onboarding-surface` 35/35 通过；未动版本号。
- 重连声明属实且与源码 5 个后端字段精确对应；模型/高风险开关不重连不构成过度声明。
- 唯一建议修正：README EN/ZH 的「连接或配置错误」应收窄为「配置错误」，并说明设置按钮可能单独显示；CHANGELOG 可顺手收窄「next to Retry」与「CLI-only overlapping-vault banners」。
- 仅 CLI 模式 + 已有非审批线程 + 重叠 Vault 的旧横幅仍是空操作重试且无设置入口（源码边界，非本轮引入）。
- 未做真机 Obsidian 验证，文档也未作此声明，两者一致。

## 建议 Backlog（U×I×E×F/(D+M+R)）

| 项 | 内容 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R8-DOC-FU1 | README EN/ZH 第 206 行与 CHANGELOG 第 12 行措辞收窄（本报告 §5） | 3 | 2 | 0.95 | 4 | 1 | 1 | 1 | **7.60** | 一行改两版 + 同步测试，消除对「连接错误」与「重试并排」的误述 |
| R8-SAVE-FU1（承 53 报告） | `changedSafety`/`changedModels` 保存后清理 `actionError`（`!ready` 时轻量 `check()`），消除 G1 横幅残留 | 3 | 3 | 0.9 | 4 | 1 | 1 | 1 | **10.80** | 高风险开关/模型修复路径保存后横幅可能仍残留，改动小、可单测 |
| R8-BANNER-FU2 | 仅 CLI 模式 + 已有非审批线程 + 重叠 Vault 横幅：隐藏空操作重试并给设置入口（或复用通用文案策略） | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 边界场景仍指向空操作重试；需先确认是否应引导高风险开关，避免与 54 报告安全取舍冲突 |
| R8-DOC-FU2 | Troubleshooting 254 行「保存后点击重试」与新自动重连行为对齐（可选） | 2 | 1 | 0.95 | 4 | 1 | 0.5 | 0.5 | **3.80** | 纯文案微调，收益有限 |

## 待验证问题

1. 隔离 Obsidian（1.15.1 + 测试库）真机上：配置错误横幅点「打开设置」→ 修改字段 → 保存后横幅是否在设置弹窗仍打开时自动消失；`minAppVersion 1.7.2` 下 `app.setting.openTabById` 是否存在（本报告与 53 报告均未实机验证；文档未声称已验证）。
2. 仅 CLI 模式 + 已有非审批线程 + 重叠 Vault 的场景是否可由真实快照/项目默认权限复现（`[推测]` 可达），以决定 CHANGELOG 措辞收窄还是补代码。
3. 报告 53 的 G1（`actionError` 残留）与 G3（保存与在途连接竞态）是否在真机/测试中可稳定复现。
