# 84 — 竞品研究：AI 回复插入笔记时的净化、预览与确认（R10 / BL-007 / SEC-1）

> 日期：2026-12-20 · 角色：`r10-competitor-insert` · 只读公开源码/文档/Issue；未安装或运行竞品，未登录外部账号、未发 Issue/PR、未读写真实 Vault；外部内容仅作资料，未复制任何代码（AGPL-3.0 的 Copilot/Khoj 与 Smart Plugins License 的 Smart Connections/Smart Chat 均只提炼机制）。
> 基线：T3-Codian `feat/autonomous-dev` @ `8af4150`；两条插入路径原样写入（`src/ui/ObsidianT3CodeView.ts:1197-1211,4869-4887`），`renderSafeMarkdown` 仅用于侧栏渲染（`:1166,5078`）`[源码确认]`。本地净化器缺口与威胁模型见报告 82/85，官方政策见 83，UX 文案见 88；本报告只补竞品与插入 UX 证据。
> 证据等级：`[亲自验证]`=本轮 `gh api`/读取实测；`[源码确认]`=具体文件与行；`[文档描述]`=文档/README/Issue 原文；`[推测]`=推断。GitHub API 本轮多次 TLS 超时；所列 commit 均由 `gh api repos/<repo>/commits?per_page=1` 实际取得（2026-12-20），未能取得的来源已注明。

## 1. 结论摘要

- **行业现状：写入前净化是空白**。5 个 Obsidian 竞品中没有一个在“插入/粘贴回复到笔记”时做安全中性化：净化只存在于显示层（Copilot 的 Dataview 围栏转义/`?no-dataview`、Khoj 的 DOMPurify+图片 src 白名单、Claudian 的原始 HTML 转义+插件围栏占位）。Copilot“Insert / Replace at cursor”只跑 `cleanMessageForCopy`（去 `<think>`/工具标记/多余空行）；Khoj“Paste Message to File”与 Text Generator 流式写入均原样落盘 `[源码确认]`。
- **普通“插入回复”无竞品弹确认框**：Copilot 直接插入 + Notice；Khoj 静默插入；Text Generator 每 200ms 流式写入；只有 Claudian 的独立 Inline Edit（不是聊天回复）提供编辑器内 Diff 预览 + Accept/Reject（Enter/Esc），且其聊天回复工具栏未发现“插入回复”动作 `[源码确认]`。
- **反模式（Khoj 写模式）**：`fileAccessMode='write'`（默认 `read`，聊天工具栏循环切换）时，模型回复结束即把带 `~~旧~~ ==新==` 标记的内容 `vault.modify` 写进笔记，随后才显示 Apply/Cancel；Apply 对整个文件删 `~~…~~` 与**所有** `==`，Cancel 用备份覆盖（会盖掉用户之后的手改），且不走编辑器撤销栈 `[源码确认]`（未实机）。
- **对 T3-Codian**：SEC-1 最小契合方案 = 两条路径共用“落盘中性化”（契约以 82/85 为准）+ 计数 Notice + 保留“复制整条回复 Markdown”原文逃生口 + Ctrl+Z；不引入 Modal/Widget/新依赖，守 6,795 B 余量（报告 87）。Notice 文案与 88 建议一致，本报告不另起一套 `[推测]`。

## 2. 竞品对比表

