# 83 — 第 10 轮 Obsidian 官方政策与渲染风险研究（BL-007 / SEC-1）

- 日期：2026-12-20 · 角色：`r10-obsidian-policy` · 范围：公开官方文档/源码/发行说明 + 本仓库只读；未运行 Obsidian 桌面、未建测试库、未访问真实 Vault、未改源码。
- 证据等级：`[亲自验证]` 本机抓取/命令输出；`[源码确认]` 具体文件行号或 commit；`[文档描述]` 官方文档/帮助/发行说明原文（未实测）；`[推测]` 推断，待隔离库验证。
- 快照（均访问于 2026-12-20）：obsidian-developer-docs@22f4ae4b133f（2026-12-20T04:04Z）；obsidian-help@50c20c5bae84（2026-12-14）；obsidian-releases@83d805f8e094（2026-12-20）；obsidian-skills@43d0e1faa2c6（2026-12-14）；obsidian-dataview@5ad0994ff384（2025-04-08）；Templater@006dc61f6490（v2.27.0，2026-11-09）；obsidian-clipper@048e5ba7d392（1.8.6，2026-11-29）；eslint-plugin@a998a5992b7b（0.6.0）。
- 来源写法：`文档仓/路径`（blob sha 前 12 位）↔ 对应公开页面 URL；URL 与 sha 见 §9。

## 1 结论摘要

- **没有官方"AI 写入"规范**：Obsidian 开发者政策、提交要求、插件指南、帮助与 2022 版审核清单中均未检出"修改用户数据须经显式用户操作"或针对 AI 生成内容的专门条款；"用户控制写入"是 T3-Codian 自身产品原则，不是 Obsidian 硬规则。`[亲自验证][文档描述]`
- **平台侧最接近的要求**：离线/隐私优先、禁止客户端遥测与自更新、披露网络与库外访问、插件 UI 避免 `innerHTML`、帮助文档称笔记 HTML 会在渲染时被净化、插件继承 Obsidian 权限且无法按权限隔离。`[文档描述]`
- **阅读视图的主动构造**：`![[…]]` 嵌入、外部图片、`query` 搜索嵌入、Mermaid（1.13 起首次渲染需确认）、沙箱 iframe、MathJax；社区插件经 post processor / code block processor 注入执行能力（Dataview 默认启用内联 DQL；Templater 动态命令在预览模式解析）。`[文档描述][源码确认]`
- **持久化不可信 Markdown 的风险**：Vault 内容被嵌入/搜索外带、远程像素/iframe 请求、插件代码执行、未闭合 `%%` 吞掉后文、元数据/属性污染、隐藏文本承载持久化 prompt injection。`[文档描述][源码确认][推测]`
- **T3-Codian 缺口**：两条写入路径 `ObsidianT3CodeView.ts:1207,4884` 直接 `editor.replaceRange` 原样落盘；现有 `sanitizeUntrustedMarkdown` 已覆盖嵌入/图片/HTML/危险协议/非被动围栏，但**未覆盖** `%%`、Templater `<%…%>`、Dataview 内联前缀与围栏内 `=` 开头内容。`[源码确认]`

## 2 官方政策要点（引用与 URL）

