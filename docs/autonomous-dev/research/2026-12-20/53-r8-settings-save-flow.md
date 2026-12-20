# 53 · Round 8 设置保存链路追踪：横幅「打开设置」→ 保存设置 → 侧栏是否自动恢复（BL-004）

- 日期：2026-12-20；分支：`feat/autonomous-dev`（HEAD `6212f80`）；对应 `docs/autonomous-dev/BACKLOG.md:26`（BL-004，`05-ux-accessibility-audit.md` F2/B1），视图层横幅设计见同轮 `52-r8-view-banner-audit.md`。
- 范围：`src/settings-tab.ts`、`src/main.ts`、`src/settings.ts`、`src/ui/ObsidianT3CodeView.ts`、`src/ui/sidebar-model.ts`、`src/t3/backend-manager.ts`、`src/t3/rpc-backend.ts`、`src/t3/remote.ts`、`tests/settings-tab.test.ts`、`tests/smoke.test.ts`、`tests/sidebar-view.test.ts`、`tests/__mocks__/obsidian.ts`、`node_modules/obsidian/obsidian.d.ts`、本机 Obsidian 1.15.1 安装包 `resources/obsidian.asar`。
- 方法：只读源码/测试/类型声明 + 读取本机 Obsidian 1.15.1 应用包片段；**未启动 Obsidian、未运行测试、未改源码**（仅本报告）。证据等级：`[亲自验证]`＝本机命令/包内字符串核实；`[源码确认]`＝读到具体文件行号；`[文档描述]`＝官方类型/文档；`[推测]`＝需运行验证。

## 1. 结论（TL;DR）

- **对 5 个后端字段（`cliPath`/`projectPath`/`projectId`/`serverUrl`/`backendPreference`）任一有实际变化时：保存后侧栏自动重连并刷新横幅，无需点「重试」**——`updateSettings` 调 `view.backendChanged()`（`src/main.ts:74-78,96-98` `[源码确认]`）→ `resetForBackend()` 末尾 `void this.check()`（`ObsidianT3CodeView.ts:1423-1428,1502`）→ `manager.connect()`（`:2967`）成功/失败后 `refreshControls()→refreshBanner()` 自动隐藏或更新横幅（`:4599-4642`；`sidebar-model.ts:401-407,453-460` `[源码确认]`）。
- **仅改 `allowVaultNonApproval`**：走 `permissionsChanged()`（`main.ts:81,100`；`ObsidianT3CodeView.ts:502-511`），**不重连**；由 `blocksVaultSend` 派生的横幅（如 CLI 重叠 Vault 提示）会经 `refreshControls()` 立即隐藏（`sidebar-model.ts:429-436` `[源码确认]`），但 **`actionError` 不会被清理**（见 G1）。
- **仅改 `provider`/`model`/`modelPresets`**：走 `modelsChanged()`（`:1505-1516`），**不重连、不清 `actionError`**（见 G1）。
- **保存了但没有字段实际变化**（含仅空白/尾斜杠归一化后相同）：不通知视图、不重连，需点「重试」（见 G2）。
- 校验：设置页只校验 `serverUrl`（`settings-tab.ts:65-68`）；`projectId`/`projectPath`/`cliPath` 不做保存前校验，错误在保存后由 `check()` 抛到横幅；失败时 `updateSettings` 不执行、旧设置不变（`settings-tab.ts:82-85` `[源码确认]`）。

## 2. 保存链路逐步

1. **打开设置**：`openPluginSettings()`（`ObsidianT3CodeView.ts:1601-1608`）先 `closePopovers(false)`，再 `app.setting.open()` + `app.setting.openTabById(plugin.manifest.id)`；既有 3 处入口复用（`:2470,2587,2760`）。`addSettingTab(new SettingsTab(this.app, this))` 注册于 `main.ts:161`；`manifest.id = "t-three-codian"`（`manifest.json:2`）。
   - `[亲自验证]` 本机 Obsidian **1.15.1**（PowerShell `VersionInfo.FileVersion`）包内：`PluginSettingTab` 构造为 `this.name=e.manifest.name,this.id=e.manifest.id`；`openTabById(e){let i=this.findTabById(e);return i&&this.openTab(i),i}`，`findTabById` 在 `settingTabs`/`pluginTabs` 中按 id 查找；应用内打开插件选项页也用同一模式 `open(); openTabById(id)`。因此 `openTabById('t-three-codian')` 指向的就是本插件设置页。
   - 注意：`app.setting` / `openTabById` **不在公开 `obsidian.d.ts`**（源码用 `as unknown as` 强转 + 可选链，`ObsidianT3CodeView.ts:1603-1607` `[源码确认]`）；将来若缺失只会打开默认/上次页签，不崩溃。minAppVersion `1.7.2` 下是否可用未验证（`[推测]`；3 个既有入口同依赖）。
