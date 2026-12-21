# 65 · Round 8 回归面审计：BL-004 横幅「打开设置」入口

- 日期：2026-12-20
- 角色：r8-regression-checker（独立回归审计；未修改任何产品/测试/配置文件）
- 范围：工作区未提交改动（相对 `HEAD` `6212f80`）中的 8 个 BL-004 相关文件
- 结论：**PASS**——既有断言零删除/零弱化，定向套件 219/219 通过；发现 3 项低风险观察与 2 个验证缺口（§10）。

## 1. 问题与方法

任务：独立确认 (1) 既有测试断言未被删除/弱化；(2) `setupView` 夹具变更不改变既有测试行为；(3) 新测试在移除实现时会失败；(4) 定向套件实跑通过；(5) resolver 分支顺序与文案未变；(6) 11 处 `.t3c-banner-actions button` 首按钮仍命中「重试」；(7) CSS 改动仅影响 `.t3c-banner-actions` 且只增加换行；(8) `isConfigurationErrorMessage` 对异常输入不抛错、无状态、ReDoS 风险低。

方法：`git diff` 逐行审计；`git show HEAD:` 计数对比；PowerShell 运行 Vitest；源码路径追踪；用 esbuild 内存打包 `src/ui/sidebar-model.ts`（`write:false`，未落盘）后对分类器做异常输入与耗时探针。

## 2. 测试 diff：仅新增，无断言删除/弱化 `[亲自验证]`

- `git diff --numstat -- tests/`：`sidebar-model.test.ts` +228/−0；`sidebar-view.test.ts` +103/−1。
- 唯一删除行是 `tests/sidebar-view.test.ts:610` 的 `setupView` plugin stub（见 §3）。
- `it(` 数量：`sidebar-model` 15→22（新增 7 个，`tests/sidebar-model.test.ts:588-713`）；`sidebar-view` 47→50（新增 3 个，`tests/sidebar-view.test.ts:3675, 3720, 3745`）。
- 既有精确 `toEqual` 块（`tests/sidebar-model.test.ts:156-269, 434-473`）零改动；新增字段仅 `...(cond ? { showSettings: true } : {})` 条件展开（`src/ui/sidebar-model.ts:436, 451, 459, 467, 492`），为 false 时对象形状不变。
- `git diff --check` 无空白错误。

## 3. `setupView` 夹具变更对既有测试无行为影响 `[源码确认]`

- 变更：`tests/sidebar-view.test.ts:610` 在 plugin stub 增加 `manifest: { id: 't-three-codian' }`，与 `manifest.json:2` 一致。
- 全仓 `plugin.manifest` 唯一读取点是 `src/ui/ObsidianT3CodeView.ts:1612`：`setting?.openTabById?.(this.plugin.manifest.id)`，位于 `openPluginSettings()`（`:1606-1613`）内。
- 既有测试均未注入 `app.setting`（`tests/` 中仅新用例 `:3680, :3750` 赋值），`setting?.` 短路后参数 `this.plugin.manifest.id` 不会被求值；改动前后既有用例行为一致，属惰性属性。
- 新用例断言 `open()` 先于 `openTabById('t-three-codian')`（`:3704-3707`）。

## 4. 新测试有效性（移除实现即失败）`[源码确认]`

- 分类器样本（`tests/sidebar-model.test.ts:588-599`）：28 条真实配置类消息断言 true；19 条非配置/空串 + `undefined` 断言 false。删任一正则分支或恒真/恒假都会失败（数组含 7 条正则、注释分 8 组，`src/ui/sidebar-model.ts:66-79`）。
- `resolveStatusBanner` 精确对象断言（`:601-751`）：覆盖 `!ready`（含 `checking:true && error`）、`ready && error`、`threadError`、`fallback-cli`（按原始 `fallbackReason` 分类）、`blocksVaultSend` 显式 flags；删除任一 `showSettings` 展开或 `blocksVaultRetry` 均破坏 `toEqual`。
- 视图用例 1（`:3675-3718`）：`setupView({ backendPreference: 'cli', projectId: '' })` 命中 `ObsidianT3CodeView.ts:2969-2970` 消息；断言首按钮文本为 `重试`（顺序守卫）、`.t3c-banner-settings` 存在/可见/可用/带 title、点击后 `open()` 与 `openTabById('t-three-codian')` 各一次且横幅文本不被 action error 覆盖、修正 `projectId` 并 `backendChanged()` 后横幅与设置按钮复位。移除按钮创建或 `:4640` 的 `hidden` 切换均失败。
- 视图用例 2（`:3720-3743`）：非配置 waiting 横幅下设置按钮 hidden，刷新后节点同一、首按钮仍为 `重试`。
- 视图用例 3（`:3745-3775`）：仅 CLI 重叠 Vault 横幅断言 `blocksVaultRetry: false`（`ObsidianT3CodeView.ts:4630`）使首按钮 `重试` 隐藏、设置按钮可见可点。`connectCliOnly()` 在仅 CLI 模式也写入 `fallback-cli` 阶段（`src/t3/backend-manager.ts:203-211, 228-236`），故旧逻辑 `connectionPhase === 'fallback-cli'` 会显示无效重试；该用例正是此改动的守卫。