| 来源 | 要点（原文/摘要） | 等级 |
|---|---|---|
| Developer policies（`en/Community directory/Developer policies.md`，sha 7d6fe7e5ee34；https://docs.obsidian.md/Developer+policies ） | 目标 "prioritizing private and offline usage"；禁止：混淆代码、动态广告、插件界面外静态广告、客户端遥测、自我安装/更新依赖；须在 README 披露：付费、账号、网络使用、访问库外文件、静态广告、服务端遥测、闭源。**无**用户数据修改/同意条款，**无** AI 条款。 | `[文档描述]` |
| Submission requirements（sha 4bfb97f3727a） | 仅 `fundingUrl`、`minAppVersion`、描述、桌面专属、command ID、移除样例代码；无安全/用户数据条款。 | `[文档描述]` |
| Plugin guidelines（sha 0af1b8425feb；https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines ） | Security："Avoid `innerHTML`, `outerHTML` and `insertAdjacentHTML`"（用户输入可含 `<script>`，改用 DOM API/`createEl`）。Vault：编辑当前笔记优先 Editor API（保留光标/选区/折叠）；后台用 `Vault.process`；frontmatter 用 `processFrontMatter`；优先 Vault API（串行、避免竞态）。 | `[文档描述]` |
| Help Plugin security（sha 42d9b58f54bf；https://help.obsidian.md/plugin-security ） | 默认 Restricted mode；"Obsidian cannot reliably restrict plugins to specific permissions or access levels… plugins will inherit Obsidian's access levels"；插件可访问文件、联网、安装程序；每个版本自动扫描并展示 safety scorecard，人工审查继续用于 popular/featured/flagged。 | `[文档描述]` |
| Help Community directory（sha 6600c9e0eab6） | Scorecard 展示插件使用的 Obsidian API（如 Vault Read/Vault Write）及 disclosures（剪贴板、外部域名请求等）。 | `[文档描述]` |
| Help HTML content（sha fd5ea49dd31f；https://help.obsidian.md/html ） | "Allowing HTML inside your notes comes with risks. To prevent malicious code from doing harm, Obsidian _sanitizes_ any HTML in your notes."；`<script>` 示例；HTML 内不渲染 Markdown；`%%` 注释优先于 `<!-- -->`。 | `[文档描述]` |
| 官方博客 future-of-plugins（2026-05-12）/ 2026-obsidian-october | 自动审查 + scorecard；计划披露 network/file system/clipboard 等能力；"The Obsidian app doesn't collect personal data, and our developer guidelines prohibit plugins from including telemetry." | `[文档描述]` |
| 否定检索：Developer policies、Submission requirements、Plugin guidelines、FAQ、2022 版 `plugin-review.md`（commit 2411878b54）、Help 各页 | 未检出 "modify user data only on explicit user action"/"consent" 表述；类似措辞只见于第三方插件 README/SECURITY.md（不作官方依据）。 | `[亲自验证]` |

补充：`obsidian-releases/plugin-review.md` 现仅为迁移存根（sha cc52177691f2），内容已移至 Plugin guidelines。`[亲自验证]` `[文档描述]`

## 3 Obsidian 渲染机制与风险面