| 产品（版本 / commit） | 入口与写回方式 | 写入前净化 | 预览 / 确认 | 撤销 / 提示 | 证据 |
|---|---|---|---|---|---|
| **Obsidian Copilot** 4.2.0（`49a8c7d`，2026-12-19，AGPL-3.0） | 聊天回复工具栏“Insert / Replace at cursor”→`insertAtCursor`→`insertIntoEditor`：有选区则替换，否则光标处插入；Quick Ask 面板分“Insert at cursor”/“Replace selection”；V3 聊天与自定义命令弹窗同用 `insertIntoEditor` | 仅 `cleanMessageForCopy`：去 think 标签、`<writeFile>` XML、工具调用/推理注释、压缩 3+ 换行；**无**嵌入/图片/HTML/围栏/协议处理 | 无确认；仅 Replace 有 `replaceGuard`（校验同一 leaf/editor/file/range，且选区文本未变，否则拒绝并提示重新选择） | CM6 `dispatch`（失败回退 `editor.replaceRange`）+ 选区移到插入末尾 → 编辑器撤销；Notice “Message inserted into the active note.” / “Inserted” / “Replaced” / “Cannot replace. Please reselect and try again.” | `apps/obsidian/src/utils.ts:562-664`、`agentMode/ui/AgentMessageActions.tsx`、`components/quick-ask/QuickAskPanel.tsx:160-200`、`editor/replaceGuard.ts:10-47,114-210`、`docs/chat-interface.md`、`docs/custom-commands.md:59-76` |
| 同上（显示层，供对照） | 聊天/Quick Ask 渲染 | 仅显示：`preprocessAIResponse` 把 `dataview`/`dataviewjs`/`tasks` 围栏改成 `text`/`javascript`；Agent Chat 用 `?no-dataview` sourcePath 标记，只显式执行 DQL（`.block-language-dataview`），不跑 `dataviewjs` | — | — | `utils/markdownPreprocess.ts:16-32`、`utils/renderMarkdown.ts:26-55`、Issue #3988（2026-11-02，closed） |
| **Smart Connections** 4.7.2（`fae814c`，2026-12-17）+ **Smart Chat**（HEAD `08e4e68`，仓库 pushed 2026-07-05）；Smart Plugins License | 未发现 AI 回复插入：Smart Chat 回复只有“复制原始 Markdown”按钮（`Notice('Copied to clipboard')`）；Smart Connections 拖拽结果到笔记用 Obsidian 原生 `dragManager.dragLink`（wikilink），命令“Insert: Connections codeblock”`editor.replaceSelection`，Copy as links 走剪贴板 | 无（Smart Chat 渲染直接 `MarkdownRenderer.render` 原文，未净化；写入/复制均原文） | 无（拖拽手势本身即操作） | 原生拖拽/编辑器撤销；复制/事件 Notice | `obsidian-smart-connections/src/actions/env/insert_connections_codeblock.js`、`.../connections-list/copy_as_links.js`、`obsidian-smart-env/src/utils/register_item_drag.js`、`smart-chat-obsidian/src/components/message_assistant.js` |
| **Text Generator** 0.8.7 / 0.8.11-beta（`2a11031`，2026-08-06，MIT） | 模板/命令生成；模式 `insert`/`replace`/`stream`（模板 frontmatter `mode` 或默认 insert）；`insertStream` 每 200ms `replaceRange` 写入，结束 `replaceAllWith` 替换流式片段；`createToFile(s)` 新建笔记；另有剪贴板 | 无；可选 `wrapInBlockQuote` 把输出包成 `> [!ai]+ AI` callout（不阻止 callout 内嵌入/图片） | 无预览、无确认；依赖用户撤销 | 编辑器 API → Ctrl+Z；剪贴板 Notice “Generated Text copied to clipboard”；错误 `Notice("TG Error: …", 8000)`，可选把 PrettyError/ANSI 转 HTML（`innerHTML`）追加到编辑器 `contentDOM`（不落盘） | `src/scope/content-manager/md.ts:68-80,197-370`、`src/services/text-generator.ts:165-265`、`src/main.ts:612-660` |
| **Claudian** 2.3.61（main `0a416f8`，2026-12-20，MIT） | 聊天回复工具栏为复制/分支/回退等，未发现插入回复；写笔记路径为 Inline Edit 命令（选区→替换，光标→插入）：CodeMirror 内嵌 widget 显示渲染态 Diff 预览 + Accept/Reject（Enter/Esc）；接受后 `editor.replaceRange(text, from, to)`；另有 Agent 工具按 Provider 权限模式直接改文件 | 接受文本原文；Inline Edit 预览 `MarkdownRenderer.render` + `replaceImageEmbedsWithHTML`（**未用**聊天渲染的 `escapeRawHTMLTags`/围栏占位）；聊天渲染才做 HTML 转义 + 插件围栏占位符（防 Dataview/Templater 等 code-block processor 派发） | 有（内嵌 widget，非弹窗）；提交/预览/接受前校验源文档与选区未变，否则 Notice 拒绝 | `editor.replaceRange` → Ctrl+Z；Notice “Inserted”（光标）/“Edit applied”（选区）/“Inline edit was not applied because the source document or selection changed.” | `src/features/inline-edit/ui/InlineEditModal.ts:797-817,844-862,1089-1108`、`inlineEditMarkdownPreview.ts:23-48`、`inlineEditCommand.ts:18-66`、`chat/rendering/markdown/{MarkdownContentRenderer.ts:386-418,markdownHTML.ts,DisplayOnlyCodeFences.ts}`、`MessageActions.ts` |
| **Khoj** 2.0.0（`df727c9`，2026-12-20，AGPL-3.0） | 聊天回复按钮“Copy Message to Clipboard”“Paste Message to File”（`pasteTextAtCursor`：有选区 `replaceSelection`，否则 `replaceRange` 光标处）；写模式（默认 `read`，工具栏循环 `none→read→write`）下模型 edit block **自动**应用：`vault.modify` 写入带 `~~旧~~ ==新==` 的预览内容，再显示 Apply/Cancel | 粘贴文本取自消息文本（流式路径为 `rawResponse`，重放路径先经 DOMPurify 与 `transformEditBlocks`），但**无**针对 Markdown 嵌入/图片/围栏/协议的中性化；渲染层另做 DOMPurify → `MarkdownRenderer` → 删除 src 非 `app:`/`data:`/`https://generated.khoj.dev` 的 `<img>` → 再 DOMPurify | 粘贴无确认；edit block 为“先写后确认”（Apply 去除 `~~…~~` 与全部 `==`；Cancel 恢复 `fileBackups` 备份） | 粘贴走编辑器 API（可 Ctrl+Z）但无 Notice；edit block 走 `vault.modify`，无编辑器撤销，仅以状态文字提示（“Changes applied successfully”/“Changes cancelled successfully”与摘要），不使用 Notice | `src/interface/obsidian/src/chat_view.ts:81,109,278-325,629-662,844-875,1383-1405,2227-2395`、`utils.ts:560-590`、`interact_with_files.ts:636-676,687-870` |
| **Agent 产品**（Claude Code / Codex / Cursor） | 非笔记插入场景：以工具写文件，IDE/终端显示 Diff，权限审批或 checkpoints/rewind 回退 | 不适用 | 编辑走审批/Diff；Claude Code、Cursor 支持 checkpoint 回退（仅工具编辑） | 回退/撤销 | 转引第 1 轮报告 14（其引用 `code.claude.com/docs/en/*`、`openai/codex`、`cursor.com/changelog/1-7`）；本轮网络未能重新抓取，标 `[文档描述]` |
| **T3-Codian 基线**（`8af4150`） | 整条回复 `corner-down-left` 按钮与历史回复选择器（Enter/按钮）→ `editor.replaceRange(text, getCursor())`（不替换选区）；复制按钮复制原文 | 无（写入原文）；侧栏渲染走 `renderSafeMarkdown` | 无（历史回复选择器有渲染态预览；无写入前确认） | Ctrl+Z；Notice“已插入…（Ctrl+Z 可撤销）”；历史回复选择器校验目标笔记/编辑器未切换 | `ObsidianT3CodeView.ts:1197-1211,4858-4887`、`markdown.ts`、`history-replies.ts` |

