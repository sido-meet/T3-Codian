# 81 — 第 10 轮 Wave A：模型/历史文本写入笔记路径枚举（BL-007 / SEC-1）

> 范围：只读审计 `src/**`、`tests/**`、`docs/**`（基线 `feat/autonomous-dev` @ `8af4150`）。未运行测试/构建，未读写真实 Vault，未修改任何源码/测试/文档。
> 证据等级：`[亲自验证]` = 本轮通过文件读取/`grep` 直接核验；`[源码确认]` = 代码行级证据；`[文档描述]` = 仅文档声明；`[推测]` = 推断。
> 结论除注明外均为 `[源码确认]`。

## 1. 结论摘要

1. **恰好有 2 条绕过编辑审批流、把不可信文本直接写入笔记的路径**（均为 `Editor.replaceRange` 原样写入，无任何净化）：
   - 侧栏「插入整条回复到当前光标处」：`src/ui/ObsidianT3CodeView.ts:4881-4887`（写入调用在 `:4884`）。
   - 历史回复面板「插入当前光标处」：`src/ui/ObsidianT3CodeView.ts:1197-1211`（写入调用在 `:1207`），命令面板入口 `src/main.ts:169-173, 235-243`。
   - 两条路径的文本源分别是 `assistantBlockText()`（`ObsidianT3CodeView.ts:4858-4867`）与 `HistoryReplyItem.text`（`src/ui/history-replies.ts:7-17, 37-68`），都直接来自 T3 服务端/CLI 的 `Message.text`，**未经过 `src/ui/markdown.ts` 的任何净化**。`sanitizeUntrustedMarkdown` 仅在 `renderSafeMarkdown`（`markdown.ts:259-296`）内被调用，而后者全仓库只在两处使用：侧栏消息渲染（`ObsidianT3CodeView.ts:5078`）与历史回复**预览**（`:1166`）。`[亲自验证]`（`grep -rn "sanitizeUntrustedMarkdown\|renderSafeMarkdown" src/`）
2. **「预览已净化、插入未净化」的错位是真实可利用面**：历史回复面板用 `renderSafeMarkdown` 渲染 `item.text`（`:1166-1178`），预览中 `![[Secret]]` 显示为 `(blocked embed: Secret)`、`dataviewjs` 围栏显示为 `text` 围栏（`markdown.ts:41-116, 168-220`）；但用户点击插入后写入的是 `item.text` 原文（`:1207`）。侧栏消息气泡同样经 `renderSafeMarkdown`（`:5078`）而插入按钮写入原文（`:4884`）。用户看到的与落盘的文本不一致。`[亲自验证]`
3. **结构化编辑提案路径（`src/editing/apply.ts` + `EditReviewModal`）是另一类写入**：写入的 `proposal.after` / `properties` 同样是不可信模型文本且**未净化**，但受逐项「接受写入」审批、Diff 展示（>240 行须展开）、revision hash 校验、路径边界校验、连接状态锁定与审计日志约束（`apply.ts:27-33, 57-200`；`edit-review-modal.ts:73-156`；`ObsidianT3CodeView.ts:4890-4965`）。属设计内的用户审批流，不是本轮 SEC-1 的「绕过」路径；是否在 Diff 中提示危险构造可作为后续独立任务。`[源码确认]`
4. **未发现第三条直接写入笔记/模型的路径**：`src/` 中全部写原语为 `apply.ts` 的 6 处（`replaceRange`/`vault.process`/`processFrontMatter`/`vault.create`/`createFolder`）、`ObsidianT3CodeView.ts:1207,4884` 两处插入、`skills/install.ts:92`（写**内置可信** `SKILL.md` 到 T3 工作区 `.agents/skills/`，非模型文本、非笔记）、`main.ts` 的 `saveData`（插件 `data.json`，非 Vault 笔记）以及 `ObsidianT3CodeView.ts:4877` 的剪贴板写入（`navigator.clipboard.writeText`，非 Vault 写入，但同为未净化不可信 Markdown 出口）。无 `vault.modify` / `vault.append` / `replaceSelection` / `insertText` / `editor.setValue` 调用。`[亲自验证]`
5. **文档与实现存在两处不一致**（供 r10-ux-copy-docs / fact-check 参考）：
   - README 称历史回复命令「previews sanitized Markdown, and inserts at the captured cursor」（`README.md:199`；`README.zh-CN.md:199`）——预览确实净化，但**插入不净化**；且光标并未在打开时捕获，`insertReplyFromPalette` 在插入瞬间读取 `target.editor.getCursor()`（`:1207`），打开时只捕获 `view/editor/path`（`:1015`，接口 `:129-133`）。`docs/STATUS.md:230` 的「写入捕获光标」同样不准确。`[源码确认]`
   - 全仓库没有任何测试断言两条插入路径会净化；现有测试反而断言原文（含潜在危险构造）被原样传给 `replaceRange`（见 §5）。`[源码确认]`