| 构造 | 依据（URL/sha 见 §9） | 阅读视图行为与持久化风险 | T3-Codian 现状 |
|---|---|---|---|
| Vault 嵌入 `![[…]]`（笔记/标题/块/图片/音频/PDF/Canvas/列表/Base） | Help Embed files（sha 4867b733985a）；obsidian-skills `EMBEDS.md`（668851abe0f0） | 内联渲染 vault 内容；分享/导出/Publish/截屏时泄露；可递归渲染被嵌入内容 | `markdown.ts:41-46` 中性化为 `(blocked embed: …)`；**写入路径尚未调用** |
| 搜索嵌入 `query` 围栏 | Help Search（sha d5c3bf32c599）："To embed search results in a note, add a `query` code block"；Publish 不支持 | 在笔记中渲染 vault 搜索实时结果，可暴露其他笔记命中 | 不在被动语言表，围栏改写为 `text`（内容保留） |
| 图片 `![alt](url)` / `![[img]]` | Help Basic formatting syntax（1e89e1252e2b）:206-229；Embed files:56-62；changelog 1.13.4（`![200](https://…)`） | 远程图片渲染即发起外部请求（追踪像素/IP）；1.8.3 才有 "Download attachments for current file"；文档检索未见"阻止远程图片"设置（未桌面实测） | `markdown.ts:47-104` 改写为 `(blocked image)` |
| 原始 HTML / iframe | Help HTML content；Embed web pages（579338ed1d69，指导用 `<iframe src=…>`）；Release notes v0.9.5（iframe 加 sandbox）、v0.11.1（补丁 CSP frame-ancestors）、v1.14.3（修复 Slides iframe injection） | 平台净化 HTML 但允许沙箱 iframe 与部分样式标签（`<span style>`、`<u>`、`<div>`）；可远程加载/UI 伪装/隐藏内容；精确允许列表未公开 | `markdown.ts:20-22` 转义 `<`；`:223-253` 渲染后移除危险元素/属性/事件 |
| 注释 `%%` | Help Basic formatting syntax:495-523（仅编辑视图可见；"If you start a block comment and never close it, Reading view hides the rest of the note."）；Release notes v1.13（`%%%%` 修复） | 未闭合 `%%` 吞掉后文（阅读视图/导出）；隐藏文本可承载持久化 prompt injection | **未覆盖**：`sanitizeProseBlock` 只跳过行内代码/数学（`markdown.ts:118-160`） |
| 代码围栏 + post processor | `obsidian.d.ts:7244-7275`；dev docs Markdown post processing（a0951e14487f）；Release notes v1.13.0（Mermaid 首次渲染确认横幅） | 核心 `mermaid`/`query`；社区插件可注册任意语言处理器 | 非被动围栏改写为 `text`（`markdown.ts:194-212`） |
| Dataview | docs `dql-js-inline.md`（77528fa7471b）；`src/settings.ts:100-105`；`src/main.ts:66-84,255-283`；`src/ui/views/js-view.ts:15,56` | `dataview` 围栏处理器默认启用（无设置开关）；`dataviewjs` 默认关闭（`enableDataviewJs:false`）；内联 DQL `` `= …` `` 默认启用（`enableInlineDataview:true`），可读 vault 元数据；内联 JS `` `$= …` `` 需 `enableDataviewJs`+`enableInlineDataviewJs`（默认 false）；`inlineQueriesInCodeblocks:true` 默认，`<pre><code>` 内以 `=` 开头文本也被扫描 | **未覆盖**：行内代码原样保留（`markdown.ts:124-140`），围栏内容保留 |
| Templater | docs syntax/execution-command/dynamic-command/settings；`src/core/Templater.ts:74-75,463-545,578-690`；`src/utils/Utils.ts:36-38`；`src/core/parser/Parser.ts:16`；`src/settings/LocalSettings.ts:9-13` | `<% %>` 插值、`<%* %>` JS 执行（可访问 `app`）；`<%+ %>` 在阅读视图 post processor 被解析（源码：`complete_command = match[1] + match[2]` 去掉 `+`；`<%*+ … %>` 重建为 `<%* … %>` 可执行 JS，`<%+ … %>` 重建为 `<% … %>` 仅插值；未实测）；`Trigger Templater on new file creation` 默认 false（开启时有警告）；手动命令 "Replace templates in the active file" | **未覆盖**：`<%` 不匹配 `escapeHtmlLeading`；持久化后阅读视图/创建触发/手动执行可执行命令 |
| MathJax `$…$`/`$$…$$` | Help Advanced formatting syntax（56764443f995）:174-204 | 渲染 LaTeX（MathJax）；`\href`/`\style`/`\require` 等扩展风险未验证 | `markdown.ts:142-154` 原样保留 |
| Obsidian URI / 非标准协议 | Help Obsidian URI（1d252ef36a3d）:77-141（`new`/`daily`/`unique` 支持 `content`、`append`/`prepend`/`overwrite`、`clipboard`）；Release notes v0.12.12（非 `http(s)` 确认框）、v1.13.0（URI 确认对话框 + allowlist） | 点击可创建/追加/覆盖笔记或读取剪贴板；平台有确认但可被 "Don't ask again" 放行 | `markdown.ts:16,32-39,84-85` 仅允许 `https?`/`mailto`，危险协议改写为 `(blocked link)` |
| 社区 post processor 通用触发面 | dev docs Markdown post processing；`obsidian.d.ts:5852-5873,5938`；论坛帖（社区来源）forum.obsidian.md/t/…/106092 | 论坛称 `MarkdownRenderer.render` 也触发 post processor；T3-Codian 聊天/预览渲染也调用它（`markdown.ts:277`） | 渲染后 `hardenRenderedMarkdown` 不能撤销渲染期间已执行的插件代码；`[推测]` |
| 属性/元数据 | Help Properties；obsidian-skills `PROPERTIES.md`（244534b8b1d9） | 插入内容位于笔记顶部且以 `---` 开头可能成为 YAML 属性（tags/aliases/cssclasses）；Dataview 内联字段 `Key:: Value` 被索引为元数据 | 未覆盖；`[推测]` |

## 4 AI 写入笔记的相关指引（有/无）

