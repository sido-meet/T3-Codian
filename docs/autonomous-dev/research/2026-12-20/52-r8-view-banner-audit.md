# 52 · Round 8 视图层设计：配置类错误横幅增加「打开设置」（BL-004）

- 日期：2026-12-20；分支：`feat/autonomous-dev`（HEAD `6212f80`）；问题对应 `docs/autonomous-dev/BACKLOG.md:26`（BL-004，主报告 `05-ux-accessibility-audit.md` F2/B1）。
- 范围：`src/ui/ObsidianT3CodeView.ts`、`src/ui/sidebar-model.ts`、`styles.css`、`tests/sidebar-view.test.ts`、`tests/sidebar-model.test.ts`、`tests/__mocks__/obsidian.ts`、`manifest.json`。
- 方法：只读源码/测试/样式审阅；未启动 Obsidian、未运行测试、未改源码（仅本报告）。证据等级：`[源码确认]`＝读到具体代码/配置；`[推测]`＝需实机渲染或运行验证的推断。`05` 报告中的视图行号已过期，本文全部使用当前行号。

## 1. 结论：契约与分类

现状：横幅动作只有「重试」+「在 T3 Code 中打开 ↗」(`ObsidianT3CodeView.ts:773-778` `[源码确认]`)；`openPluginSettings()` 已实现并安全空操作（`ObsidianT3CodeView.ts:1601-1608` `[源码确认]`)；同文案入口已有 3 处，均用 `this.button(...)` + `打开设置`（`:2470-2472`、`:2587-2588`、`:2760-2762` `[源码确认]`）。

推荐把 `showSettings` 作为 `StatusBanner` 的**必填 boolean**（`sidebar-model.ts:53-58`），每个返回分支显式给出，避免新分支漏设；`resolveStatusBanner`（`:380-461`）分类如下（`[源码确认]` 基于分支条件与 `check()` 错误落点 `ObsidianT3CodeView.ts:2775-2792,2940-2948,2964-2966,2996-3006`）：

| 分支（`sidebar-model.ts`） | 横幅场景 | `showSettings` | 理由 |
| --- | --- | --- | --- |
| `reconnecting` `:394-400` | WS 断线自动重连 | `false` | 瞬态，重试/自动重连即可 |
| `!ready` `:401-407` | 连接/配置错误或「本地 T3 Code 未连接」 | `true` | 核心配置错误（项目目录/项目 ID/远程模式/连接失败）全在 `ready=false` 落此分支 |
| `hasUncertainDispatch` `:408-414` | 发送状态待确认 | `false` | 需要重试核对，不是配置 |
| `input.error` `:415-421` | 操作错误（缺笔记/上下文/编辑等） | `false` | 混合运行期错误；静态 `true` 会误导（如「请先打开 Markdown 笔记」） |
| `threadError` `:422-428` | 会话订阅失败 | `false` | 重试恢复订阅 |
| `blocksVaultSend` `:429-436` | Vault 重叠阻断 | `input.blocksVaultNeedsSettings === true` | 仅 CLI 专用提示明确要求「请在插件设置中改模式/开高风险」（`ObsidianT3CodeView.ts:4610-4628`）；通用提示要求在 T3 Code 调整权限，不显示 |
| `waiting` `:437-444` | 等待审批/处理 | `false` | 指向 T3 Code 外链 |
| `failed` `:445-452` | 任务失败 | `false` | 同上 |
| `fallback-cli` `:453-459` | CLI 降级：原因 | `true` | 连接降级，用户可能需在设置修正 RPC 地址/CLI 路径/配对；保留重试 |
| `null` `:460` | 健康状态 | — | 整条横幅隐藏 |

- 新增可选 resolver 输入 `blocksVaultNeedsSettings?: boolean`；视图仅在 `cliVaultBlock` 分支传 `true`（`ObsidianT3CodeView.ts:4622-4628`）。比「消息非空」推断更清晰。
- 已知边界：`ready=true` 时 `send()` 的 `resolveWorkspacePaths()` / `ensureVaultAccessDisclosure()` 配置错误会进入通用 `input.error` 分支（`ObsidianT3CodeView.ts:4189,4268,4284-4286`），本设计不显示设置按钮；彻底解决需类型化错误分类（见待验证问题/候选任务）。

## 2. 视图层精确改动

1. 字段声明：在 `bannerRetryBtn` 与 `bannerLinkEl` 之间加 `private bannerSettingsBtn!: HTMLButtonElement;`（`ObsidianT3CodeView.ts:305-312`）。
2. DOM 创建（`:776-778`）：**在 Retry 之后、外链之前**创建，保留既有「首个 button 是 Retry」约定（`button()` 见 `:1397-1405` `[源码确认]`）：
   ```ts
   this.bannerSettingsBtn = this.button(bannerActions, '打开设置', () => this.openPluginSettings());
   this.bannerSettingsBtn.addClass('t3c-banner-settings');
   this.bannerSettingsBtn.title = '打开 T3-Codian 插件设置'; // 可选 tooltip
   this.bannerSettingsBtn.hidden = true;
   this.bannerLinkEl = bannerActions.createEl('a', ...);
   ```
   DOM 顺序：`重试 → 打开设置 → 外链`；焦点顺序自然，隐藏状态自动跳过。可见文本清晰，无需 `aria-label`；若加须保留「打开设置」前缀（label-in-name）并同步测试。