2. **保存按钮**（`settings-tab.ts:63-86`）：表单控件 `onChange` 只写闭包局部变量（`:31-62`）；点击「保存设置」：
   - 校验：`validateServerOrigin(serverUrl)`（`src/t3/remote.ts:20-39`：合法 origin；远程必须 https；拒绝凭据/路径/查询/片段），以及「远程地址 + `cli` 模式」抛错（`settings-tab.ts:65-68`）。抛错 → `Notice(redactSensitiveText(msg))`（`:82-85`），**不调用 `updateSettings`，设置不变，横幅保持原样**。
   - 通过 → `await plugin.updateSettings({...})`（`:70-80`），成功后 `Notice('T3-Codian 设置已保存。')`（`:81`）。`cliPath` 为空会被 `normalizeSettings` 回退为默认路径（`src/settings.ts:26`），即无法通过留空禁用 CLI。设置页保存后不会自动关闭。
   - 配对按钮是另一条路径：`pairWithCode` 成功后 `this.display()` 重载表单，`view.pairWithCode` 内部已 `check(true)`（`settings-tab.ts:119-125`；`ObsidianT3CodeView.ts:527-563`），不依赖保存按钮。
3. **`updateSettings` diff 与通知**（`src/main.ts:71-106`）：
   - `changedBackend` = `cliPath|projectPath|projectId|serverUrl|backendPreference` 严格不等（`:74-78`）；`changedModels` = `provider|model|modelPresets`（`:79-80`）；`changedSafety` = `allowVaultNonApproval`（`:81`）。
   - 收集所有 `ObsidianT3CodeView` 叶子（`:82-84`）。若 `changedBackend`，先 `view.captureSessionSnapshot()` 存到**旧**项目 key 下（`:86-93`），再 `persistData(settings)`（`:94`）→ 赋 `this.settings = settings`（`:95`）。
   - 通知用 **`else if` 链**：`changedBackend → view.backendChanged()`；否则 `changedModels → view.modelsChanged()`；否则 `changedSafety → view.permissionsChanged()`（`:96-102`）。即一次保存多种变化时只触发优先级最高的一个。
   - `saveData` 失败：不赋值 `this.settings`、不通知视图，异常冒泡到设置页 catch 显示错误 Notice（`:94-105`；`settings-tab.ts:82-85` `[源码确认]`）。
4. **视图重连**（`ObsidianT3CodeView.ts`）：
   - `backendChanged()`：`if (!this.visible) return`（`:1424`）；`visible` 由 `onOpen/onClose` 置位（`:442,484`），侧栏折叠/被设置弹窗遮挡仍为 true；若视图已关闭，下次 `onOpen` 走 `resetForBackend(...)` 也会 `check()`（`:476-477,1502`）。计算 `projectChanged` 后 `resetForBackend(true, projectChanged)`（`:1423-1428`）。
   - `resetForBackend`：`backendRevision++`、`ready=false`、`workspaceValidated=false`、`actionError=undefined`、清缓存/弹层、`abortTab` 所有标签（`:1431-1449`）；`projectChanged` 时清空并恢复新 key 快照，否则原地重置标签（清 `threadId`/`messages` 等，**保留草稿/引用/模型选择**），最后 `void this.check()`（`:1450-1502`）。旧的在途 `check()` 在 `await` 后因 `rev !== backendRevision` 提前返回（`:2963,2968,2997`）。
   - `check()`（`:2950-3013`）：`resolveWorkspacePaths()`（`:2775-2792`）→ cli 模式 projectId 正则校验（`:2964-2966`）→ `manager.connect(vaultPath, projectPath, projectId)`（`:2967`；`backend-manager.ts:192-226`：远端/本地 RPC 优先，本地失败降级 CLI，远端失败不降级 `:213-225`）→ cli 模式 `validateCliProjectBinding`（`:2969-2971,2940-2948`）→ 成功设 `ready=true`、清 `actionError`（`:2972-2975`），失败设 `actionError=redactSensitiveText(...)`（`:2996-3006`），`finally` 到 `refreshControls()`（`:3007-3012`）。
   - `refreshBanner()`（`:4599-4642`）→ `resolveStatusBanner`（`sidebar-model.ts:380-461`）：成功且无阻碍时返回 `null` → `bannerEl.hidden = true`（`:4632`）；auto 模式 RPC 不可达但 CLI 降级成功 → 仍显示 warning「CLI 降级模式：<原因>」（`sidebar-model.ts:453-459`）；仍失败 → 显示新 `actionError`（`:401-407`）。
   - 横幅「重试」= `retryFromBanner()`：处理不确定发送/会话错误分支后 `await this.check()`（`:3015-3088`）；`check()` 入口有 `!force && (tab.checking || submitting || (ready && busy))` 防重入（`:2952`）。
