# 09 — Obsidian 官方 API、开发者政策与社区插件审核要求研究

- **日期**：2026-12-20 · 第 1 轮 · 角色：Obsidian 生态与合规研究员
- **基线**：`feat/autonomous-dev` @ `510c56c`（release `0.3.2`，`minAppVersion` 1.7.2，`obsidian` typings 1.14.4，`eslint-plugin-obsidianmd` 0.6.0）
- **边界**：未改源码/测试/配置，未 commit/push，未读写真实 Vault；外部页面只读公开文档，未登录、未提交表单。
- **访问日期**：全部外部资料访问于 **2026-12-20**；`docs.obsidian.md` 对 WebFetch 被域名校验拦截，改用官方文档仓库 `obsidianmd/obsidian-developer-docs@663ebfc610` 的 Markdown 源（即 docs.obsidian.md 内容镜像）与 `obsidianmd/eslint-plugin@master`、`obsidianmd/obsidian-releases@48767e87e2`。

## 1 范围与来源

- 仓库证据：`manifest.json`、`versions.json`、`package.json`、`README.md`、`eslint.obsidian.config.mjs`、`.github/workflows/{ci,release}.yml`、`node_modules/obsidian/obsidian.d.ts`、`node_modules/eslint-plugin-obsidianmd/{README.md,dist/lib/**}`、`src/{main,settings-tab,settings}.ts`、`src/context/obsidian-index.ts`、`src/editing/apply.ts`、`src/skills/install.ts`。
- 官方文档（docs.obsidian.md 路径 / 源文件）：
  - `Plugins/Releasing/Submission+requirements+for+plugins`（源：`en/Community directory/Submission requirements for plugins.md`）
  - `Developer+policies`（源：`en/Community directory/Developer policies.md`）
  - `Plugins/Releasing/Plugin+guidelines`、`Plugins/Releasing/Submit+your+plugin`、`Plugins/Releasing/Release+your+plugin+with+GitHub+Actions`
  - `Community+directory` FAQ / `Manage your plugin or theme`（审核分组、scanner 忽略清单、构建命令）
  - `Plugins/User+interface/Settings`、`Plugins/Guides/Migrate+to+declarative+settings`、`Plugins/Guides/Build+a+Bases+view`、`Plugins/Guides/Defer+views`、`Plugins/Guides/Optimize+plugin+load+time`
  - `Reference/Manifest`、`Reference/TypeScript+API/{Vault/process,requestUrl}`
  - 链接前缀：`https://docs.obsidian.md/`；源文件：`https://github.com/obsidianmd/obsidian-developer-docs/tree/663ebfc610/en/`（2026-12-20）
- 官方仓库：`https://github.com/obsidianmd/obsidian-releases`（README、`community-plugins.json`）、`https://github.com/obsidianmd/eslint-plugin`（变更日志、规则树；npm 最新 0.6.0，2026-11-14）、`https://github.com/obsidianmd/obsidian-api`（typings 来源）。
- 本地实测 `[亲自验证]`（2026-12-20）：
  - `npm run lint:obsidian` → 0 errors / 1 warning：`src/settings-tab.ts:5` `obsidianmd/settings-tab/prefer-setting-definitions`。
  - `npx eslint --config eslint.obsidian.config.mjs manifest.json LICENSE package.json` → 0 problems（但现有 `lint:obsidian` 并未包含这 3 个文件）。
  - `gh release list`：tag `0.3.0/0.3.1/0.3.2` 与 `manifest.json:4` 版本一致；`community-plugins.json` 未含 `t-three-codian`（与 `docs/autonomous-dev/STATE.md` 草稿状态一致）。

## 2 审核/政策硬性要求对照表