## 2. 写入路径清单表

| # | 路径 / 触发 UI | 位置（file:line） | 文本来源（可信度） | 当前是否净化 | 用户意图 / 确认 | 撤销行为 | 用户可见 Notice / 报错 | 风险分类 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 侧栏消息行「插入整条回复到当前光标处」按钮（`corner-down-left`），仅连续助手消息块末段且非 streaming 时出现（`syncRowActions` `:4828-4852`，`ensureRowActions` `:4869-4888`） | `src/ui/ObsidianT3CodeView.ts:4881-4887`；写入 `:4884` `editor.replaceRange(this.assistantBlockText(entry), editor.getCursor())` | 不可信：当前活动标签页连续 `role==='assistant'` 消息的 `message.text` 拼接（`assistantBlockText` `:4858-4867`），源自 T3 RPC/CLI 的 `Message.text`（`src/t3/protocol-v2.ts:522-532, 538-573, 823-894`；`src/t3/cli.ts:194-202`） | **否**（原样） | 一次点击即写入当前活动 Markdown 笔记的**实时光标**处；无预览、无二次确认；无目标笔记捕获（点击瞬间 `this.note()` `:4882`，`note()` `:3103-3106`） | `Editor.replaceRange` → Obsidian 编辑器撤销栈（Notice 声称 Ctrl+Z 可撤销）；无自定义 undo 记录 | 成功：`已插入当前光标处（Ctrl+Z 可撤销）。`（`:4886`），并清除既有 `actionError`（`:4885`）。无笔记：抛出 `请先打开要插入内容的 Markdown 笔记。`（`:4883`）→ `iconButton` 捕获（`:1414-1423`）→ `setActionError` → 错误横幅（测试 `tests/sidebar-view.test.ts:979-983`） | **(a) 不可信文本直接插入**（SEC-1 主目标） |
| 2 | 历史回复面板「插入当前光标处」按钮（`:1002`）、搜索框 `Enter`（`:1191-1194`）；命令面板 `insert-history-reply`「搜索并插入历史回复到当前笔记」（`src/main.ts:169-173` → `insertHistoryReplyFromCommand` `:235-243` → `openHistoryReplyPicker` `:1009-1058`） | `src/ui/ObsidianT3CodeView.ts:1197-1211`；写入 `:1207` `target.editor.replaceRange(item.text, target.editor.getCursor())` | 不可信：当前项目最近 8 个未归档会话（`HISTORY_REPLY_THREAD_LIMIT=8` `:92`；排序 `:1026-1033`）的 `role==='assistant'` 消息 `text.trim()`（`src/ui/history-replies.ts:37-68`；上限 100 条 `:4,49`）；消息来自 `activeThreadDetails` 缓存（`:1037`）或 `readThreadMessagesForPicker`（`:1074-1098`，`openThread` + 2500ms 超时 `:93`）；RPC `parseThreadSnapshot`/事件 `protocol-v2.ts:823-894, 983-1012`，CLI `thread show --json --messages 50`（`cli.ts:194-202`）与 `cli-backend.ts:149-199` | **否**（原样）；但**预览**经 `renderSafeMarkdown`（`:1166-1178`）净化，与插入内容不一致 | 一次点击或 Enter 即写入；打开时要求已有笔记（`:1010-1011`），捕获 `{view, editor, path}`（`:1015`，接口 `:129-133`），插入时校验三者未变（`:1201-1206`）；**光标在插入瞬间读取**（`:1207`）；无确认 | `Editor.replaceRange` → Obsidian 编辑器撤销栈；无自定义 undo | 成功：`已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`（`:1208`）。目标笔记/编辑器切换：`目标笔记已切换，已取消插入。`（`:1203`）。打开失败：`请先在编辑器中打开一篇笔记并定位光标。`（`:1011`）/`T3-Codian 侧栏尚未打开。`（`:1012`）/`T3-Codian 尚未连接 T3 Code，请稍候重试。`（`:1014`）/`当前项目还没有可插入的历史回复。`（`:1049`），命令入口 catch 后 Notice（`main.ts:241`） | **(a) 不可信文本直接插入**（SEC-1 主目标） |
| 3 | 侧栏「审阅 N 个编辑提案」→ `EditReviewModal` 逐项「接受写入」（`openEditReview` `:4890-4965`） | `src/editing/apply.ts:139-148`（`replace-selection`：`activeEditor.replaceRange(proposal.after, from, to)`）；`:150-158`（`insert-section`/`complete-section`：`vault.process` + `applySectionEdit`）；`:159-168`（`update-properties`：`processFrontMatter`）；`:170-195`（`create-note`：`vault.create`，可选 `linkFrom` 追加 wikilink）；`:215`（`createFolder`） | 不可信：模型回复中 ```` ```t3c-edit ```` JSON 块解析出的 `after`/`properties`/`path`/`linkFrom`（`proposals.ts:68-145`；字段白名单、最多 8 条 `:123,139`、`after` ≤200,000 字符 `:43-45`、路径拒绝绝对路径与 `..` `:47-53`） | **否**（`proposal.after` 原样写入；未调用 `markdown.ts`） | 强审批：每项独立「接受写入」按钮（`edit-review-modal.ts:105-121`）、Diff 展示（>240 行须先展开 `:75-107`）、revision hash/选区二次校验（`apply.ts:143-146, 152-157, 161-164, 177-185`）、Vault 路径 realpath 边界（`apply.ts:27-33`）、连接状态锁定（`editWriteBlockedReason` `:4958-4965`）、审计日志（`:4914-4953`） | `replace-selection`：编辑器 Ctrl+Z；`create-note`：删除新笔记；其余：依赖 Obsidian 文件版本历史（`edit-review-modal.ts:140-144`） | 写入成功 `已应用编辑：${proposal.path}`（`edit-review-modal.ts:147`）；状态行含后续提示（`:140-145`）；失败显示错误并记审计（`:148-155`）；审计/产出记录失败 `编辑已写入，但审计或会话产出记录未能保存；文件本身不受影响。`（`ObsidianT3CodeView.ts:4928`）；准备阶段错误 `setActionError`（`:4906`） | **(b) 结构化编辑提案，经 `apply.ts` + 审批 Modal**（受审批保护，但正文未净化） |
| 4 | 侧栏消息行「复制整条回复 Markdown」按钮（`copy`） | `src/ui/ObsidianT3CodeView.ts:4876-4880`（`:4877` `navigator.clipboard.writeText(this.assistantBlockText(entry))`） | 不可信：同路径 1 的 `assistantBlockText` | **否**（原样复制到剪贴板） | 用户点击复制；非 Vault 写入 | 不适用（剪贴板） | `已复制 Markdown。`（`:4879`）；失败经 `iconButton` → 错误横幅 | 非 Vault 写入；**相邻不可信文本出口**（用户粘贴可绕过任何插入净化） |
| 5 | 技能弹层「安装知识工作 Skills」（`installKnowledgeSkills` `:1950-1975`） | `src/skills/install.ts:60-98`（`:92` `writeFile` 到 `<workspace>/.agents/skills/<id>/SKILL.md`） | 可信：插件内置静态 Markdown（`src/skills/skill-content.generated.ts`），非模型/历史文本 | 不适用 | 先弹确认框（`requestConfirmation` `:1955-1959`，文案说明写入路径且「不会修改笔记」）；目录逐级 lstat+realpath 防符号链接越界（`install.ts:11-44`） | 覆盖同名内置文件；无编辑器 undo | 成功 `已安装 N 个知识工作 Skills。新会话会重新扫描工作区。`（`:1968`）；失败 `setActionError`（`:1971`） | **(c) 用户确认的可信内置内容**；若 T3 工作区与 Vault 重叠，会在 Vault 目录树下写入 `.agents/skills/`（非笔记） |
| 6 | 设置、会话快照、知识会话、编辑审计持久化（`saveData`） | `src/main.ts:56-69, 131-147` | 可信/用户数据：设置、草稿、note 路径、审计条目（`main.ts:27-45`、`session-snapshot.ts:165-216`） | 校验/裁剪（非 Markdown 净化） | 插件自动保存 | 不适用 | 不适用 | **(c) 插件数据**，不写 Vault 笔记 |

> 说明：路径 3 的 `replace-selection` 写入的 `proposal.after` 也是模型输出，理论上可包含 `![[...]]`、远程图片、危险围栏等；审批 Modal 只显示原始 Diff 文本，不标记危险构造。`[源码确认]`（`edit-review-modal.ts:73-107`，`apply.ts:147`）

## 3. `assistantBlockText` 与历史回复文本构成

### 3.1 `assistantBlockText(entry)`（`src/ui/ObsidianT3CodeView.ts:4858-4867`）

- 在当前活动标签页 `this.activeTab.messages` 中按 `entry.message.id` 定位（`:4859-4860`）；找不到时回退为 `entry.message.text`（`:4861`）。
- 向两侧扩展连续 `role === 'assistant'` 的消息（`:4862-4865`），以 `\n\n` 拼接 `message.text`（`:4866`）。
- **包含**：模型输出的原始 Markdown 正文；若回复里带 ```` ```t3c-edit ```` JSON 提案块，也原样包含（同一文本在 `:4872` 还被 `parseEditProposals` 解析）。`[源码确认]`
- **不包含**：`turnItems`（`reasoning`、`command_execution` 等工具/思考块）。`messages` 与 `turnItems` 是 `SidebarTab` 中两个独立数组（`:150-180`；`syncTabFromDetail` `:653-654`），工具块由 `renderTurnItems` 单独渲染为可折叠 Pill（`:4316-4360`，过滤掉 `compaction`/`user_message`/`assistant_message`，仅显示最后 8 条）。测试 `tests/sidebar-view.test.ts:3243-3250, 3275-3278` 确认：两条助手消息 `第一段`/`第二段` 插入为 `第一段\n\n第二段`，同时 `reasoning`/`command_execution` 作为独立 Pill 存在。`[源码确认]`
- `messages` 的来源：RPC `parseThreadSnapshot` 合并 `rawProjection.messages` 与 `assistant_message` turn item（`protocol-v2.ts:834-866`），流式更新 `message.updated`/`message.created`/`turn-item.updated`（`:983-1012`）；`parseV2Message` 只取 `id/role/text/streaming`（`:522-532`）；`parseAssistantTurnItemMessage` 只取 `assistant_message` 的 `item.text`，`textOmitted` 跳过（`:538-573`）；CLI `readThread` 取 `t3 thread show --json --messages 50` 的 `role/text`（`cli.ts:194-202`）；`Transcript.receive` 同样原样保存 `row.text`（`transcript.ts:24-35, 48-66`）。协议是否会把工具调用摘要并入 `message.text` 取决于上游负载，本仓库未做拼接 `[推测]`。

