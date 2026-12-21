# 55 — R8 BL-004 测试覆盖审计与 TDD 用例设计（配置类横幅「打开设置」）

- 角色/日期：`r8-test-coverage-audit`；2026-12-20；分支 `feat/autonomous-dev`；HEAD `6212f80`。
- 范围与边界：只读审计 `tests/sidebar-model.test.ts`、`tests/sidebar-view.test.ts`、`tests/__mocks__/obsidian.ts`、`src/ui/sidebar-model.ts`、`src/ui/ObsidianT3CodeView.ts`、`vitest.config.mts`、`manifest.json`；未改源码/测试/配置，未读真实 Vault，未访问网络。
- 方法与基线：`npx vitest run tests/sidebar-model.test.ts tests/sidebar-view.test.ts` 本机实测 2 文件 62 用例全过（sidebar-model 15、sidebar-view 47）`[亲自验证，2026-12-20 19:11]`；其余行号均为当前 HEAD 的 `[源码确认]`。
- 口径提示：本报告严格按协调者任务书口径设计（消息分类驱动，含 `未发现本机运行中的 T3 Code 服务`、`threadError`、CLI vault-block 含「插件设置」）。这与同轮 51/52/56 报告的部分设计不一致，见 §8 Q1/Q2，实施前须协调者裁决。

## 1. 给实现者的关键约束（先读）

1. `StatusBanner` 现为 `{ tone, message, showRetry, link? }`（`src/ui/sidebar-model.ts:53-58`）。建议加 `showSettings?: boolean`，且**仅在为真时条件展开**（沿用 `link` 的 `...(x ? { link } : {})` 写法，`:434,:442,:450`）：这样 `tests/sidebar-model.test.ts` 的 14 处 exact `toEqual` 可全部保持不变。若改成每个分支恒返回 `showSettings: boolean`，则这 14 处全部要补字段（见 §2.1）。
2. 新按钮必须挂 `.t3c-banner-settings`、可见文本 `打开设置`，并创建在 `bannerRetryBtn`（`ObsidianT3CodeView.ts:777`）**之后**：`tests/sidebar-view.test.ts` 有 11 处 `querySelector('.t3c-banner-actions')!.querySelector('button')!` 把第一个 button 当「重试」点击（见 §2.2），插在前面会静默点错控件。`FakeElement.querySelectorAll` 按 DOM 顺序（`:416-430`）。
3. 测试夹具有两个缺口：`setupView` 的 plugin stub 无 `manifest`（`tests/sidebar-view.test.ts:610`），而 `openPluginSettings()` 读取 `this.plugin.manifest.id`（`src/ui/ObsidianT3CodeView.ts:1607`）；`App` mock 只有 `workspace`（`tests/__mocks__/obsidian.ts:39-41`），无 `setting`。点击链路测试前必须补 `manifest: { id: 't-three-codian' }`（`manifest.json:2`）并注入 `app.setting = { open, openTabById }`，否则 `button()` 的 catch（`:1399-1402`）会把 TypeError 写成新的 `actionError`。
4. `showSettings` 只在 5 个分支按消息判定：`!ready` 渲染消息、`input.error`、`threadError`、`fallback-cli` 的渲染消息、含「插件设置」的 CLI vault-block；`reconnecting`/`hasUncertainDispatch`/waiting/failed/通用 vault-block 强制不输出。`fallback-cli` 判定要用渲染后的 `message`（`CLI 降级模式：${fallbackReason}`）。
5. `threadError` 分支目前在 `tests/sidebar-model.test.ts` 是零单测覆盖；`ready:false, checking:true, error:...` 组合也未覆盖。BL-004 新用例应顺带补齐这两个分支，否则新 `showSettings` 分支在 `sidebar-model.ts` 里无法验证。
6. 覆盖率：`vitest.config.mts:13-22` 只对 `src/context.ts` 与 `src/t3/{rpc,transcript}.ts` 设 100% 阈值，`src/ui/*` 无阈值；CI 仍运行 `npm run test:coverage`（`.github/workflows/ci.yml`）。无阈值兜底，所以正/负样本、各分支 true/false 必须由新增用例显式覆盖。

## 2. 现有测试地图与受影响断言

### 2.1 `tests/sidebar-model.test.ts`（526 行、15 用例）