- **无专门官方规范**：Developer policies、Submission requirements、Plugin guidelines、FAQ、Help（Plugin security、HTML content、Embed files、Basic formatting、Obsidian URI、Web Clipper Interpreter）均未提及 AI 生成内容写入笔记的净化/确认/审计要求。`[亲自验证][文档描述]`
- **间接相关（官方）**：
  - Help Connectors（sha e5803576d113，https://help.obsidian.md/connectors ）：官方 agent 集成；称 agent 可 "Write notes in Obsidian Flavored Markdown, with wikilinks, embeds, callouts, and properties"；隐私："Obsidian Connectors don't send anything by themselves. When an agent uses them, the notes it reads become part of the conversation and are processed by the AI model you use. Review your agent's privacy policy before you point it at a vault with sensitive notes."`[文档描述]`
  - 官方 `obsidian-skills` 的 `obsidian-markdown/SKILL.md`（sha ebd2abdf6d3f）：指导 agent 写 frontmatter、`![[embed]]`、callout、wikilinks，并要求 "Verify the note renders correctly in Obsidian's reading view."；无不可信内容净化指引。`[文档描述]`
  - Web Clipper Interpreter（Help sha 86432b9bdbc0；obsidian-clipper `src/utils/interpreter.ts:642-661,722`、`src/utils/obsidian-note-creator.ts:66-92`）：prompt 响应作为 Markdown 字符串，经用户模板/过滤器（`escape_md`、`strip_tags`、`remove_html`、`blockquote` 等）后通过 `obsidian://new?…&content=` 或剪贴板写入；未见对模型输出的 Markdown 净化；隐私警告第三方模型提供方条款、Obsidian 不收集请求数据；1.13 起 URI 有确认对话框。`[源码确认][文档描述]`
  - 官方 HTML 净化仅发生在渲染层（HTML content）；写入 `.md` 的原始文本不变。`[文档描述]`
- **结论**：官方立场是离线隐私优先 + 平台层 HTML 净化/协议确认 + 由用户选择 agent 并自负其隐私条款；没有可引用的"AI 输出安全写入"官方规范。T3-Codian 的净化属于产品自身安全边界。

## 5 对 T3-Codian 设计的启示与可安全声明

- **现状**：写入路径 `ObsidianT3CodeView.ts:1207`（历史回复）、`:4884`（整条回复）直接 `editor.replaceRange`；预览 `:1166` 与聊天 `:5078` 走 `renderSafeMarkdown`（`markdown.ts:259-296`）。写入应复用 `sanitizeUntrustedMarkdown`，保持"预览 = 落盘"。`[源码确认]`
- **建议补强**：① `%%` 注释（含未闭合）转义/中性化；② Templater `<%…%>`（至少 `<%*`/`<%+`/`<%*+`）转义为 `&lt;%`；③ Dataview 行内代码以 `=`/`$=` 开头、围栏内容首行 `=`（`inlineQueriesInCodeblocks:true`）；④ 为 `query` 围栏补测试；⑤ 超长（>40,000）不得 raw 回退，改用 inert 纯文本（如 `text` 围栏或转义）或拒绝并提示。`[源码确认][文档描述]`
- **保留**：`![[…]]`、图片、原始 HTML、危险协议、非被动围栏阻断；保留普通 Markdown、`https?`/`mailto`、被动语言代码与数学公式（除非后续实测 MathJax 风险）；中性化时 Notice 报告数量；保留 Ctrl+Z 撤销。`[源码确认]`
- **纵深**：`hardenRenderedMarkdown` 保留，但不能替代写入前净化（post processor 可能在 `MarkdownRenderer.render` 期间已执行；异步 post processor 与 harden 的时序待验证）。`[推测]`
- **可安全声明（README/CHANGELOG）**：
  - 可写："插入回复/历史回复前会中性化不安全 Markdown 构造（Vault 嵌入、图片、原始 HTML、危险链接协议、非被动/可执行代码围栏、注释等）并提示；保留普通 Markdown 与 Ctrl+Z 撤销。"
  - 可写："净化由插件在写入前完成，不依赖 Obsidian 官方净化器；Obsidian 对笔记 HTML 的净化发生在渲染时，不改变文件内容。"
  - 可加限制："若 vault 安装了会执行代码的社区插件（如 Dataview/Templater）且用户启用了其 JS 功能，仍可能对未可信内容执行；Obsidian 明示无法按权限隔离插件。"
  - **不可写**："Obsidian 官方要求/推荐"；"完全防止 XSS/注入/恶意插件"；"使用 Obsidian 官方 sanitizer"；"已阻断所有社区插件后处理器"。
  - 同步 `README.md:238` / `README.zh-CN.md:238` 与 `:199`：现文 "Sanitized rendering… Very large replies fall back to plain text" 仅覆盖渲染路径；BL-007 合并后应改为覆盖"渲染与插入"，避免绝对化。

## 6 关键要点（3–5 条）