| # | 要求（来源） | 现状与证据 | 结论 |
|---|---|---|---|
| 2.1 | 禁止混淆代码、广告、客户端遥测、自更新（Developer policies, Not allowed） | 无遥测/广告/updater；`esbuild` production 仅 minify，非混淆（`esbuild.config.mjs:16`）；README 声明无遥测（`README.md:185`） | ✅ 满足 `[源码确认]` |
| 2.2 | 网络使用须在 README 说明用什么服务、为何（Developer policies, Disclosures） | README 列明 loopback HTTP/WS 端点、回退 CLI、messages 转发给 provider、`app.t3.codes` 外链（`README.md:183`） | ✅ 满足 `[源码确认]` |
| 2.3 | 访问 Vault 外文件须在 README 清楚解释（Developer policies, Disclosures） | README 写了 runtime、CLI、taskkill、realpath（`README.md:184`），但结尾称 “No other files outside the vault are accessed”；实际 Skills 安装会向 `<workspace>/.agents/skills/<id>/SKILL.md` **写入**（`src/skills/install.ts:54-115`），而 workspace 可以是 Vault 外目录（`src/t3/workspace.ts:11-13`；`README.md:46`） | ⚠️ 披露不完整，需修 README/zh-CN `[源码确认]` |
| 2.4 | LICENSE 明确且被 GitHub 识别；不得假造版权（Developer policies; `validate-license`） | `LICENSE:1-3` MIT © 2026 T3-Codian Team；显式 lint 0 problems | ✅ 满足 `[亲自验证]` |
| 2.5 | manifest 字段、名称/id/description 规范、`isDesktopOnly` 与 Node API（Submission requirements; Manifest; `validate-manifest`） | `manifest.json:1-10` 字段齐全；id/name/description 不含禁用词、description 以句号结尾；Node API 广泛使用（`src/t3/auth.ts:1-2` 等）且 `isDesktopOnly: true`；显式 lint 0 problems | ✅ 满足 `[亲自验证]` |
| 2.6 | `minAppVersion` 应为真实最低版本；`versions.json` 与 release tag 匹配（Submission requirements; Release/Submit） | `minAppVersion` 1.7.2（`manifest.json:4`），`versions.json` 0.3.0–0.3.2→1.7.2；release tag 与 manifest 版本一致；`no-unsupported-api` 0 errors。但 1.7.2 是否仍可下调（现有 API 标注见下）未验证 | ✅ 可用；下调待验 `[亲自验证/源码确认]` |
| 2.7 | 命令 ID 不含 plugin id、无默认快捷键、清理样例代码、不在 `onunload` detach leaves（Submission requirements; Plugin guidelines） | `src/main.ts:163-184` 命令 id 为 `open-chat` 等；无默认 hotkey；无样例类名；`onunload` 仅设标志并 `super.onunload()`（`src/main.ts:187-190`） | ✅ 满足 `[源码确认]` |
| 2.8 | 不硬编码样式、不用 `innerHTML`、UI 文案 Sentence case（Plugin guidelines; `no-static-styles-assignment`; `ui/sentence-case`） | 0.3.2 已清除直接样式，改用 `setCssProps` 写 CSS 变量（`src/ui/ObsidianT3CodeView.ts:1305,1559,3417`）；无 `innerHTML`；当前中文 UI 不触发英文本地化规则，但 Roadmap 的英文 UI 会触发 `recommendedWithLocalesEn` 的 sentence-case（`README.md:220`） | ✅ 当前满足 `[源码确认]`；英文 UI 时启用规则 |
| 2.9 | 资源在卸载时清理（Plugin guidelines, Resource management） | View 内监听用 `registerEvent/registerDomEvent`（`src/ui/ObsidianT3CodeView.ts:1256-1273`）；但 `metadataCache.on('changed')` 在模块内直接注册、未走 `plugin.registerEvent`（`src/context/obsidian-index.ts:129`，用 WeakSet 防重） | ⚠️ 轻微泄漏/不合规范；与 01-B6 合并 `[源码确认]` |
| 2.10 | 设置页应支持 1.13+ 设置搜索；`prefer-setting-definitions`（Settings; 规则源码 `rule.js`; index.js:168） | 规则级别 **warn**（非 error）；官方文档明确 “Warnings don't block your submission, but we recommend addressing them”。实际影响：Obsidian 1.13+ 全局设置搜索找不到本插件任何设置；设置页本体仍通过 `display()` 正常渲染（1.7.2–1.12 也正常）。**迁移路径**：采用指南 Path B 双支持——保留现有 `display()`（`require-display` 在 minAppVersion<1.13.0 时为 warn），同时新增 `getSettingDefinitions()`；`no-deprecated-display` 仅在 minAppVersion≥1.13.0 才触发 | ⚠️ 非阻断但应修；且因 minAppVersion 1.7.2 **不能**走 Path A 直接删 `display()` `[亲自验证/文档描述]` |
| 2.11 | 官方 ESLint 本地扫描应覆盖 manifest/LICENSE/package.json（eslint 插件 README “Files linted beyond your source”） | `package.json:12` `lint:obsidian` 仅 `eslint ... src`；官方 README 指出按文件名匹配的 manifest/LICENSE/package 规则在 `eslint src` 下**静默不运行**；CI `.github/workflows/ci.yml:44` 调用的正是该脚本。直接对 3 文件运行结果 0 problems，但当前门禁漏检；另外根目录全量运行会把未跟踪 `.claude/worktrees` 纳入并报 149 errors，需在忽略列表补 `.claude`（`eslint.obsidian.config.mjs:7-18` 未含） | ⚠️ 门禁缺口，建议修 `[亲自验证/文档描述]` |
| 2.12 | 审核 scanner 行为（FAQ; Manage your plugin; L-007） | 审核分 Manifest / Releases / Source code / Build verification；scanner 取 `package.json` 第一个 `build`/`build:plugin`/`compile` 并对源码重建后与 release 产物比对；本地 `eslint-plugin-obsidianmd@0.6.0` 规则集与 GitHub master 一致（无新增未发布规则），但 L-007 记录目录 scanner 曾比本地更严格（`no-static-styles-assignment`） | ✅ 构建脚本 `npm run build` 离线确定（`scripts/sync-skills.mjs`、`esbuild.config.mjs`；release.yml:25-42 上传 main.js/manifest/styles.css）；仍以目录 Review branch 为准 `[源码确认/文档描述]` |