- 现有 `resolveStatusBanner` 断言：`:156-157` 与 `:443-449` 为 `toBeNull()`；`:158-267` 为 11 个非空精确 `toEqual`；`:433-471` 为 3 个精确 `toEqual`（uncertain、`RPC 离线` fallback-cli、reconnecting）。**共 14 个 exact `toEqual` 块**：
  - `:158-162`（`!ready` 默认 `本地 T3 Code 未连接。`）、`:163-172`（`!ready` + `连接超时`）、`:173-182`（`input.error` + 缺笔记）、`:183-193` / `:194-202`（通用 Vault block 带/不带 link）、`:203-212`（CLI 通用 Vault block，无「插件设置」）、`:213-223`（fallback-cli + `CLI 降级模式提示`）、`:224-235` / `:236-245`（waiting / pendingRequestCount）、`:246-257` / `:258-267`（failed 带/不带 link）、`:433-442`（uncertain dispatch）、`:450-460`（fallback-cli + `RPC 离线`）、`:461-471`（reconnecting）。
- 影响：若 `showSettings` 恒为必填 boolean，这 14 块全部需补 `showSettings`；若条件省略，非配置类 12 块无需改，仅新增配置类用例需要写 `showSettings: true`（`!ready` 默认与 `连接超时`、`RPC 离线`、CLI 通用 Vault、缺笔记、waiting、failed、uncertain、reconnecting 保持无该键）。
- 实现细节建议：在 `sidebar-model.ts` 导出纯函数 `isConfigurationErrorMessage(message?: string): boolean`（对应 51 报告 §3 建议），`resolveStatusBanner` 各错误分支调用它后 `...(showSettings ? { showSettings: true } : {})`；这样测试既可经 `resolveStatusBanner` 验证，也可直接对分类表做单测。

### 2.2 `tests/sidebar-view.test.ts`（3674 行、47 用例）

- 横幅构建：`ObsidianT3CodeView.ts:773-778`（`bannerEl` → `bannerTextEl`、`bannerActions`、`bannerRetryBtn` 文本 `重试`、`bannerLinkEl` 文本 `在 T3 Code 中打开 ↗`）；刷新：`:4599-4642`（`:4632` 控制整体 hidden，`:4636-4640` 控制 retry/link hidden）。`openPluginSettings()` 在 `:1601-1608`：`closePopovers(false)` → `setting?.open()` → `setting?.openTabById?.(this.plugin.manifest.id)`。
- **11 处首按钮假设**（建议保持 retry 在首位，全部免受影响）：`:1055`（`automatically falls back...`）、`:1263`（`drives live RPC...`）、`:1382/:1386/:1390`（`recovers uncertain dispatch...`）、`:1858/:1876/:1889`（`preserves newly edited draft... (#17)`）、`:2037`（`displays recoverable banner... (#24)`）、`:2325`（`clears uncertainCommandId... (L3)`）、`:2371`（`disables new-session actions... (#29)`）。无任何用例统计 `.t3c-banner-actions` 内按钮数量；`banner.querySelector('a')`（`:695,:705,:724`）不受新 button 影响。
- 其它相关断言：`:649-650` 健康隐藏；`:691-705` waiting/failed；`:707-728` 通用 Vault block（`vaultView` + full-access thread）；`:979-982` 非配置 `请先打开要插入内容的 Markdown 笔记。`；`:1048-1057` fallback-cli 降级横幅；`:1578`/`:2043`/`:2050` 横幅隐藏；`:2100-2110` reconnecting；`:2355-2377` CLI 离线横幅重试恢复；`:3566-3599` 仅 CLI 重叠 Vault 横幅（`:4625` 文案含「插件设置」）。
- 夹具缺口与现状：全仓测试对 `openTabById`/`setting.open`/`openPluginSettings` 零命中；`setupView` 的 `plugin` stub（`:610`）无 `manifest`；`rawApp`（`:563`）来自 `tests/__mocks__/obsidian.ts:39-41` 的 `App`，无 `setting`。`beforeEach` 只 `vi.clearAllMocks()`（`:541`），不重置前序用例的 mock 实现，新增用例开头应显式 `cliMocks.listThreads.mockResolvedValue([])` 等。