### 3.2 历史回复项（`src/ui/history-replies.ts`）

- `HistoryReplyItem` 字段：`id`（`${threadId}:${message.id}`）、`threadId`、`threadTitle`（`thread.title || threadId`）、可选 `provider`/`model`/`updatedAt`、`text`（`message.text.trim()` 原文）、`excerpt`（空白折叠为单行、上限 120 字符，`:20-25`）、`charCount`（`:7-17, 54-64`）。
- `collectHistoryReplies(threads, messagesByThread)`（`:37-68`）：过滤 `archived` 会话（`:42`）；按 `updatedAt/createdAt` 降序、同时间保持输入序（`:43-44`）；每会话从后向前遍历消息（`:48`）；仅 `role === 'assistant'` 且 `text.trim()` 非空（`:51-53`）；总数上限 `MAX_HISTORY_REPLIES = 100`（`:4, 49`）。
- **不检查 `message.streaming`**：正在流式输出中的助手消息也可能被收集为历史回复（`：51` 仅判断 role/text）。`[源码确认]`
- 与整条回复的差异：历史回复逐条消息独立成项，**不**像 `assistantBlockText` 那样把连续助手段落合并；也不包含 `turnItems`。`[源码确认]`
- `filterHistoryReplies`（`:71-79`）：大小写不敏感的多 token AND 过滤，覆盖 `threadTitle`、`text`、`provider`、`model`。
- 预览：`renderReplyPreview`（`ObsidianT3CodeView.ts:1155-1179`）用 `renderSafeMarkdown(this.app, item.text, ...)` 渲染净化后的 Markdown；列表行与预览元信息用 `text:`/`setText`（`:1126-1129, 1148-1151`），无 HTML 注入面。`[源码确认]`
- 列表/键盘：`renderReplyList`（`:1109-1131`）、`updateReplySelection`（`:1133-1153`）、`handleReplySearchKey`（`:1181-1195`，Enter 直接插入）、`closeReplyPalette`（`:1213-1231`，清空 `replyItems`/`replyTarget` 并递增 load/preview 序号）。`[源码确认]`