## 3 Obsidian 新 API（1.7.2→1.14.x）可采用机会与限制

| API / 能力 | 版本约束（obsidian.d.ts） | T3-Codian 可用点与结论 |
|---|---|---|
| **声明式设置 API**：`getSettingDefinitions()`、`getControlValue/setControlValue`、`SettingDefinition{Control,Group,List,Page,Render,Action}`、`controls`（toggle/text/textarea/dropdown/file/folder/color/number/slider）、`validate`、`visible/disabled`、`groups`、`update()/refreshDomState()` | `PluginSettingTab.getSettingDefinitions` @since **1.13.0**（d.ts:7443）；`Page.displayValue/status`、`SettingControl` 等 1.13.0–1.13.2（d.ts:8573-8920, 9166） | **最高价值**。Path B：保留 `display()`，新增定义数组。**关键陷阱**：默认 `control` 会读写 `this.plugin.settings[key]` 并调用 `saveData(this.plugin.settings)`；本插件 `data.json` 通过 `persistData` 合并保存 `sessionSnapshots/knowledgeSessions/editAuditLog`（`src/main.ts:55-66,151-156`），且有 `updateSettings` 的 backend/model/safety 副作用（`src/main.ts:70-99`）。因此**必须 override `getControlValue/setControlValue`**，走 `plugin.updateSettings({[key]: value})`；否则可能丢掉快照/审计数据或跳过重连逻辑 `[文档描述+源码确认]`。配对码行用 `render`（保持内存态）；高风险 `allowVaultNonApproval` 用 `render` + `confirmWithModal`（避免自动保存绕过确认，呼应 04-R12）；`serverUrl` 用 `validate` 校验 loopback；分组避免 “Settings” 字样。`getSettingDefinitions()` 会被索引调用，保持纯函数/无 I/O `[文档描述]` |
| **`getAllTags(cache)`** | @since **1.5.7**（d.ts:5035） | 安全可用。替换 `src/context/obsidian-index.ts:69-80` 手工合并 `metadata.tags` 与 frontmatter `tags` 的逻辑，统一 Obsidian 标签解析（含 `#` 归一化） `[源码确认/文档描述]` |
| **`FileManager.generateMarkdownLink(file, sourcePath, subpath?, alias?)`** | @since **0.12.0**（d.ts:4429） | 安全可用。`create-note + linkFrom` 现硬编码 `[[path]]`（`src/editing/apply.ts:176-190`）；改用该 API 可尊重用户的 Wikilink/Markdown 链接偏好与相对路径设置。需产品确认是否改变既有链接形态并更新测试 `[源码确认/文档描述]` |
| **`Workspace.ensureSideLeaf(type, side, options)`** | @since **1.7.2**（d.ts:10922-10930） | 在 minAppVersion 1.7.2 下安全。可替换 `openChatView` 中 `getRightLeaf(false)+setViewState+revealLeaf` 与 `opening` 竞态锁（`src/main.ts:222-244`），减少打开失败分支；需回归测试覆盖已有 leaf/并发打开 `[源码确认/文档描述]` |
| **`WorkspaceLeaf.loadIfDeferred()` / DeferredView 约定** | 文档 Defers views 标注 1.7.2；需 `requireApiVersion`（0.16.0） | 现有 `instanceof ObsidianT3CodeView` 检查符合 Deferred 指南（`src/main.ts:81-84,193-197`）。隐藏 leaf 在 `updateSettings` 遍历时会被跳过；如确需操作不可见视图可用 `loadIfDeferred()`，但官方警告会削弱启动优化，**不建议常规使用** `[源码确认/文档描述]` |
| **MetadataCache / 链接与 frontmatter 工具** | `getFrontMatterInfo` @since **1.8.7**（d.ts:5060）；`parseLinktext`、`parseFrontMatterTags` @since **1.10.0**（d.ts:6998,7011）；`parseFrontMatterAliases/Entry/StringArray` 无 `@since` 标注但可被 `no-unsupported-api` 校验 | 1.8.7/1.10.0 API 高于 1.7.2，直接调用会导致旧版本崩溃或被 lint 拦截；需 `requireApiVersion('1.10.0')` 分支。`metadataCache.fileToLinktext` 可替代 `wikilinkTarget` 处理同名消歧，同样建议先确认版本。`resolvedLinks`/`getFirstLinkpathDest` 用法正确 `[源码确认]` |
| **`Vault.process` / `FileManager.processFrontMatter` / `FileManager.trashFile`** | process @since 1.1.0（d.ts:10382）；processFrontMatter @since 1.5.7（d.ts:4450）；trashFile @since 1.6.6（d.ts:4412） | 已正确使用（`src/editing/apply.ts:152-190`），符合 Plugin guidelines 对原子写/回收站的要求，无需迁移 `[源码确认]` |
| **`requestUrl`** | 长期存在（d.ts:7841）；无 `AbortSignal`/流式/WebSocket 能力 | **不急需**。现有 `window.fetch`/`WebSocket` 支持注入 fetcher 便于单测（`src/t3/rpc-backend.ts:153`; `src/t3/connection.ts:24`），且已强制 loopback；`requestUrl` 也不能替代 WS/流式。仅当 loopback CORS 出问题时用于非流式 HTTP，并仍保留 loopback 校验 `[源码确认/文档描述]` |
| **`app.secretStorage` (`SecretStorage`)** | @since **1.11.4**（d.ts:8146-8168） | 当前 token/配对码仅内存有效是安全设计（`src/t3/auth.ts:127`），**无需引入**。未来若需持久凭据，应使用 `SecretStorage`（1.11.4 需版本守卫）而非 `data.json`/localStorage `[源码确认/文档描述]` |
| **Bases API**：`registerBasesView`、`BasesView`、`BasesQueryResult`、`BasesConfigFile` | @since **1.10.0/1.10.2**（d.ts:7283 注释；Bases 类型区 1.10+） | 高于 minAppVersion 1.7.2，必须 `requireApiVersion('1.10.0')` 守卫或提最低版本；且无公开 API 在 Bases 视图外评估任意 `.base` 文件，做 “base-row” 上下文需自建解析器。**本轮不做**；若日后做自定义会话视图，需写 ADR 并评估包体积 `[源码确认/文档描述]` |
| **Canvas** | 1.14.4 typings **无 Canvas 公开 API/类型**（仅 CSS 变量） | 只能按 JSON Canvas 文件通过 `Vault` API 读写；不得访问 `app.internalPlugins` 私有对象。可按 19 号报告思路做“只读节点上下文”，非原生 API，优先级低 `[源码确认]` |
| **`ConfirmationModal` (1.13.0) / `SettingGroup` (1.11.0) / `SettingTab.icon` (1.11.0) / `getLanguage` (1.8.7)** | 分别见 d.ts:3135, 9011, 9229, 5081 | 均高于 minAppVersion 1.7.2；当前 `ConfirmModal`/`Setting`/中文 UI 已工作正常，**不为它们提高最低版本**，可在未来升版本或 `requireApiVersion` 时采用；i18n 阶段用 `getLanguage()` 需降级默认 `zh` `[源码确认/文档描述]` |