3. `refreshBanner()`（`:4599-4642`）：在 `this.bannerEl.hidden = banner === null;`（`:4632`）后加 `this.bannerSettingsBtn.hidden = !banner?.showSettings;`。这样 banner 为 null 时子按钮也复位 `hidden=true`，不依赖父级隐藏。**不要设置 `disabled`**：检查中/运行中打开设置是安全的逃生入口，应保持可点；现有 `refreshBanner` 只禁用 Retry（`:4637`）。
4. `openPluginSettings()` 无需修改；`button()` 已把同步调用包进 `Promise.resolve().then(...).catch(setActionError)`（`:1397-1405`），测试点击后需 `await flush()`。该函数不改变连接状态，不会触发重试。
5. CSS（`styles.css:413-428`）：`.t3c-banner` 已 `flex-wrap: wrap`；`.t3c-banner-actions` 当前无换行且 `flex-shrink: 0`（`:428`）。实际组合中设置按钮最多与 Retry 同时可见（约 106px，窄栏可整体折到下一行，`[推测]`），**功能上无需新 CSS**。建议防御性改为 `display:flex; flex-wrap:wrap; justify-content:flex-end; align-items:center; gap:4px 6px; flex-shrink:1; min-width:0;`；不要为按钮加内联样式。默认主题按钮样式与现有 Retry 一致；若追求紧凑可另评估仿 `.obsidian-t3-code .t3c-perm-actions button`（`styles.css:998` `[源码确认]`）。
6. Lint/插件规范：只用 `addClass` + `hidden`，不触碰 `.style`/`setAttribute('style')`；`eslint-plugin-obsidianmd` 推荐集将 `obsidianmd/no-static-styles-assignment` 设为 error（`node_modules/eslint-plugin-obsidianmd/dist/lib/index.js:182`，检查范围见 `eslint.obsidian.config.mjs:4-17` `[源码确认]`）。无新增静态样式，`hidden` 属性不违反该规则。

## 3. 对既有测试的影响

- **首个 button 点击不受影响**：`tests/sidebar-view.test.ts` 通过 `.t3c-banner-actions` 后 `.querySelector('button')` 取首按钮（`:1055,1263,1382,1386,1390,1858,1876,1889,2037,2325,2371`），这些场景 `showRetry` 均为 true 且 Retry 仍在 DOM 第一位（`FakeElement.querySelectorAll` 按 DOM 顺序，`:416-430` `[源码确认]`）。没有测试统计横幅按钮数量。
- **需要更新的精确对象断言**：`tests/sidebar-model.test.ts` 用 `toEqual` 比较完整 `StatusBanner`（`:158-267,433-471`），新增必填字段后约 14 处需补 `showSettings`；其中 `!ready`（`:158-172`）、自定义 Vault 提示（`:203-223`，需同时传 `blocksVaultNeedsSettings: true`）、`fallback-cli`（`:450-460`）为 `true`，其余运行期/通用 error/通用 Vault/等待/失败/不确定/重连为 `false` `[源码确认]`。
- **测试夹具缺口**：`setupView` 的 plugin mock 没有 `manifest`（`tests/sidebar-view.test.ts:610`），而 `openPluginSettings` 会读取 `this.plugin.manifest.id`（`ObsidianT3CodeView.ts:1607`）；`tests/__mocks__/obsidian.ts:39-41` 的 `App` 没有 `setting`。需在 `setupView` 的 plugin mock 加 `manifest: { id: 't-three-codian' }`（`manifest.json:2`），并在点击用例中挂 `(app as unknown as { setting: unknown }).setting = { open, openTabById }`，否则 `openTabById` 为函数时会在 `manifest.id` 处 TypeError 并被 `button()` 捕获成新的 `actionError` `[源码确认]`。

## 4. 实施步骤（可直接照做）

1. `sidebar-model.ts`：`StatusBanner` 加 `showSettings: boolean`；resolver 输入加 `blocksVaultNeedsSettings?: boolean`；按 §1 表给 9 个分支逐一赋值（`run` 时 TS 会强制补齐）。
2. `ObsidianT3CodeView.ts`：加字段（`:311` 前）；按 §2.2 在 `bannerActions` 创建按钮（`:777-778` 之间）；`refreshBanner` 加隐藏赋值（`:4632` 后）；`resolveStatusBanner` 调用处 `cliVaultBlock` 分支加 `blocksVaultNeedsSettings: true`（`:4622-4628`）。
3. `styles.css`（可选）：`:428` 改为可换行的 defense 规则（§2.5）。
4. 先更新/新增失败测试（§5），确认红后实现，再全绿。
5. 跑 `npm run typecheck`、`npm run lint`、`npm run lint:obsidian`、`npm run test:coverage`、`npm run build`（含 `scripts/verify-bundle.mjs`，注意 `main.js` 余量约 12,111 B，`docs/autonomous-dev/STATE.md` `[源码确认]`）。