5. **保存后的横幅结果**：修复成功 → 自动隐藏；换成新错误 → 自动显示新错误；auto 模式回落到 CLI → 自动变为「CLI 降级」警告（仍带重试）。全程无需点「重试」。

## 3. 字段 × 保存结果矩阵

| 保存时实际变化的字段 | 触发方法（`main.ts:96-101`） | 保存后是否自动 re-check/重连 | 横幅/侧栏结果 |
| --- | --- | --- | --- |
| `cliPath` / `projectPath` / `projectId` / `serverUrl` / `backendPreference` | `view.backendChanged()` | **是**（`resetForBackend → check → manager.connect`） | 成功隐藏；失败显示新错误；auto 降级显示 CLI 提示 |
| 仅 `allowVaultNonApproval` | `view.permissionsChanged()` | 否（只 `refreshControls` + 权限弹层重绘 `:502-511`） | `blocksVaultSend` 类横幅自动隐藏；`actionError` 类横幅**不消失**（G1） |
| 仅 `provider` / `model` / `modelPresets` | `view.modelsChanged()` | 否（`:1505-1516`） | 连接类横幅保持；`actionError` 不清理（G1） |
| 无有效变化（未改 / 仅空格 / URL 归一化后相同） | 不通知 | 否 | 需点「重试」（G2） |
| 多字段组合（如后端 + 安全开关） | 仅 `backendChanged()`（else-if） | 是 | 正常；但 `models + safety` 组合会跳过 `permissionsChanged`（G4） |

- `changedBackend` 触发的标签重置会中止本标签订阅并清掉 `threadId/messages`（`:1449,1459-1487`），保留草稿/引用；`projectPath/projectId` 改变导致 storage key 变化时，旧项目快照先按旧 key 保存、新 key 恢复（`main.ts:86-93`；`:1450-1458`；`smoke.test.ts:232-263` `[源码确认]`）。验收时不要把它当回归。

## 4. 缺口与风险

- **G1 `changedSafety` / `changedModels` 不清理 `actionError`，横幅在保存后可能残留**（`[源码确认]`）：`send()` 失败时设置 `actionError`，CLI 模式还会置 `ready=false`（`ObsidianT3CodeView.ts:4267-4269`）。典型场景：CLI 降级 + Vault 重叠发送抛 `VaultSecurityError`（`backend-manager.ts:350-352`，文案提示「可在插件设置中开启高风险开关后重试」）。用户点「打开设置」开启高风险保存后，只走 `permissionsChanged()`（`:502-511`），`actionError` 仍在、`ready` 仍为 false → 横幅仍显示旧错误与「重试」（`:4607-4621`；`sidebar-model.ts:401-407`），必须再点一次「重试」。同理 `modelsChanged()` 不清 `actionError`（若 BL-004/后续给模型错误显示「打开设置」，修复后横幅不消失）。普通 CLI-overlap 警告横幅不受影响（`permissionsChanged` 会经 `refreshControls` 重算并隐藏）。
  - 最小建议：`permissionsChanged()`（及 `modelsChanged()`）在设置生效时清 `this.actionError`（若 `!this.ready` 可顺带 `void this.check()`）；或 BL-004 仅对 `!ready`、`fallback-cli`、`blocksVaultNeedsSettings` 三类横幅给按钮（`52` 报告 §1 的方案）并在验收中接受「该错误仍须点重试」的边界。