- 其它核查：`vault.adapter` 使用点均为 `FileSystemAdapter.getBasePath()` 获取本地根路径做安全/工作区判定（如 `src/ui/ObsidianT3CodeView.ts:1779,2749,3644`），并非用 adapter 读写 Vault 内容，无不符 “Prefer Vault API” 问题 `[源码确认]`。
- `minAppVersion` 1.7.2 与现有 API：`getRightLeaf` 实际 @since 0.9.7，`trashFile` 1.6.6，`processFrontMatter` 1.5.7，`Vault.process` 1.1.0；未发现必须 1.7.2 的调用（`ensureSideLeaf` 未用；1.7.2 文档仅影响 DeferredView 行为）。是否可下调到 1.6.6 需实测确认，不建议与审核修复同批冒险 `[源码确认/推测]`。

## 4 建议 BACKLOG 任务（7 项 1–5 分；`Priority = U×I×E×F / (D+M+R)`）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 验收线索 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| B-O2 | **补齐外部写入披露**：README/zh-CN “Files outside the vault” 明确 Skills 安装写入 `<workspace>/.agents/skills/<id>/SKILL.md` 及触发条件；删除 “No other files … accessed” 绝对表述 | 5 | 3 | 5 | 5 | 1 | 1 | 1 | **125.0** | 与 `src/skills/install.ts:54-115` 一致；文档评审可核 |
| B-O3 | **补全 Obsidian lint 门禁**：`lint:obsidian` 显式纳入 `manifest.json LICENSE package.json`，`globalIgnores` 补 `.claude`/`.autonomous-dev`，CI 同步；附一次“故意改坏 manifest”负例验证 | 3 | 4 | 5 | 4 | 1 | 1 | 1 | **80.0** | 3 文件被实际 lint（非静默跳过）；全量门禁无 `.claude` 噪声 |
| B-O1 | **声明式设置双路径（Path B）**：保留 `display()`，实现 `getSettingDefinitions()`；override `getControlValue/setControlValue` 走 `plugin.updateSettings`；配对码 `render`、高风险开关确认、URL/presets `validate`；单测覆盖设置 key 与 `Settings` 字段一致、保存不丢快照/审计；更新 README“保存设置”说明 | 5 | 4 | 4 | 5 | 3 | 2 | 3 | **50.0** | `lint:obsidian` 0 warnings；1.13+ 设置搜索可命中；不得调用默认 `saveData(settings)` 丢数据；与 01-B6 合并去重 |
| B-O4 | **原生 API 小改进**：`metadataCache.on('changed')` 改由 `plugin.registerEvent` 注册；`ensureSideLeaf` 简化打开侧栏；补行为等价测试 | 2 | 2 | 4 | 4 | 1 | 1 | 1 | **21.3** | 插件禁用/重载后无残留监听；并发打开仍单 leaf；与 01-B6 合并 |
| B-O5 | **创建笔记链接尊重用户设置**：`create-note + linkFrom` 用 `fileManager.generateMarkdownLink` 替换硬编码 `[[path]]`（先产品确认） | 3 | 2 | 3 | 4 | 2 | 1 | 2 | **14.4** | 按用户 Wikilink/Markdown 偏好生成；现有编辑测试更新 |
| B-O6 | **Bases 自定义视图（探索，暂缓）**：用 `registerBasesView` 做会话/产出视图，需 `requireApiVersion('1.10.0')` 或升 `minAppVersion` | 2 | 2 | 3 | 3 | 4 | 3 | 3 | **3.6** | 先写 ADR；不引入 `.base` 解析依赖/不超 bundle 门禁 |