## 4. 其他发现 / 边界

1. **净化器只服务渲染，不服务落盘**：`sanitizeUntrustedMarkdown`（`markdown.ts:168-220`）是面向 `MarkdownRenderer` 的「改写为可安全渲染文本」策略：`![[...]]`→`(blocked embed: ...)`、远程/内联图片→`(blocked image)`、危险/非被动语言围栏→` ```text `、危险协议链接→`(blocked link)`、前导 `<tag`→`&lt;`、>40,000 字符→`inertFallback: true`（原样返回、由调用方降级纯文本）。若直接把它用于「写入笔记」，语义会改变（如把 `![[X]]` 永久改写为说明文字、把 `dataviewjs` 改成 `text`、把 40k+ 文本交给调用方决定）。设计 BL-007 时需明确「落盘中性化」与「渲染净化」是否共用同一函数、以及 >40k 时是拒绝插入、截断还是逐段中性化（计划第 2 条已要求不得回退为原样写入）。`[源码确认]`
2. **`markdown.ts` 的保留区**：行内代码 span 与 `$...$`/`$$...$$` 数学块原样保留（`:118-160`）；对「写入笔记」而言，行内代码中的 `![[...]]` 在 Obsidian 阅读视图不会作为嵌入执行；但 Dataview 内联 JS `` `$= ...` `` 位于行内代码内、会被保留，04 审计已将其列为未实测残余面（`research/2026-12-20/04-security-privacy-audit.md` §5 第 1 项）。`[文档描述]`
3. **插入路径未做长度上限**：整条回复可拼接任意多段助手消息；历史回复可取完整消息（`collectHistoryReplies` 仅截断 `excerpt`，不截断 `text`）。`[源码确认]`
4. **插入路径不做 Vault 路径/连接状态检查**：两条路径都只通过活动 `MarkdownView.editor` 写入（不涉及 `VaultSafetyGuard`）；整条回复插入在 T3 断开时仍可点击（历史回复面板打开前要求 `ready`，但打开后若断开仍可点插入）。`[源码确认]` 这本身风险低（写入用户当前打开的笔记），但与编辑提案路径的「连接断开锁定写入」策略不一致（`:4958-4965`）。
5. **`insertReplyFromPalette` 成功时不清除 `actionError`**，而整条回复插入会清（`:4885`）；纯 UX 一致性细节。`[源码确认]`
6. **历史回复读取副作用**：`readThreadMessagesForPicker`（`:1074-1098`）对未缓存会话调用 `ensureManager().openThread(threadId, ...)`；RPC 后端会为该线程建立/复用订阅并在无监听者时退订（`rpc-backend.ts:943-976`），CLI 后端会轮询 `chat.read()`（`cli-backend.ts:149-199`）。超时 2500ms 后返回空列表；仅用于读取消息，不改变当前活动线程。`[源码确认]`
7. **文档不一致**：`README.md:195` / `README.zh-CN.md:195` 只说「通过编辑器 API 写入，支持撤销，并给出成功提示」，未声称净化，尚可；`:199` 的「previews sanitized Markdown, and inserts at the captured cursor」与「捕获光标」表述不准确（见 §1.5）。`[源码确认]`

## 5. 既有测试覆盖（只列名称/行号，不展开夹具）

- `tests/sidebar-view.test.ts:2580` `searches, previews and inserts an existing assistant reply from the command palette (#32)`：断言 `replaceSpy` 收到原文 `'本周完成交互优化'`、`'建议拆分模块\n\n- 第一点'`（`:2616-2624, 2643-2645`），取消不写入，目标笔记切换拒绝并 Notice（`:2650-2658`）。**未包含危险构造**。
- `tests/sidebar-view.test.ts:2715` `rejects the history reply picker without an open note, while closed, or when offline`。
- `tests/sidebar-view.test.ts:2783` `cancels in-flight reply picker loads when backend changes and rejects stale editor views (#32)`。
- `tests/sidebar-view.test.ts:3243` `groups consecutive assistant paragraphs into whole-reply actions and expands turn item details (#41)`：`:3275-3278` 断言整条回复插入 `'第一段\n\n第二段'`；`turnItems` 独立 Pill。
- `tests/sidebar-view.test.ts:911`（含 `:979-983` 无笔记时整条回复插入报错横幅断言）。
- `tests/history-replies.test.ts:28-84`：excerpt、收集/排序/上限 100、过滤（4 个用例）。
- `tests/smoke.test.ts:204-213`：命令 `insert-history-reply` 注册。
- `tests/markdown.test.ts:77-245`：渲染净化 6 个用例（未覆盖插入路径）。
- `tests/editing.test.ts:14-...`、`tests/edit-review-modal.test.ts:116-...`：结构化编辑与审批门禁。
- 结论：**没有任何测试覆盖两条插入路径的净化行为**；现有断言与「原样写入」一致，实现 BL-007 时需同步更新/新增用例。`[亲自验证]`

## 6. 对 BL-007 范围与设计的建议

1. **范围收敛为 2 条 (a) 类路径**：整条回复插入（`ObsidianT3CodeView.ts:4884`）与历史回复插入（`:1207`）。二者应调用**同一个**「写入前中性化」纯函数，保证行为、Notice、计数一致；预览（`:1166`）与侧栏渲染（`:5078`）继续走渲染净化，不混用。
2. **函数归属与契约建议**：在 `src/ui/markdown.ts`（或新纯函数模块，注意包体预算：`main.js` 余量约 6,795 B / 2.30%，见计划 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:18`）导出如 `neutralizeUntrustedInsert(raw): { text: string; changed: boolean; neutralizedCount: number }`。契约应明确：
   - 覆盖 `![[...]]`/`![[...|...]]`、内联/多行/引用式图片（含反斜杠转义）、非被动语言围栏（`dataviewjs`/`dataview`/`templater`/`mermaid` 等）、原始 HTML 标签、危险协议链接（`javascript:`/`file:`/`obsidian:`/`data:` 等）与危险引用式链接定义；被动语言列表可复用 `markdown.ts:6-14`。
   - >40,000 字符：不得回退为原样写入；可选「拒绝插入并 Notice」或「分段/逐行中性化后插入」（由威胁模型/UX 报告收敛）。
   - 无危险构造时 `text === raw`、`changed === false`，保持既有测试与用户预期不变。
   - 保留普通 Markdown（标题、列表、强调、引用、普通 `https?`/`mailto` 链接、被动代码围栏、行内代码、数学）。
3. **调用点行为**：
   - `:4884` 与 `:1207` 改为写入中性化后的文本；`changed` 时 Notice 需告知已中性化及数量（现文案 `已插入当前光标处（Ctrl+Z 可撤销）。` / `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。` 保持无危险构造时不变）；保留 `replaceRange` 以维持 Ctrl+Z 可撤销。
   - 目标切换校验（`:1201-1206`）、无笔记错误（`:4883`）保持不变。
   - 历史回复预览（`:1166`）建议改为渲染**将实际写入的文本**（或至少在中性化发生处给出提示），消除「预览与落盘不一致」。
4. **明确非目标并记录**：
   - `src/editing/apply.ts` 结构化提案（受审批/Diff 约束）本轮不中性化；建议在 `EditReviewModal` 对 `proposal.after` 中检测到的危险构造加风险提示作为后续独立任务（可与 SEC-2 合并）。
   - 复制到剪贴板（`:4877`）保持原样 Markdown（剪贴板属用户主动复制，不直接落盘）；在报告/文档中注明此边界。
   - `t3c-edit` 提案围栏是否从整条回复插入中剔除：建议至少记录决策；剔除会改变「整条回复」语义，可能引发测试/文档变化，需 Wave A 契约明确。
5. **测试建议**：在 `tests/sidebar-view.test.ts` 为两条路径各加「危险构造被中性化后写入」用例（可先红后绿），并在 `tests/markdown.test.ts` 覆盖纯函数边界（正常/危险/混合/转义绕过/超长）；同时更新 `tests/sidebar-view.test.ts:2580, 3243` 中如涉及危险构造的断言（现有普通文本断言应继续通过）。同步核对 `README.md:199` / `README.zh-CN.md:199` 的「captured cursor」与「sanitized」表述（见 §1.5）。
6. **文档/Notice 一致性**：若本轮修改插入行为，需更新 `README.md:195,199`、`README.zh-CN.md:195,199`、`CHANGELOG.md [Unreleased]`；`docs/STATUS.md:230` 历史条目可保留但新增条目应准确描述。

## 7. 开放问题

1. **中性化 vs 拒绝/确认**：SEC-1 描述允许「净化或插入前预览/一次确认」；对 `![[embed]]`、远程图片、危险围栏等是静默改写为说明文字并计数，还是弹确认框由用户决定？（待 r10-threat-model / r10-ux-copy-docs / r10-sanitizer-catalog 收敛最终契约。）
2. **预览语义**：历史回复预览当前展示渲染净化后的文本；实现后预览是否应展示「将写入的文本」？若中性化改写会破坏 Markdown 排版（如 `(blocked embed: ...)` 出现在正文中），用户是否需要「查看原文」入口？
3. **超长内容（>40,000 字符）**：拒绝插入、截断，还是仍中性化后写入？两种插入路径均无长度上限。
4. **整条回复中的 `t3c-edit` 提案块**：整条插入时是否保留 JSON 围栏原文？保留会在笔记里留下机器可读块（不执行，但可能被后续上下文回注）。
5. **结构化提案是否应检测危险构造**：`apply.ts` 写入的 `after` 同样来自模型；是否在 `EditReviewModal` 增加「包含嵌入/远程图片/危险围栏」警示，还是维持「用户已看 Diff 即视为知情」？
6. **光标捕获语义**：文档称「captured cursor」，代码在插入瞬间读取光标（`:1207`）。BL-007 是否顺手改为打开时捕获光标（行为变化，可能影响现有测试 `tests/sidebar-view.test.ts:2616-2624`），或仅修正文档？
7. **流式消息**：`collectHistoryReplies` 未过滤 `streaming` 消息；历史回复面板是否应排除未完成回复？
8. **剪贴板复制**：是否需要在复制时也中性化，或在文档中明确「复制为原文、插入才中性化」的差异？

## 8. 证据索引（关键行）

- 整条回复插入：`src/ui/ObsidianT3CodeView.ts:4828-4852`（分组）、`:4858-4867`（`assistantBlockText`）、`:4869-4888`（`ensureRowActions`，写入 `:4884`，Notice `:4886`，无笔记错误 `:4883`）、`:1414-1423`（`iconButton` 错误捕获）、`:3103-3106`（`note()`）。
- 历史回复插入：`ObsidianT3CodeView.ts:92-93`（常量）、`:129-133`（`ReplyTarget`）、`:970-1007`（面板 UI，插入按钮 `:1002`）、`:1009-1058`（打开/加载）、`:1074-1098`（读取消息）、`:1100-1195`（过滤/列表/预览/键盘）、`:1197-1211`（插入，写入 `:1207`，Notice `:1208`）、`:1213-1231`（关闭清理）；`src/ui/history-replies.ts:4-17, 20-25, 37-68, 71-79`；`src/main.ts:169-173, 235-243`。
- 渲染净化：`src/ui/markdown.ts:6-14`（被动语言）、`:16-39`（协议/危险标签）、`:41-116`（图片/链接/嵌入改写）、`:118-160`（行内代码/数学保留）、`:168-220`（`sanitizeUntrustedMarkdown`）、`:223-253`（`hardenRenderedMarkdown`）、`:259-296`（`renderSafeMarkdown`）；调用点 `ObsidianT3CodeView.ts:1166, 5078`。
- 结构化编辑：`src/editing/proposals.ts:43-53, 68-105, 107-145`；`src/editing/apply.ts:27-33, 57-200`；`src/ui/edit-review-modal.ts:16-157`；`src/ui/ObsidianT3CodeView.ts:4872-4875, 4890-4965`。
- 消息来源：`src/t3/protocol-v2.ts:522-532, 538-573, 823-894, 983-1012`；`src/t3/cli.ts:174-202`；`src/t3/cli-backend.ts:149-199`；`src/t3/transcript.ts:24-35, 48-66`；`src/t3/rpc-backend.ts:943-976`。
- 其他写原语：`src/skills/install.ts:11-44, 60-98`（`writeFile` `:92`）；`src/ui/ObsidianT3CodeView.ts:1950-1975`（安装确认）、`:4876-4880`（剪贴板）；`src/main.ts:56-69, 131-147`（`saveData`）。
- 测试：`tests/sidebar-view.test.ts:911, 979-983, 2580-2659, 2715-2736, 2783-2818, 3243-3280`；`tests/history-replies.test.ts:28-84`；`tests/smoke.test.ts:204-213`；`tests/markdown.test.ts:77-245`；`tests/editing.test.ts:14-...`；`tests/edit-review-modal.test.ts:116-...`。
- 文档：`README.md:195, 199`；`README.zh-CN.md:195, 199`；`docs/STATUS.md:230`；`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:1-18`；`docs/autonomous-dev/research/2026-12-20/04-security-privacy-audit.md` R1/SEC-1。