## 5. Resolver 分支顺序与文案未变 `[亲自验证]`

- `git diff --numstat`：`ObsidianT3CodeView.ts` 8 行纯新增、0 删除；`sidebar-model.ts` 37 增 2 删。
- `sidebar-model.ts` 的 2 处删除仅为：`message: input.error || '本地 T3 Code 未连接。'` 提取为局部 `message`（文案不变，`:431-434`）；`showRetry: input.connectionPhase === 'fallback-cli'` 改为 `input.blocksVaultRetry ?? (input.connectionPhase === 'fallback-cli')`（`:466`）。分支顺序（reconnecting → !ready → uncertain → error → threadError → blocksVaultSend → waiting → failed → fallback-cli，`:423-495`）未动。
- `ObsidianT3CodeView.ts` 未删除任何字符串；两条 `blocksVaultMessage` 与所有错误消息未改。
- README 排障表引用的消息（`README.md:254-261`，如「未匹配到已注册的 T3 项目…」「请在插件设置绑定当前目录在 T3 Code 中登记的项目 ID。」「当前目录解析到了其他项目…」「无法运行 T3 CLI，请检查插件设置中的 CLI 路径。」）均保持原文；新增说明 `README.md:206` / `README.zh-CN.md:206` 与行为一致（用例 1 验证保存后自动重连）。

## 6. 11 处首按钮选择器仍命中「重试」`[源码确认 + 亲自验证]`

- DOM 创建顺序：`bannerRetryBtn`（`ObsidianT3CodeView.ts:778`）→ `bannerSettingsBtn`（`:779`，`:780-782` 加类/title/hidden）→ `bannerLinkEl`（`:783`）。
- `FakeElement.querySelectorAll` 按子节点插入顺序深度优先（`tests/sidebar-view.test.ts:416-426`），`querySelector('button')` 取首个；真实 DOM 同为文档序。故 11 处（`:1055, 1263, 1382, 1386, 1390, 1858, 1876, 1889, 2037, 2325, 2371`）恒取到 `bannerRetryBtn`；hidden 元素仍匹配选择器，不受设置按钮可见性影响。
- 所属 7 个既有用例（`:1012, 1061, 1270, 1777, 1975, 2260, 2355`）全部通过；无既有用例统计 `.t3c-banner-actions` 内按钮数量；`banner.querySelector('a')`（`:695, 705, 724`）不受新增 button 影响。
- `FakeElement.click()` 在 `disabled` 时直接返回（`:383-386`），`dispatchEvent` 调用 `onclick`（`:373-381`），与 `button()` helper（`ObsidianT3CodeView.ts:1402-1410`）配合正常。

## 7. CSS 改动影响面 `[源码确认；视觉未实测]`

- `.t3c-banner-actions` 全仓唯一消费方为 `ObsidianT3CodeView.ts:777`（`grep` `src/` 与 `styles.css`）；无其他规则引用该类；未使用/未改任何主题变量；无 `position`/`overflow`/尺寸改动。
- `styles.css:428` 由 `flex-shrink: 0` 改为 `flex-wrap: wrap; justify-content: flex-end; flex-shrink: 1; min-width: 0;`；父级 `.t3c-banner` 本就 `flex-wrap: wrap`（`:413-424`），文本 `flex: 1 1 120px; min-width: 0; overflow-wrap: anywhere`（`:427`）未变。
- 影响：宽栏单行时与原先一致（`justify-content: flex-end` 对单行、内容宽容器无视觉差异）；仅当操作区宽度不足时允许收缩并内部换行以避免溢出，属防御性改动。`[推测]` 240px 窄栏实际换行与触控尺寸未在隔离 Obsidian 实测（验证缺口）。

## 8. `isConfigurationErrorMessage` 健壮性 `[亲自验证 + 源码确认]`