## 5 未验证问题

1. **桌面实机未验证**：观察环境的 Obsidian 实机版本（报告 19 提到 1.15.1）与 typings 1.14.4 的差异、1.13+ 声明式设置搜索是否索引中文 name/aliases、以及 `<1.13` 回退 `display()` 的实际渲染，均需隔离测试库验证 `[推测]`。
2. **默认 `setControlValue` 的精确持久化路径**仅由官方文档描述（“Mutates and persists `this.plugin.settings`”），未在运行时确认是否调用 `plugin.saveData(plugin.settings)`；B-O1 必须假设最坏情况并强制 override。
3. **`minAppVersion` 是否可下调**：仅按 d.ts `@since` 与 `no-unsupported-api` 未发现 1.7.2 独占 API，但 `setCssProps`/DeferredView/`FileSystemAdapter` 等未标注 `@since`，需在 1.6.6 隔离环境实测再决定。
4. **`parseFrontMatterAliases/Entry/StringArray` 的引入版本**在 d.ts 无 `@since` 标注；如采用需先让 `no-unsupported-api` 与实机验证。
5. **community.obsidian.md 上的 0.3.2 实际 scanner 结果**（Error/Warning/Recommendation 明细）无法在不登录情况下查看；本轮未登录，仅能按官方 ESLint 与历史 L-007 推断；提交扫描动作仍归用户授权。
6. **PR #67（secret scan gate）尚未合并**，可能影响 Release/审核前的自动化检查；本报告不重复 `gh-history`/`release-audit` 结论。
7. `ObsidianT3CodeView` 当前使用 `navigator.clipboard`、`window.setTimeout`、`ownerDocument` 等已符合 pop-out 指南，但多窗口（popout）场景未实机验证 `[推测]`。