- 官方无 AI 写入专门规范，也无"显式用户操作"硬规则；"用户控制写入"是 T3-Codian 自身定位，不应写成 Obsidian 要求。`[亲自验证][文档描述]`
- 不可信 Markdown 持久化后的主要风险来自渲染时的主动构造：嵌入/搜索查询、远程图片/iframe、非被动围栏、社区插件 post processor（Dataview/Templater）、未闭合 `%%` 注释。`[文档描述][源码确认]`
- 现有 `markdown.ts` 覆盖嵌入/图片/HTML/危险链接/非被动围栏，但漏掉 `%%`、Templater `<%…%>`、Dataview 内联前缀与围栏内 `=` 开头内容；两条写入路径目前完全绕过 sanitizer。`[源码确认]`
- 修复方向：写入前定向中性化 + Notice + 撤销；超长不得 raw 回退；README 只声明实际覆盖的构造与限制。`[源码确认]`
- Obsidian 自身对非标准 URI 用确认对话框、对 Mermaid 用首次渲染确认横幅，说明"危险构造提示"与平台模式一致。`[文档描述]`

## 7 建议 BACKLOG 任务（7 项 1–5 分；Priority = U×I×E×F / (D+M+R)）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| P1（并入 BL-007 或紧随） | 扩展 `sanitizeUntrustedMarkdown` 覆盖 `%%`、Templater `<%…%>`、Dataview 内联/围栏 `=` 前缀并补测试 | 4 | 4 | 5 | 5 | 2 | 1 | 1 | **100.0** | 官方/源码确认这些构造可隐藏后文或触发插件执行，改动集中在纯函数 |
| P2 | 隔离测试库实测渲染向量（外部图片请求、iframe、`%%`、MathJax `\href`、Dataview 内联、Templater 动态、`MarkdownRenderer.render` 是否触发插件 post processor） | 4 | 3 | 5 | 5 | 2 | 1 | 1 | **75.0** | 当前均为文档/源码推断，缺桌面实测证据 |
| P3 | README/CHANGELOG 安全声明与官方政策对齐（预览/写入一致、去绝对化、第三方插件限制） | 3 | 3 | 5 | 5 | 1 | 1 | 1 | **75.0** | 避免把产品边界写成 Obsidian 官方要求或绝对安全承诺 |
| P4（若 BL-007 未含） | 插入前确认/中性化 Notice 与撤销验证 | 3 | 3 | 4 | 5 | 1 | 1 | 1 | **60.0** | 与 Obsidian 对非标准 URI/Mermaid 的确认模式一致，提升用户知情 |

## 8 待验证问题

1. 桌面 Obsidian（当前 1.14.x）阅读视图对中性化后各构造的实际表现：远程图片是否自动请求、iframe 沙箱行为、未闭合 `%%` 是否吞掉后文、`%%%%` 修复的版本边界。
2. `MarkdownRenderer.render` 是否触发社区插件 post processor（论坛称是；T3-Codian 聊天/预览渲染 `markdown.ts:277` 是否会被 Dataview/Templater 处理）；`sourcePath=''` 是否使 Templater 动态命令提前返回（源码 `Templater.ts:481-489` 无文件时 return）。
3. MathJax 在 Obsidian 中是否允许 `\href`/`\style`/`\require` 等 TeX 扩展；`$…$` 是否需要进一步中性化。
4. Dataview `inlineQueriesInCodeblocks:true` 是否会让 `text` 围栏内首行 `=` 触发内联 DQL；行内 DQL 在 `sourcePath=''` 下能读哪些数据。
5. Templater `<%*+ %>`/`<%+* %>` 是否在阅读视图实际执行 JS（源码推断：动态命令重建为 `<%* … %>`，`Templater.ts:507` + `Parser.ts:16`）。
6. Obsidian 是否有核心设置/未来版本可阻止远程图片加载（当前 Settings 帮助页未见）。
7. Obsidian HTML 净化的精确允许列表（iframe、style、img、a 协议等）是否公开/稳定、是否随版本变化。

## 9 来源清单（均访问于 2026-12-20）