- 签名 `(message?: string): boolean`（`sidebar-model.ts:82`），调用点均传 `string | undefined`（`:431, 451, 459, 492`）；`if (!message) return false;` 覆盖 `undefined/''/null/0/false/NaN`。
- 7 条正则均无 `g`/`y` 标志（`:66-79`），`test()` 不写 `lastIndex`，重复调用稳定（探针连续两次 true）。
- 异常输入探针：`undefined/null/''/0/false/NaN/{}/[]/12345` 全部返回 false 不抛错；带匹配 `toString()` 的对象返回 true；`Symbol` 抛 `TypeError`（`RegExp.test` ToString 语义）——类型签名外、现有调用方不可达。
- ReDoS：无嵌套量词，无指数回溯；但首条 `/请在插件设置绑定.*项目 ID/` 未锚定，前缀重复时呈二次扫描：500 字符常规消息 0.18ms；4.8k 字符 100 次前缀 1.88ms；14k 字符 500 次前缀 21.25ms；46k 字符 2000 次前缀 234.79ms；140k 字符 5000 次前缀 1658ms；单前缀 50k 字符 0.19ms。真实错误消息通常为短文本，风险低；若未来可能透传数十 KB 错误文本，建议加长度上限或 `typeof` 守卫并锚定首条模式。

## 9. 定向测试实跑 `[亲自验证]`

命令（PowerShell）：`npx vitest run tests/sidebar-model.test.ts tests/sidebar-view.test.ts tests/onboarding-surface.test.ts tests/t3-eval.test.ts`

- `tests/onboarding-surface.test.ts` 35 passed
- `tests/sidebar-model.test.ts` 22 passed
- `tests/t3-eval.test.ts` 112 passed（1.68s，离线）
- `tests/sidebar-view.test.ts` 50 passed
- 合计 4 文件、**219/219 通过**，耗时 9.09s。

## 10. 回归风险与验证缺口

- 无既有断言/行为回归；`showSettings` 仅 true 时写入，旧精确对象断言全部通过。
- 低风险 1：仅 CLI 模式重叠 Vault 横幅由「显示重试」改为「仅显示打开设置」（`ObsidianT3CodeView.ts:4630`）；符合意图，`README.md:259` 未描述按钮，文案仍准确。
- 低风险 2：`Invalid workspace root`、`T3 CLI 不可用`、`T3 拒绝了请求…` 等被有意归为非配置类（`tests/sidebar-model.test.ts:594-599`）；属产品口径，非回归。
- 低风险 3：分类器对 Symbol/异常 `toString` 与超长重复前缀的性能边界见 §8；仅理论风险。
- 验证缺口：CSS 换行与 `app.setting` 打开设置在真实 Obsidian 隔离库/240px 窄栏未实测（本轮仅单测 + 静态审计）。

## 11. 关键结论（Takeaways）

- 既有测试零回归：`tests/` 唯一删除行是夹具 mock 增补 `manifest.id`（惰性，`ObsidianT3CodeView.ts:1612` 仅在 `app.setting` 存在时读取）；15→22 与 47→50 均为纯新增用例。
- 新用例有真实守卫力：正/负样本表、`toEqual` 精确形状、首按钮顺序、hidden 复位、仅 CLI 无操作重试均能在实现被移除时失败。
- Resolver 分支顺序与全部消息文案未变，README 排障字符串仍有效；新增 `showSettings` 仅在 true 时出现。
- 11 处既有 `.t3c-banner-actions button` 首按钮选择器因 Retry 先于设置按钮创建而全部继续命中「重试」，7 个所属用例全绿。
- 分类器对常规/异常输入不抛错、无 `/g` 状态问题；唯一性能注意点是首条未锚定 `.*` 正则对超长重复前缀呈二次复杂度（常规消息 <1ms）。

## 12. 候选 Backlog 项与 7 维评分

| 建议项 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| R8-FU3：为 `isConfigurationErrorMessage` 增加 `typeof message !== 'string'` 守卫、锚定首条模式并补超长输入用例 | 3 | 3 | 0.9 | 3 | 1 | 1 | 1 | **8.10** | 导出函数对外健壮性，改动 3 行 + 1 个用例，成本极低 |
| R8-FU4：隔离 Obsidian 实测 240px 窄栏 `[重试][打开设置]` 与 `[重试][外链]` 换行/触控尺寸 | 3 | 2 | 0.8 | 3 | 2 | 1 | 1 | **3.60** | CSS 防御改动无自动化视觉覆盖，需真实渲染确认 |

（Priority = U × I × E × F / (D + M + R)。）

## 13. 待验证的开放问题

1. 是否需要在 `isConfigurationErrorMessage` 增加 `typeof` 守卫与首条正则锚定/长度上限？当前类型与调用点安全，但函数已导出。
2. `Invalid workspace root` 等边界消息是否应显示「打开设置」？当前被明确排除；若产品口径变化需同步正/负样本表。
3. 240px 窄栏下操作区换行与按钮触控尺寸需在隔离 Obsidian 实测（本轮未做）。
4. `blocksVaultRetry: !cliOnlyMode` 是否遗漏其他「重试无效果」场景？经查仅 CLI 模式走 `connectCliOnly` 且无 `fallbackReason`，其余 `fallback-cli` 重试会真正重连 RPC，暂未发现遗漏。