## 3. 真实配置类 / 非配置类消息清单（分类器正负样本）

| 类别 | 精确消息（节选，均为源码原文） | 来源 `file:line` | 预期 `showSettings` |
| --- | --- | --- | :---: |
| 配置·项目 ID | `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。` | `ObsidianT3CodeView.ts:2942,2965` | true |
| 配置·项目 ID | `未匹配到已注册的 T3 项目，请在设置中填写项目 ID 或先在 T3 Code 中添加该项目目录。` | `rpc-backend.ts:1028` | true |
| 配置·项目 ID | `远程 T3 Code 模式需要在插件设置中填写「T3 项目 ID」。` | `rpc-backend.ts:1027` | true |
| 配置·项目 ID | `当前目录解析到了其他项目。请核对已登记的项目根目录和项目 ID。` | `cli-backend.ts:145`；`ObsidianT3CodeView.ts:2946` | true |
| 配置·项目目录 | `请输入 T3 项目绝对路径。` / `无法访问 T3 项目目录。` / `配置的项目 ID 在服务端指向当前知识库目录，但与所填项目目录不一致；请对齐后再连接。` | `ObsidianT3CodeView.ts:2780,2782`；`backend-manager.ts:172` | true |
| 配置·CLI 路径 | `无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` | `cli.ts:65` | true |
| 配置·T3 服务地址 | `请输入本地 T3 服务地址，例如 http://127.0.0.1:3425。` / `T3 服务地址不是有效的 URL。` / `T3 服务地址必须是 http(s) URL。` / `T3 服务地址只能包含 origin（不能含用户名、密码、路径、查询或片段）。` | `connection.ts:8`；`remote.ts:26,29,32` | true |
| 配置·配对码 | `请输入配对码或配对 URL。` / `远程 T3 Code 服务需要一次性配对码授权：请在设置中粘贴配对码或配对 URL 后点击「配对连接」。` / `配对码兑换失败（HTTP 401）：配对码无效、已过期或已被使用。请重新在 T3 Code 生成配对码。` | `remote.ts:94`；`auth.ts:200,284` | true |
| 配置·无可用 CLI | `未找到可用的 T3 CLI，无法自动签发短期会话；请在设置中使用配对码授权。` | `auth.ts:209` | true |
| 配置·无本机服务 | `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。` | `discovery.ts:244` | true（任务书口径；51 报告相反，见 Q1） |
| 配置·CLI Vault block | `当前为仅 CLI 模式：…请在插件设置中改为「RPC 优先 + CLI 降级」…可开启高风险开关。` / `CLI 降级模式无法为与知识库重叠的项目…可在插件设置中开启高风险开关。` / `CLI 降级模式无法为与知识库重叠的项目…（t3 CLI…）…可在插件设置中开启高风险开关后重试。` | `ObsidianT3CodeView.ts:4625,4626`；`backend-manager.ts:351` | true（任务书口径；51/52 相反，见 Q1） |
| 配置·模式/配对 | `远程 T3 Code 服务必须使用 RPC 模式，请将「后端连接模式」改为「RPC 优先 + CLI 降级」。` / `当前为「仅使用 CLI 模式」，无法通过配对切换至 RPC 实时模式；请先切换为…并保存后再配对。` | `backend-manager.ts:205,262`；`ObsidianT3CodeView.ts:532` | true（可选纳入） |
| 非配置 | `本地 T3 Code 未连接。`（默认）、`连接超时`、`请先打开要插入内容的 Markdown 笔记。` | `sidebar-model.ts:404`；`ObsidianT3CodeView.ts:4873` | 省略 |
| 非配置 | `使用知识库目录时请在 T3 Code 中确认会话权限为需要审批。` / `CLI 降级模式无法为重叠 Vault 的新会话保证「需要审批」权限。` / `CLI 降级模式提示` | `sidebar-model.ts:432`；测试 `:207,:218` | 省略 |
| 非配置 | `等待处理，请在 T3 Code 中查看` / `任务失败，请在 T3 Code 中查看详情` / `上一条消息发送状态待确认…` / `连接中断，正在重连...` | `sidebar-model.ts:411,440,448,397` | 省略 |
| 非配置 | `会话订阅被服务端拒绝。` / `RPC 离线` | `tests/sidebar-view.test.ts:2036`；`sidebar-model.test.ts:455` | 省略 |