- 官方开发者文档 obsidianmd/obsidian-developer-docs@22f4ae4b133f（https://docs.obsidian.md ）：`en/Community directory/Developer policies.md`（7d6fe7e5ee34，https://docs.obsidian.md/Developer+policies ）；`Submission requirements for plugins.md`（4bfb97f3727a）；`Plugin guidelines.md`（0af1b8425feb，https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines ）；`Frequently asked questions.md`（5ce1affa0b79）；`en/Plugins/Editor/Markdown post processing.md`（a0951e14487f）；`en/Reference/TypeScript API/sanitizeHTMLToDom.md`（14aaa3653ea4）；`en/Plugins/User interface/HTML elements.md`（24126d32fcbb）；`en/Community directory/Community directory.md`（d6f093864532）、`Manage your plugin or theme.md`（fa60a706339c）。
- 官方帮助 obsidianmd/obsidian-help@50c20c5bae84（https://help.obsidian.md ）：`en/Editing and formatting/HTML content.md`（fd5ea49dd31f，https://help.obsidian.md/html ）；`en/Extending Obsidian/Plugin security.md`（42d9b58f54bf，https://help.obsidian.md/plugin-security ）；`en/Linking notes and files/Embed files.md`（4867b733985a，https://help.obsidian.md/embeds ）；`en/Editing and formatting/Embed web pages.md`（579338ed1d69）；`en/Editing and formatting/Basic formatting syntax.md`（1e89e1252e2b）；`en/Editing and formatting/Advanced formatting syntax.md`（56764443f995）；`en/Editing and formatting/Obsidian Flavored Markdown.md`（6a5ce5eb5390）；`en/Plugins/Search.md`（d5c3bf32c599）；`en/Extending Obsidian/Obsidian URI.md`（1d252ef36a3d）；`en/Extending Obsidian/Connectors.md`（e5803576d113，https://help.obsidian.md/connectors ）；`en/Obsidian Web Clipper/Interpreter.md`（86432b9bdbc0）；`en/Obsidian Web Clipper/Filters.md`（e10348148167）；`en/Extending Obsidian/Community plugins.md`（093d4b7d5a2e）；`en/Extending Obsidian/Community directory.md`（6600c9e0eab6）；`en/User interface/Settings.md`（4e8482fa6c69）；`Release notes/v0.9.5.md`（78e749afd0cd）、`v0.11.1.md`（f3171957453a）、`v0.12.12.md`（a0a936356d29）、`v1.13.0.md`（dbbae1268fab）、`v1.14.3.md`（d7d288b13626）。
- obsidianmd/obsidian-releases@83d805f8e094：`plugin-review.md`（cc52177691f2，迁移存根）；2022 版（commit 2411878b54，blob f104f5eb09a7）。
- obsidianmd/obsidian-skills@43d0e1faa2c6：`plugins/obsidian/skills/obsidian-markdown/SKILL.md`（ebd2abdf6d3f）、`references/EMBEDS.md`（668851abe0f0）、`PROPERTIES.md`（244534b8b1d9）。
- 官方站点/博客：https://obsidian.md/blog/future-of-plugins/ （2026-05-12）；https://obsidian.md/blog/2026-obsidian-october/ ；https://obsidian.md/changelog/2026-07-30-desktop-v1.13.4/ ；https://obsidian.md/changelog/2025-01-30-desktop-v1.8.3/ ；https://obsidian.md/security 。
- 社区插件/官方开源：blacksmithgu/obsidian-dataview@5ad0994ff384：`docs/docs/queries/dql-js-inline.md`（77528fa7471b）、`docs/docs/annotation/add-metadata.md`（103b1e239682）、`src/settings.ts`（8998d93bb439）、`src/main.ts`（c60c74c2108d）、`src/ui/views/js-view.ts`（e28772995733）、`src/ui/views/inline-view.ts`（73b6429a97c5）；SilentVoid13/Templater@006dc61f6490：`docs/src/syntax.md`（710df737fabd）、`commands/execution-command.md`（1699580ed7d1）、`commands/dynamic-command.md`（8d42b7e9e220）、`settings.md`（16fa5b174b82）、`src/core/Templater.ts`（7bf50871a314）、`src/utils/Utils.ts`（c923a2cb1e1f）、`src/core/parser/Parser.ts`（93d2b0724e0e）、`src/settings/LocalSettings.ts`（78482ee5e480）；obsidianmd/obsidian-clipper@048e5ba7d392：`src/utils/interpreter.ts`（7243e5b9bceb）、`src/utils/obsidian-note-creator.ts`（350c60c86279）。
- obsidianmd/eslint-plugin@a998a5992b7b：`docs/rules/no-forbidden-elements.md`（c9b1774b0830）、`docs/rules/prefer-create-el.md`（0438f578e4db）。
- 社区来源（非官方，仅作旁证）：Obsidian Forum "Expose associated `View` in `MarkdownPostProcessor`" https://forum.obsidian.md/t/expose-associated-view-in-markdownpostprocessor/106092 （称 `MarkdownRenderer.render` 也会触发 post processor）。
- 本仓库：`src/ui/markdown.ts:1-296`；`src/ui/ObsidianT3CodeView.ts:1166,1207,4884,5078`；`README.md:199,238`；`README.zh-CN.md:199,238`。