- **G2 无变化保存不触发重试**（`[源码确认]`）：`changedBackend` 是严格比较（`main.ts:74-78`）。用户在错误横幅点「打开设置」但不改字段直接保存 → 无通知、无重连，只能回去点「重试」。可选：文档/验收写明「修改相关字段并保存会自动重连」；或在 `updateSettings` 内当存在 `!view.isReady()` 时触发轻量 `recheck()`（**不要**直接调 `backendChanged()`，会重置标签）。
- **G3 保存与在途连接并发时可能互相取消**（`[源码确认]` 路径，`[推测]` 结果，未复现）：`resetForBackend` 立即把 `tab.checking` 置 false 并启动新 `check()`（`:1461,1490,1502`），不会等待旧 `check()` 里的 `manager.connect()` 结束；`T3BackendManager` 的连接字段是共享可变状态（`backend-manager.ts:59-64,192-226`）。新 `RpcBackend.connect` 递增 `connectEpoch`（`rpc-backend.ts:790`），旧连接抛「T3 RPC 连接已被取消或替代。」（`:757,762,780,818,829,847`），旧 `manager.connect` catch 里 `rpcBackend.disconnect()`（`backend-manager.ts:217`）又会递增 epoch 取消新连接，随后可能误报该消息或误入 CLI 降级。仅当用户在首次/慢速连接尚未结束时打开设置并保存才触发。建议后续串行化 connect 或给 manager 加代际检查。
- **G4 `else-if` 通知链**（`main.ts:96-101`）：同时改 `provider/model` 与 `allowVaultNonApproval` 时 `permissionsChanged()` 被跳过，关闭高风险开关时不会清 `pendingRuntimeMode`（`:504-508`）。低频小问题。
- **校验/文案缺口**（`[源码确认]`）：`projectId`（空/非法）与 `projectPath`（相对路径/不存在/嵌套重叠）保存前不校验 → 先弹绿色「设置已保存」，随后的自动 `check()` 失败只在横幅显示错误（`settings-tab.ts:63-86`；`ObsidianT3CodeView.ts:2775-2792,2940-2948,2964-2966`）；错误映射：缺/非法 projectId →「请在插件设置绑定当前目录…」；相对/不可访问路径 →「请输入 T3 项目绝对路径。」/「无法访问 T3 项目目录。」；remote+cli → 保存前即被拦截；远端缺 projectId 在发送时由 `rpc-backend.ts:1024-1028` 提示「远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。」（属 `projectId` 变化，修复后自动恢复）。

## 5. 现有测试与缺口

- 已有（读码确认，未运行）：`tests/settings-tab.test.ts:59-73`（切换高风险开关并保存 → `saveData` 调用 + 「T3-Codian 设置已保存。」）；`:104-133`（http 远程/远程+CLI 被拒、https 接受）；`:135-160`（配对后表单重载）；`tests/smoke.test.ts:232-263`（`updateSettings({projectId})` 只调一次 `backendChanged` 并保存旧快照）；`tests/sidebar-view.test.ts:2546-2576`（`backendChanged` 切项目恢复快照）；`:1010-1059`（fallback 横幅点「重试」后隐藏）；`:3070-3090`（`permissionsChanged` 锁定/解锁 UI）。`[源码确认]`
- 缺口：① 无 `openPluginSettings` / `openTabById(manifest.id)` 断言——`setupView` 的 plugin mock 无 `manifest`（`sidebar-view.test.ts:610`）、`App` mock 无 `setting`（`tests/__mocks__/obsidian.ts:39-41`）；② 无 `updateSettings` 对 `serverUrl/cliPath/backendPreference` 的 `backendChanged` 分发测试，无 `changedModels`/`changedSafety` 分发测试（`smoke.test.ts` 仅 `projectId`）；③ 无「保存 → view 自动 `check` → 横幅隐藏/更新」端到端用例；④ 无 `cliPath` 置空回默认、保存失败（`saveData` reject）不通知视图的用例；⑤ 无 `allowVaultNonApproval` 保存后 `actionError` 横幅行为用例（G1 当前无保护）。

## 6. BL-004 端到端验收建议