## 3. 插入 / 确认 / 净化机制分析

### 3.1 用户点击“插入回复”时的预期

- **即时、精确、可撤销**：把可见回复的 Markdown 放到光标处，焦点回到编辑器，Notice 确认并提示 Ctrl+Z；无竞品为普通插入弹确认框（Copilot/Khoj/Text Generator 均无；Claudian 仅在专用 Inline Edit 中要求 Accept）`[源码确认]`。
- **不替换未要求的内容**：Copilot 在存在选区时把“Insert”变成替换（标签“Insert / Replace at cursor”），Quick Ask 则拆成两个按钮并用 `replaceGuard` 防陈旧选区；Khoj 有选区时 `replaceSelection`。T3-Codian 当前只插入不替换选区，语义更安全 `[源码确认]`。
- **“所见即所得”的期待**：侧栏显示的是净化后的渲染（`(blocked embed)`、` ```text `），若插入落盘的是原文，用户会误判（报告 85 §1.2）。反过来，若插入被中性化，用户需要知道“改了什么、原文在哪”——现有“复制整条回复 Markdown”按钮正好是原文逃生口 `[推测]`。

### 3.2 何时需要确认 vs 静默中性化 + Notice

- **无需确认（推荐主路径）**：普通插入是用户显式点击/Enter、非破坏性、Ctrl+Z 可撤销，且中性化已消除危险构造；与全部竞品的即时插入一致，也符合报告 88 主方案 A（不打断键盘流）。发生中性化时用插入后 Notice 报告处数 + 撤销提示 `[推测]`，与 88 文案一致。
- **需要确认的边界**：(a) 破坏性替换（若未来增加 Replace selection：至少 `replaceGuard` 式陈旧校验，选区非空时再考虑确认）；(b) 内容几乎整段无法安全保留（如 >40k 字符或大量危险构造导致正文不可读）——报告 85 建议 fail-closed 拒绝 + Notice，优于“确认后原样写入”；(c) 目标位于 frontmatter/代码块内（上下文守卫，见 85）`[推测]`。
- **反例（Khoj）**：先写带 diff 标记的正文再让用户 Apply/Cancel，确认前笔记已变更（同步/版本控制/导出都会看到），中途关闭 Obsidian 会留下 `~~`/`==` 标记；Apply 对整个文件删除所有 `==`（会误删用户高亮）；Cancel 用备份覆盖会丢失用户期间编辑；绕过编辑器撤销栈 `[源码确认]`（未实机）。这印证“确认必须发生在写入之前”。
- **预览**：竞品中只有 Claudian 的独立 Inline Edit 提供预览，代价是 CodeMirror widget + Diff 渲染，与 6,795 B 余量不匹配（报告 87）；普通插入不需要预览 `[推测]`。

### 3.3 净化位置：显示层 vs 落盘层

- 所有竞品的净化都在显示层：Copilot（Dataview 围栏转义 + `?no-dataview` + 只执行 DQL）、Khoj（DOMPurify + 图片 src 白名单）、Claudian（`escapeRawHTMLTags` + 插件围栏占位符，仅聊天渲染）。这些机制对侧栏有意义，但**不覆盖写入**；Khoj 复制/粘贴的是消息文本，Copilot 插入的是 `cleanMessageForCopy` 结果 `[源码确认]`。
- 社区证据：Copilot #3988（2026-11-02，closed，`[文档描述]`）——用户报告回复代码块首行以 `=` 开头时 Dataview 把整块当内联查询并把报错追加到回复，源码注释 `utils/renderMarkdown.ts:26-33` 确认以此为动机加入 `?no-dataview` 修复；#3735（2026-10-20，closed，`[文档描述]`）——用户报告 Agent 生成 `dataviewjs` 仪表盘笔记后无法打开/渲染。插件围栏在真实 Vault 中的后果来自 Issue 报告与源码注释，本轮未实机复现（`[推测]`），但足以说明落盘净化不是过度设计。
- T3-Codian 现有 `sanitizeUntrustedMarkdown` 是“面向渲染”的净化器，报告 82/85 已实测出数学 `$`、嵌套图片/链接、容器围栏、Templater `<% %>`、行内 Dataview、`>40k` 回退等绕过；因此本报告不建议直接把它当落盘净化器复用，而应遵循 82/85 的落盘契约 `[亲自验证/源码确认]`（转引 82/85）。

### 3.4 过严与过松的风险

- **过严**：误伤被动语言代码块、带属性/大写的围栏、行内代码、数学公式、安全 `https?`/`mailto` 链接、脚注定义与本地图片/嵌入（报告 82 已列误伤清单）；若默认把整段回复包进 blockquote（Text Generator `> [!ai]+ AI`）会改变文档结构且不阻止内部嵌入。T3-Codian 现净化器阻断所有图片/嵌入，属安全取舍，但应以 Notice 计数 + 复制原文补偿 `[源码确认/推测]`。
- **过松**：持久化 `![[embed]]`（阅读/同步/导出时外带笔记内容）、远程图片像素、插件围栏（`dataviewjs`/`dataview`/`templater`/`mermaid` 等）、原始 HTML、`javascript:`/`file:`/`obsidian:`/`data:` 协议、引用式链接定义、Templater `<% %>` 与 Dataview 内联 `` `$=` ``（报告 82/83/85）。语义层的持久化 prompt injection 无法靠语法中性化根除，仍依赖上下文信封把 Vault 当不可信数据（ADR-0004）`[推测]`。

## 4. 可借鉴与不采纳

| 借鉴（机制，不抄代码） | 来源 | 适配 T3-Codian |
|---|---|---|
| 插入后 Notice + 撤销提示 | Copilot（“Message inserted into the active note.”/“Inserted”/“Replaced”）、Claudian（“Inserted”/“Edit applied”）、T3-Codian 现有 | 保持无弹窗；有中性化时按 88 文案加“已中性化 N 处不安全内容”；无中性化保持原文案 |
| 替换操作的陈旧选区守卫 | Copilot `replaceGuard`（leaf/editor/file/range/content 校验）、Claudian stale source 检查 | 历史回复选择器已有目标校验（`:1201-1206`）；未来若加“替换选区”直接采用同思路 |
| 保留原文逃生口 | Copilot 独立 Copy 按钮；T3-Codian 已有“复制整条回复 Markdown” | 不变；文档说明“插入会中性化，复制可得原文” |
| 显示层与落盘层分离 | Copilot 显示层 Dataview 处理、Claudian 围栏占位符/HTML 转义 | 侧栏渲染维持现状（报告 82/83 另有评估）；落盘使用独立中性化入口 |
| 编辑器内预览 + Accept/Reject | Claudian Inline Edit（非模态 widget） | 不采纳：bundle 余量不足且普通插入无需预览 |
| 插件围栏占位符（渲染期） | Claudian `prepareDisplayOnlyCodeFences` | 可作 SEC-7 的参考；不在 SEC-1 范围 |

| 不采纳 | 原因 |
|---|---|
| Copilot/Khoj/Text Generator 的原样写入 | 正是 SEC-1 要修的缺口；侧栏净化与落盘不一致 |
| Khoj“先写后确认” edit block | 确认前已修改笔记；Apply 全文件去 `==`、Cancel 覆盖后续编辑、无撤销栈 |
| Text Generator 流式直写 + `innerHTML` 错误注入 | 用户误以为已定稿；`innerHTML` 违反 Obsidian 插件指南（报告 83） |
| 整段 blockquote/callout 包裹作为安全手段 | 改变结构、不阻止内部嵌入；仅可作可选呈现风格 |
| 每次插入弹确认 Modal | 与竞品及用户预期不符，打断键盘流；仅在破坏性替换/不可安全保留时考虑 |
| 复制 AGPL-3.0 / Smart Plugins License 代码 | 许可证不兼容；仅学习方法与机制 |

## 5. 对 T3-Codian 的建议（供 Wave B 契约参考）

1. **两条路径统一走落盘中性化**：`ensureRowActions` 插入按钮与 `insertReplyFromPalette` 在 `replaceRange` 前调用同一纯函数（契约与向量以报告 82/85 为准；保留现有导出/测试形状不变，新增独立导出）；中性化计数由函数内部事件计数，不用字符串比较（报告 82 §1.7）`[源码确认/推测]`。
2. **无弹窗、无新依赖**：仅纯字符串逻辑；不新增 Modal/Widget/样式；`main.js` 增量须守 6,795 B 余量（报告 87）`[推测]`。
3. **Notice**：`N>0` 时用 88 的精确文案（含“已中性化 N 处不安全内容，Ctrl+Z 可撤销”）；`N=0` 保持现有文案；不改变现有按钮 `title`/`aria-label`（88 建议）`[文档描述]`。
4. **超长与不可安全保留**：`>40,000` 字符不得回退为原文写入（报告 82/85）；采用 fail-closed 拒绝 + Notice 或整体惰性围栏，由 82/85/契约定稿 `[推测]`。
5. **保留“复制整条回复 Markdown”原文按钮**，并在 README 隐私/安全边界说明“插入会中性化不安全构造、复制可得原文、Ctrl+Z 可撤销”（与 88 文档改动合并）。
6. **测试**：覆盖两条路径、无危险内容原样写入、混合内容计数 Notice、被动围栏/数学/行内代码/安全链接不被误伤、危险构造被中性化、>40k 安全处理、目标切换取消（历史回复）；桌面/隔离库实测列为验证缺口，不宣称已验证 `[推测]`。

## 6. 来源清单（访问日期均为 2026-12-20）

| 来源 | 版本 / commit / 日期 | 证据 |
|---|---|---|
| https://github.com/logancyang/obsidian-copilot （AGPL-3.0） | `master` @ `49a8c7d878b2b720349d6b21505f11a66a4acdfc`（2026-12-19）；最新 release `4.2.0`（2026-12-16） | `[亲自验证]` repo/commit/release API；`[源码确认]` `apps/obsidian/src/utils.ts:562-664`、`agentMode/ui/AgentMessageActions.tsx`、`components/quick-ask/QuickAskPanel.tsx:160-200`、`components/quick-ask/QuickAskMessage.tsx`、`editor/replaceGuard.ts`、`utils/markdownPreprocess.ts`、`utils/renderMarkdown.ts:26-55`、`components/chat-components/ChatButtons.tsx`、`commands/CustomCommandChatModal.tsx`、`docs/chat-interface.md`、`docs/custom-commands.md`；`[文档描述]` Issue #3988（2026-11-02，closed）、#3735（2026-10-20，closed） |
| https://github.com/brianpetro/obsidian-smart-connections （Smart Plugins License） | `main` @ `fae814c8e7e4c4bf5d3dec9d6a7d7628e1c8a4b9`（2026-12-17）；release `4.7.2`（2026-08-06） | `[亲自验证]` API；`[源码确认]` `src/actions/env/insert_connections_codeblock.js`、`src/actions/connections-list/copy_as_links.js`、`src/utils/format_connections_as_links.js`、`src/utils/resolve_dropped_connections_targets.js`、`src/components/connections-list-item/v3.js`、`src/components/connections-view/v3.js`；`obsidian-smart-env` `src/utils/register_item_drag.js`；`[文档描述]` README L101,140,191-196 |
| https://github.com/brianpetro/smart-chat-obsidian | HEAD `08e4e68fa9a7c8be84bb39f907e27e4bdf368986`（仓库 pushed 2026-07-05） | `[亲自验证]` API；`[源码确认]` `src/components/message_assistant.js`、`src/components/completion.js`、`src/components/thread.js` |
| https://github.com/nhaouari/obsidian-textgenerator-plugin （MIT） | `master` @ `2a11031d15c4af8be477d35a5c2de17672e946eb`（2026-08-06）；release `0.8.7`（2026-04-27） | `[亲自验证]` API；`[源码确认]` `src/scope/content-manager/md.ts`、`src/services/text-generator.ts`、`src/main.ts:612-660`、`src/services/auto-suggest/index.ts` |
| https://github.com/YishenTu/claudian （MIT） | `main` @ `0a416f8c46373cf9dd96618f74d18cad147076df`（2026-12-20）；最新 release `2.3.61`（2026-12-16） | `[亲自验证]` API；`[源码确认]` `src/features/chat/rendering/MessageActions.ts`、`src/features/inline-edit/ui/InlineEditModal.ts`、`inlineEditMarkdownPreview.ts`、`normalizeInsertionText.ts`、`inlineEditCommand.ts`、`src/features/inline-edit/AGENTS.md`、`src/features/chat/rendering/markdown/{MarkdownContentRenderer.ts,markdownHTML.ts,DisplayOnlyCodeFences.ts}`、`src/i18n/locales/en.json:866-890`、`README.md:24` |
| https://github.com/khoj-ai/khoj （AGPL-3.0） | `master` @ `df727c9994dabfe12139b5bbcb55bf05280306e9`（2026-12-20）；release `2.0.0`（2026-12-20） | `[亲自验证]` API；`[源码确认]` `src/interface/obsidian/src/chat_view.ts`、`utils.ts`、`interact_with_files.ts`、`settings.ts:42,64` |
| 本仓库 | `feat/autonomous-dev` @ `8af4150`；报告 04/10/12/13/14/81/82/83/85/87/88；`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md` | `[源码确认]` `src/ui/ObsidianT3CodeView.ts:1197-1211,4858-4887`、`src/ui/markdown.ts`、`src/ui/history-replies.ts`；`[文档描述]` 报告 14 转引的 Claude Code/Codex/Cursor 官方文档（本轮未重抓） |

## 7. 关键要点

- 5 个 Obsidian 竞品均未在“插入/粘贴回复到笔记”时做安全净化；净化只发生在显示层——T3-Codian SEC-1 是行业普遍盲区，而不是过度要求。
- 普通插入的行业预期是即时写入 + Notice + Ctrl+Z，无确认弹窗；只有破坏性替换或不可安全保留时才值得确认。
- Khoj 的“先写入带 `~~`/`==` 标记的笔记再 Apply/Cancel”是明确反模式：确认前已改笔记、Apply 误删全文件 `==`、Cancel 覆盖后续编辑。
- 最契合 T3-Codian 的组合：落盘纯函数中性化（82/85 契约）+ 计数 Notice（88 文案）+ 保留复制原文 + 现有目标切换校验；不引入 Modal/Widget。
- 过严会误伤被动代码块、数学、行内代码、安全链接与本地图片；过松会持久化嵌入、远程像素、插件围栏与危险协议——两侧风险都需测试覆盖。

## 8. 建议 BACKLOG 项（7 项评分 1–5；Priority = 价值×范围×证据×契合 / (开发+维护+风险)）

| ID | 任务 | 价值 | 范围 | 证据 | 契合 | 开发 | 维护 | 风险 | Priority | 一句话理由 |
|---|---|---|---|---|---|---|---|---|---|---|
| C1 | BL-007/SEC-1：两条插入路径写入前落盘中性化 + 计数 Notice + 回归测试（同报告 04 SEC-1，非新项） | 5 | 4 | 5 | 5 | 2 | 2 | 2 | **83.3** | 安全边界类、竞品普遍缺口、改动面小且可单测（评分同报告 04） |
| C2 | 未来“替换选区插入”的陈旧选区守卫（Copilot `replaceGuard` 思路） | 3 | 2 | 3 | 4 | 2 | 1 | 1 | **18.0** | 当前插入不替换选区；仅在未来新增 Replace 动作时立项 |
| C3 | 侧栏渲染插件围栏占位符/内联 JS 隔离实测（同报告 04 SEC-7，Claudian `prepareDisplayOnlyCodeFences` 作参考实现，建议并入 SEC-7 不单列） | 4 | 4 | 2 | 4 | 2 | 2 | 3 | **18.3** | 渲染期纵深防护；与报告 04 SEC-7 同一项，受 bundle 余量约束，后置 |
| C4 | 写入路径不变量：新增“写笔记”入口必须走同一中性化器 + 文档/测试守卫 | 3 | 3 | 4 | 5 | 1 | 1 | 1 | **60.0** | 防止未来导出/替换等新路径再次绕过；低成本约定与单测 |

## 9. 未验证问题（Open Questions）

1. 产品取舍：AI 输出本地图片/嵌入（如 `![[image.png]]`）是否应一律阻断？现净化器阻断全部图片与嵌入；若用户有合法需求，需确认“Notice + 复制原文”是否足够。
2. `>40,000` 字符回复的插入策略（拒绝 + Notice vs 惰性围栏 vs 分段）需由 82/85 与主循环契约定稿。
3. Dataview 内联 JS（`` `$=` ``）与 Templater 在阅读视图/侧栏离屏渲染中是否实际执行未实测（与 SEC-7 重叠）；若执行，插入时需额外处理行内代码 span。
4. Khoj 写模式行为（Apply 全文件去 `==`、Cancel 覆盖后续编辑、绕过撤销栈）为源码静态确认，未实机复现；仅作反例引用。
5. Claude Code/Codex/Cursor 官方文档本轮因网络限制未重新抓取，第 14 号报告的 checkpoint/Diff 结论仍为 `[文档描述]`。
6. Obsidian `editor.replaceRange` 写入 40k 级文本的桌面/移动端性能与撤销步数未实测。
7. 是否需要非模态“插入前摘要/预览”需真实用户反馈验证；竞品中无普通插入预览的先例。