- 边界消息需裁决（见 Q2）：`T3 CLI 不可用`（`backend-manager.ts:245`；view 测试 `:2356`）、`Invalid workspace root`（view 测试 `:2303,:2326`）、`T3 拒绝了请求。请检查项目、Codex 配置和配对权限。`（`rpc.ts:28`）、`请使用当前知识库目录，或选择与知识库分离的项目。`（`ObsidianT3CodeView.ts:2789`）、`无法取得当前知识库的本地目录。`（`:2777`）、`本机 T3 Code 服务进程未运行（server-runtime.json 已过期）。`（`discovery.ts:253`）、远程超时/TLS/DNS（`remote.ts:53,59,65,71,73`）、`T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册…`（`cli.ts:70`）。

## 4. 新增 TDD 用例设计（先红后绿；仅设计，未写测试文件）

### 4.1 `tests/sidebar-model.test.ts`（新增 2–4 个 `it`，放在 `describe('sidebar-model session filtering...')` 末尾，`:268` 之后或 `:472` 之后）

- **A. 配置类矩阵**：`it('offers showSettings for real config-class errors across banner branches (BL-004)', ...)`，用 `it.each` 覆盖 §3 的 13 条左右代表消息：`!ready` 分支 `{ ready:false, checking:false, blocksVaultSend:false, error: msg }` 断言精确对象 `{ tone:'error', message: msg, showRetry:true, showSettings:true }`；同时加一个 `ready:false, checking:true, error: msg` 断言（补 `(!checking || error)` 组合分支）。至少为 4 条代表消息（项目 ID、CLI 路径、服务地址、配对码）各断言 `input.error` 分支：`{ ready:true, checking:false, blocksVaultSend:false, error: msg }` → `{ tone:'error', message: msg, showRetry:false, showSettings:true }`。`threadError` 分支用配对授权消息断言 `{ tone:'error', message: msg, showRetry:true, showSettings:true }`（当前零覆盖）。`fallback-cli` 分支用 `fallbackReason: '未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。'` 断言 `{ tone:'warning', message:'CLI 降级模式：未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。', showRetry:true, showSettings:true }`。`blocksVaultSend` 分支分别传入 `ObsidianT3CodeView.ts:4625`、`:4626` 与 `backend-manager.ts:351` 原文断言 `showSettings:true`（`showRetry` 按是否 `connectionPhase:'fallback-cli'` 为 false/true）；若 Q1 最终采用 52 的显式 `blocksVaultNeedsSettings` 布尔方案，则此项改为传该输入而非消息文本。
- **B. 非配置负样本**：`it('keeps showSettings absent for non-config banners (BL-004)', ...)`，对 §3 负样本逐条断言 `not.toHaveProperty('showSettings')`；重点补现有精确块未覆盖的 `threadError: '会话订阅被服务端拒绝。'` → `{ tone:'error', message:'会话订阅被服务端拒绝。', showRetry:true }` 的精确对象（无 `showSettings`），以及 `{ ready:true, error:'连接超时' }` 的无该键断言（与 `!ready` 超时一致）。现有 `:158-267,:433-471` 的 14 块如字段按 §1 条件展开则一字不改，构成回归护栏；若字段改必填，同步全部补 `showSettings: false`。
- **C. 可选分类器直测**：若实现导出 `isConfigurationErrorMessage`，新增 `it.each` 正向表（§3 全部 true 消息 + 空串/`undefined` 为 false）与负向表（§3 非配置 + Q2 边界），防止正则骤然放宽/收窄。

### 4.2 `tests/sidebar-view.test.ts`（新增 2 个 `it` + 可选增强现有用例）