1. **缺/非法 `projectId`（cli 或 auto+CLI 降级）**：侧栏横幅显示错误 +「打开设置」→ 点击后 Obsidian 设置弹窗打开并**停在 T3-Codian 页**（`open` 先于 `openTabById('t-three-codian')`，弹层先关闭）→ 填入有效 projectId → 保存 → Notice「设置已保存」→ 不点「重试」，横幅先隐藏/更新，连接成功后保持隐藏，发送按钮可用。
2. **`projectPath` 相对/不存在/与 Vault 嵌套重叠**：同上；保存后 `check()` 自动重跑，成功隐藏；若仍填错，横幅自动换成新错误（无需手动重试）。
3. **`serverUrl` / `backendPreference`**：非法 URL 或「远程 https + cli」→ 保存被拒、Notice 报错、设置不变、横幅不变、请求不发出；合法修复 → 自动重连；本地 RPC 不可达而 CLI 可用 → 横幅自动切换为「CLI 降级模式：<原因>」警告（非错误，仍保留重试）。
4. **`cliPath`**：填有效路径保存 → 自动重连；清空保存 → 回退默认路径（`settings.ts:26`）并自动重连。
5. **仅改 `allowVaultNonApproval`**：CLI 重叠 Vault 警告横幅保存后自动隐藏（无需重试）；若横幅来自发送失败 `actionError`（G1），当前仍需「重试」——实施前决定是否顺手清 `actionError`，并在测试中固定预期。
6. **未改任何字段直接保存**：不重连、横幅不变（G2）；验收写明或加轻量 recheck。
7. **侧栏已关闭时保存**：视图不在 `getLeavesOfType` 中，不通知；重新打开侧栏时 `onOpen → resetForBackend → check()` 自动以新设置连接（`:476-477,1502`）。
8. **回归/测试**：在 `setupView` 补 `manifest: { id: 't-three-codian' }`，测试注入 `app.setting = { open, openTabById }` 断言调用顺序与 id；新增主流程用例（`projectId` 错误 → 点设置 → mock 修正 settings + `updateSettings` 走真实插件或模拟 `backendChanged` → 断言横幅自动隐藏且无需点重试）；更新 `sidebar-model.test.ts` 既有 `toEqual`（同 `52` 报告 §3）。

## 关键要点

- 对 5 个后端字段做有效修改并保存时，**自动重连与横幅刷新是现有能力**（`main.ts:96-98` → `ObsidianT3CodeView.ts:1502`），不需要点「重试」；新「打开设置」按钮只要复用 `openPluginSettings()` 即可满足主干体验。
- `openPluginSettings()` 的 `openTabById(plugin.manifest.id)` 经本机 Obsidian 1.15.1 包核实能命中本插件页（`id = t-three-codian`），但该 API 不在公开类型中，测试与 minAppVersion 实机仍需补证。
- 真正缺口在「非后端字段修复」：改 `allowVaultNonApproval`/模型后不重连、不清 `actionError`，发送失败类的配置提示横幅保存后仍残留（G1）；无变化保存也不会重试（G2）。
- 保存发生在在途连接期间时旧 `connect` catch 会 `disconnect()` 新连接（G3，源码路径推断，低频）；标签会话重置是既有 `backendChanged` 语义，验收不要误判。
- 现有测试只覆盖保存 Notice/URL 校验/`projectId` 快照通知与既有横幅重试，缺「设置保存 → 自动重连 → 横幅消失」端到端与 `openTabById` 断言。

## 建议 Backlog（U/I/E/F/D/M/R，Priority = U×I×E×F/(D+M+R)）

| 项 | 内容 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004（本轮实施） | 配置类错误横幅「打开设置」+ resolver 契约 + view 接线 + 回归测试 | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 首屏配置错误直接阻塞工作流，改动集中且可测 |
| 候选 R8-SAVE-FU1 | `changedSafety`/`changedModels` 保存后清理 `actionError`（`!ready` 时轻量 `check()`），消除 G1 横幅残留 | 3 | 3 | 0.9 | 4 | 1 | 1 | 1 | **10.80** | 仅影响安全开关/模型修复路径，改动小、可单测 |
| 候选 R8-SAVE-FU2 | `T3BackendManager.connect` 串行化/代际保护，修复保存与在途连接竞态（G3） | 2 | 2 | 0.7 | 3 | 2 | 1 | 2 | **1.68** | 低频瞬态，先记风险后评估是否值得改 |

## 待验证问题

1. 真机（隔离 Obsidian 1.15.1 + 测试 Vault）上「打开设置」→ 修改 → 保存后，设置弹窗仍开着时侧栏是否已在后台自动隐藏横幅；关闭弹窗后是否立即可用（`[推测]` 是，基于同步 `backendChanged` + 异步 `check`）。
2. `openTabById` 在 minAppVersion 1.7.2 旧版 Obsidian 是否存在/行为一致（本机仅验证 1.15.1）。
3. G3 是否可在测试中用延迟 `connect` 稳定复现（`sidebar-view.test.ts:1334-1347` 已有延迟连接夹具），以及是否值得本轮顺手加锁。
4. `changedSafety` 保存后是否需要立即清 `actionError`/重连，还是按 `52` 报告把「打开设置」限定到 `!ready`/fallback/CLI-Vault 三类横幅并文档化边界。