## 5. 测试清单（先红后绿）

- `tests/sidebar-model.test.ts`：更新 `:158-267,433-471` 全部 `toEqual`；新增断言：`threadError` 为 false、`blocksVaultNeedsSettings: true` 为 true、省略该输入为 false、`fallback-cli` 为 true、`error`/`uncertain/blocked/waiting/failed/reconnecting` 为 false、健康返回 null。
- `tests/sidebar-view.test.ts`：
  1. 新用例「配置类错误显示打开设置并打开插件设置页」：`setupView({ projectId: 'invalid id' })` 触发 `ObsidianT3CodeView.ts:2964-2966` 的 `请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。`；`await view.onOpen(); await waitUntil(() => banner.hidden === false)`；断言 tone=`error`、文本、动作按钮顺序 `['重试','打开设置']`、`.t3c-banner-settings` 可见且 `disabled=false`；mock `app.setting` 后点击，`await flush()`，断言 `open` 调用一次、`openTabById` 以 `'t-three-codian'` 调用一次且 `open` 先于 `openTabById`、横幅文本不变（未误触重试）。
  2. 非配置横幅隐藏：在 `:664-730`（waiting/failed/通用 Vault 阻断）与 `:979-982`（缺笔记 action error）断言 `.t3c-banner-settings.hidden === true`，既有外链断言不变。
  3. 连接/降级横幅显示：`:1012-1058`（fallback-cli）断言设置按钮可见、外链仍隐藏、首个 button 仍为「重试」；重试成功后 `.t3c-banner.hidden === true` 且设置按钮 `hidden === true`（验证复位）。
  4. CLI 重叠 Vault 配置提示：`:3566-3599` 断言设置按钮可见（`blocksVaultNeedsSettings` 路径）。
  5. 无 `app.setting` 防御：默认测试环境（`App` 无 `setting`）点击设置按钮不抛错、不覆盖横幅错误文本（可选）。
  6. 检查中保持可用（可选白盒）：临时设 `activeTab.checking = true` 并调用 `refreshControls`，断言 Retry `disabled=true`、设置按钮 `disabled=false`。
- 验证缺口：真实 Obsidian 240px 窄栏、默认主题按钮高度/换行、`app.setting.openTabById` 实际聚焦行为未实测（`[推测]`，需隔离测试库桌面复核）。

## 关键要点

- `StatusBanner` 增加必填 `showSettings`；`!ready` 连接/配置错误、`fallback-cli`、CLI 专用 Vault 提示为 `true`，运行期错误/等待/失败/重连为 `false`；CLI Vault 用显式 `blocksVaultNeedsSettings` 输入，不靠消息文本猜测。
- 新按钮插在 Retry 之后、外链之前，类 `.t3c-banner-settings`、文案「打开设置」、默认 `hidden=true`；`refreshBanner` 设置 `hidden = !banner?.showSettings`，永不主动 `disabled`。
- 既有首按钮点击测试全部继续命中 Retry；但约 14 处 resolver `toEqual` 需补字段，且 `setupView` 需加 `manifest.id`、测试需注入 `app.setting` 才能验证点击链路。
- 无需内联样式；`styles.css:428` 的可换行规则属于低风险防御优化，真实窄栏视觉仍需隔离 Obsidian 验证。

## 建议 Backlog（U/I/E/F/D/M/R，Priority = U×I×E×F/(D+M+R)）

| 项 | 内容 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004（本轮实施） | 配置类横幅「打开设置」+ resolver 契约 + view 接线 + 回归测试 | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 首屏配置错误直接阻塞工作流，改动集中且可测 |
| 候选 R8-FU1 | 类型化错误分类（config/runtime）供横幅与恢复引导消费（并入 BL-014） | 3 | 3 | 0.9 | 4 | 2 | 1 | 1 | **8.10** | 消除按分支近似判定，覆盖 `ready=true` 配置错误 |
| 候选 R8-FU2 | 横幅操作区窄栏/主题视觉复核与可选紧凑按钮样式 | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 纯视觉打磨，需隔离 Obsidian 实测触发 |

## 待验证问题

1. 「配置类」是否正式包含 `fallback-cli` 提示与 CLI 重叠 Vault 提示？本报告建议包含；若产品要求仅硬错误，只需把两处布尔改回 `false`。
2. 240px 窄栏下两个默认主题按钮是否挤压/换行异常？静态推断可容纳（`[推测]`），需隔离 Obsidian 桌面实测。
3. `ready=true` 时 `send()`/`ensureVaultAccessDisclosure()` 的路径配置错误落入通用 `error` 分支不显示设置；是否接受该边界或并入类型化错误分类（R8-FU1）？
4. `app.setting.openTabById('t-three-codian')` 在目标 Obsidian 版本（minAppVersion `1.7.2`，`manifest.json:6`）是否稳定打开并聚焦插件页？既有 3 个入口已依赖同一实现但无测试/实机证据。