- **夹具前置（实现/测试共用）**：`setupView` 的 `plugin` stub（`:610`）补 `manifest: { id: 't-three-codian' }`（或测试内 `(view as unknown as { plugin: { manifest: { id: string } } }).plugin.manifest = { id: 't-three-codian' }`）；测试内注入 `(app as unknown as { setting?: unknown }).setting = { open: settingOpen, openTabById }`（`setupView` 已返回 `app`）。点击后必须 `await flush()`，因为 `button()` 用 `Promise.resolve().then(action)`（`ObsidianT3CodeView.ts:1399`）。
- **C. 配置错误→显示→点击→恢复**：`it('shows 打开设置 on config-class banners, opens the plugin settings tab, and hides after recovery (BL-004)', ...)`。用 `setupView({ backendPreference:'cli', projectId:'' })` 打开视图（`check()` 在 `ObsidianT3CodeView.ts:2964-2965` 抛 `'请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。'`，`actionError` 见 `:3006`，`!ready` 横幅）：`await view.onOpen()`，`await waitUntil(() => root.querySelector('.t3c-banner')?.hidden === false)`；断言 `banner.getAttribute('data-tone') === 'error'`、`.t3c-banner-text` 含该文案；断言 `.t3c-banner-settings` 非空、`hidden === false`、`textContent === '打开设置'`、`disabled === false`；`click()` + `await flush()` 后断言 `settingOpen` 调用 1 次、`openTabById` 以 `'t-three-codian'` 调用 1 次且 `settingOpen` 先于 `openTabById`；断言横幅文本未被 `actionError` 覆盖（证明确实未误触重试）。随后 `settings.projectId = 'proj-1'`，调用 `view.backendChanged()`（模拟保存设置自动重连，`main.ts:86-102`）或点 `重试`，`await waitReady(view)`，断言 `.t3c-banner` hidden 为 true（若实现按 52 在 `refreshBanner` 写 `bannerSettingsBtn.hidden = !banner?.showSettings`，可再断言设置按钮 `hidden === true`）。主按钮顺序可用 `root.querySelector('.t3c-banner-actions')!.querySelector('button')!.textContent === '重试'` 锁定。
- **D. 非配置→隐藏**：`it('keeps 打开设置 hidden for non-config banners (BL-004)', ...)`。用 `cliMocks.listThreads.mockResolvedValue([failedThread])` + `readThread` 返回 failed thread，`switchThread(failedThread)` 触发 `任务失败，请在 T3 Code 中查看详情`；断言 `.t3c-banner` 可见、`.t3c-banner-settings` 非空且 `hidden === true`、首按钮仍是 `重试`。可再补一条非配置路径（三选一）：`setupView({ projectPath: vaultDir })` + `makeThread({ runtimeMode:'full-access' })` 的通用 Vault block（`:707-727`）；或 `fakeRpc.connect` 抛 `RPC 离线` 的 fallback-cli 横幅（`:1012-1059`）；或 `store.setConnection('reconnecting', ...)`（`:2058-2114`）。同用例可扩展既有 `:1048-1057`/`:664-729`/`:979-982` 断言设置按钮隐藏，降低重复搭台。

### 4.3 在 sidebar-view 夹具中模拟配置错误/连接错误的方法

| 场景 | 做法 | 链路/现存参照 |
| --- | --- | --- |
| 缺失/非法项目 ID | `setupView({ backendPreference:'cli', projectId:'' })` 后 `onOpen()`；或已 ready 后 `settings.projectId=''` + `await view.check()` | `ObsidianT3CodeView.ts:2964-2966` 抛错 → `:3006` `actionError` → `!ready` 分支；参照 `:2250-2255` |
| 非法/不可访问项目目录 | `setupView({ projectPath:'relative-dir' })` 或 `projectDir` 之外的无效路径 | `resolveWorkspacePaths` `ObsidianT3CodeView.ts:2775-2792` 抛 `请输入 T3 项目绝对路径。` / `无法访问 T3 项目目录。` |
| CLI 不可用/绑定失败 | `cliMocks.listThreads.mockRejectedValueOnce(new Error('无法运行 T3 CLI，请检查插件设置中的 CLI 路径。'))` 后 `onOpen()` | `backend-manager.ts:244-249` 组合报错并入 `store` disconnected → `check()` catch；参照 `:2355-2377` |
| RPC 失败但 CLI 降级（fallback-cli） | `setupView({ backendPreference:'auto' }, p => new T3BackendManager({ getSettings: () => p.settings, rpcBackend: fakeRpc }))`，`fakeRpc.connect` 抛 `未发现本机运行中的 T3 Code 服务（缺少 server-runtime.json）。`，`cliMocks.listThreads.mockResolvedValue([])` | `backend-manager.ts:213-236` 进入 fallback-cli，`connectionError` 作 `fallbackReason`；参照 `:1012-1059`、`:2203-2255` |
| CLI 重叠 Vault（仅 CLI 模式） | `setupView({ projectPath: vaultDir })`（默认 `backendPreference:'cli'`、`allowVaultNonApproval:false`、`listThreads` 回 `[]`） | `refreshBanner` `cliVaultBlock && cliOnlyMode` → `ObsidianT3CodeView.ts:4625` 文案（含「插件设置」）；参照 `:3566-3579` |

### 4.4 覆盖率配置结论

- `vitest.config.mts:14-22`：`coverage.include: ['src/**']`，仅 `src/context.ts` 与 `src/t3/{rpc,transcript}.ts` 有 100% 阈值（branches/functions/lines/statements），无全局阈值。`npm run test:coverage` 在 CI 运行（`.github/workflows/ci.yml`），新增 `sidebar-model.ts` 分类器与 `ObsidianT3CodeView.ts` 按钮分支不会被阈值拦截，但 §4 的 A/B/C/D 正负矩阵应覆盖所有新分支（`showSettings` true/false、`banner.showSettings` true/false、`app.setting` 存在时的 `open`/`openTabById`）。

## 5. 实施用测试清单（映射到文件）

- `tests/sidebar-model.test.ts`：[ ] A 配置类矩阵（`!ready`/`input.error`/`threadError`/`fallback-cli`/含「插件设置」CLI vault-block）；[ ] `ready:false, checking:true, error:...` 分支；[ ] B 非配置负样本（缺笔记/连接超时/通用 Vault/等待/失败/uncertain/reconnecting/`会话订阅被服务端拒绝`）；[ ] 现有 14 块 `toEqual` 保持通过（`showSettings` 条件展开）或按 Q3/Q4 裁决更新。
- `tests/sidebar-view.test.ts`：[ ] `setupView` plugin stub 补 `manifest: { id: 't-three-codian' }`（`:610`）；[ ] C 配置错误用例（`.t3c-banner-settings` 可见、文案 `打开设置`、点击调用 `open()` 后 `openTabById('t-three-codian')`、修好后 banner hidden）；[ ] D 非配置用例（failed thread 或 `RPC 离线`/reconnecting，设置按钮 hidden、首按钮仍为 `重试`）；[ ] 可选：扩展 `:1048-1057`（fallback-cli）、`:664-729`（waiting/failed/通用 Vault）、`:979-982`（缺笔记）、`:3566-3599`（仅 CLI 重叠 Vault，若 Q1 确认显示设置）。
- `tests/__mocks__/obsidian.ts`：受影响的 `App` 只有 `workspace`（`:39-41`），测试优先在用例内注入 `app.setting`，避免全局 mock 侵入。
- `vitest.config.mts`：无需改阈值；实施后用 `npm run test:coverage` 复核 `src/ui/sidebar-model.ts` 新分支与 `src/ui/ObsidianT3CodeView.ts` `refreshBanner` 分支。

## 6. 关键结论（Takeaways）

- 回归面集中在两处：`tests/sidebar-model.test.ts` 的 14 个精确 `toEqual` 块，以及 `tests/sidebar-view.test.ts` 的 11 处 `.t3c-banner-actions button` 首按钮选择器；`showSettings` 仅真时条件展开 + 设置按钮置于 retry 之后，可让这两类既有断言零破坏。
- 真实配置错误通过 `actionError`/`connectionError`/`threadError`/`fallbackReason` 汇入 5 条横幅分支；`threadError` 与 `ready:false && checking && error` 目前无 sidebar-model 单测，应由 BL-004 顺带补齐。
- 夹具必须先解决两个既存缺口：`setupView` 的 plugin stub 无 `manifest.id`（`tests/sidebar-view.test.ts:610` vs `ObsidianT3CodeView.ts:1607`），且 `app.setting` 无 mock；否则点击设置按钮会异步 TypeError 覆盖横幅文本。
- 覆盖率配置无全局/UI 阈值，只有 `src/context.ts` 与 `src/t3/{rpc,transcript}.ts` 强制 100%；因此新分类器的正负样本与按钮 true/false 分支必须靠用例自觉覆盖。
- 同轮 51/52/56 报告与任务书在「`未发现本机运行中的 T3 Code 服务` 是否配置类」「CLI vault-block 是否显示设置」「`showSettings` 必填 vs 可选」「`!ready`/`fallback-cli` 是否恒显示」上存在冲突，实施前须先统一契约（Q1/Q2）。

## 7. 候选 Backlog 项与 7 维评分

| 建议项 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004（本轮实施）：按 §4 先红后绿补 `sidebar-model`/`sidebar-view` 测试，再实现 `showSettings` 与 `.t3c-banner-settings` | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 首屏配置错误直接阻塞工作流；改动集中在两个文件 + 夹具与回归测试 |
| R8-FU1：导出 `isConfigurationErrorMessage` 并固化配置类消息正/负样本表（含 Q2 裁决后的边界消息） | 3 | 3 | 0.9 | 4 | 1 | 1 | 1 | **10.80** | 把分类规则从视图/横幅分支中抽出，便于单测与 BL-014 复用，避免正则漂移 |
| R8-FU2：为既有 3 个「打开设置」入口（`:2470,:2587,:2760`）补 `open()`→`openTabById('t-three-codian')` 共用点击测试 | 2 | 2 | 0.9 | 3 | 1 | 1 | 1 | **3.60** | `openPluginSettings` 目前零测试覆盖；补一个共用断言即可防回归 |

## 8. 待验证的开放问题

1. **Q1 契约口径冲突（阻断实施）**：任务书要求 `未发现本机运行中的 T3 Code 服务`、`threadError`、CLI vault-block 含「插件设置」均为 `showSettings: true`（消息分类驱动）；但 51 报告明确把 `discovery.ts:244`、`backend-manager.ts:351`、`ObsidianT3CodeView.ts:4625/4626` 列为「不命中/不得导向设置」，52/56 报告又主张 `!ready`、`fallback-cli` 恒 true、`input.error`/`threadError` 恒 false、CLI Vault 用显式 `blocksVaultNeedsSettings` 标志、`showSettings` 必填。需协调者选定唯一契约后，§4 的期望值再落盘。
2. **Q2 默认/边界消息归类**：`本地 T3 Code 未连接。`（`sidebar-model.ts:404`）、`T3 CLI 不可用`（`backend-manager.ts:245`）、`Invalid workspace root`（view 测试 `:2326`）、`T3 拒绝了请求。请检查项目、Codex 配置和配对权限。`（`rpc.ts:28`）、`请使用当前知识库目录，或选择与知识库分离的项目。`（`ObsidianT3CodeView.ts:2789`）、`无法取得当前知识库的本地目录。`（`:2777`）、`本机 T3 Code 服务进程未运行（server-runtime.json 已过期）。`（`discovery.ts:253`）、远程超时/TLS/DNS（`remote.ts:53-73`）、`T3 CLI 请求失败。请确认 T3 Code 正在运行、项目已注册…`（`cli.ts:70`）是否显示设置？本报告按任务书正/负清单处理，边界仍待产品确认。
3. **Q3 `showSettings` 必填还是可选**：任务书写「optional `StatusBanner.showSettings`」，本报告建议 `showSettings?: boolean` 且仅 true 时出现（保 14 处 `toEqual`）；若选 52 的必填 boolean，需同步改 `tests/sidebar-model.test.ts:158-267,433-471` 全部 14 块并在视图测试断言 `false` 分支。
4. **Q4 按钮顺序**：本报告建议 `重试 → 打开设置 → 外链`（保 11 处首按钮选择器）；若 UX 决定配置类把「打开设置」置首，必须新增 `.t3c-banner-retry` 类并同步改这 11 处查询，且需定义不同类别的动态顺序。
5. **Q5 夹具与 API 兼容性**：在 `setupView` 共享夹具中补 `manifest: { id: 't-three-codian' }` 是否可接受（或只在测试内注入）；`app.setting.openTabById` 不在公开 `obsidian.d.ts`（`ObsidianT3CodeView.ts:1603-1607` 强转），`minAppVersion 1.7.2` 下的真实行为与 240px 窄栏按钮换行仍未在隔离 Obsidian 实测（同 51/52/53/56 报告的验证缺口）。
