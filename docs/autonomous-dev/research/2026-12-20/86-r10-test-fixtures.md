# 86 — R10 BL-007 / SEC-1 测试夹具与 TDD 设计审计

- 角色：`r10-test-fixtures`（只读审计；未修改源码/测试/配置；本报告为唯一写入文件）
- 日期：2026-12-20；分支 `feat/autonomous-dev`；HEAD `8af4150`（`git rev-parse --short HEAD`）
- 范围：`tests/markdown.test.ts`、`tests/sidebar-view.test.ts`（插入/历史回复面板相关用例与夹具）、`tests/__mocks__/obsidian.ts`、`tests/smoke.test.ts`、`tests/history-replies.test.ts`、`tests/editing.test.ts`、`tests/edit-review-modal.test.ts`；`src/ui/markdown.ts`、`src/ui/ObsidianT3CodeView.ts` 两条插入路径；`vitest.config.mts`、`package.json`、`src/editing/apply.ts`（旁路核对）。
- 依据：计划 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:7-18`、安全报告 `04-security-privacy-audit.md:17,31,60`、测试审计 `03-test-suite-audit.md:18,45`、`STATE.md:57-65`、`74-r9-qa.md:33`。
- 证据等级：`[亲自验证]` 本例实跑/实算；`[源码确认]` 静态读取源码/测试；`[文档描述]` 计划/历史报告/STATE；`[推测]` 基于源码的推断（未实现/未全量跑 coverage）。
- 方法说明：
  1. 实跑定向测试：`npx vitest run tests/markdown.test.ts tests/history-replies.test.ts` → 2 文件 / 10 用例全过（2026-12-20 21:53）`[亲自验证]`。
  2. 实跑定向视图测试：`npx vitest run tests/sidebar-view.test.ts -t "searches, previews and inserts|cancels in-flight reply picker|groups consecutive assistant paragraphs|renders 3-column Agent|rejects the history reply picker|switches composer placeholder"` → 6 用例通过、45 跳过（该文件共 51 用例）`[亲自验证]`。
  3. 为取得精确净化输出：用仓库自带 `esbuild` 将 `src/ui/markdown.ts` 内存打包（`external:['obsidian']`，`Module._load` 返回 `{ MarkdownRenderer: {} }`）后调用 `sanitizeUntrustedMarkdown`，逐夹具打印 `JSON.stringify` 结果；未写临时文件、未联网、未读真实 Vault `[亲自验证]`。下文所有「精确输出」均来自该次实算，除非另注。

---

## 1. 结论摘要

1. **两条插入路径目前均把不可信文本原样写入编辑器**：整条回复 `ObsidianT3CodeView.ts:4884`（`editor.replaceRange(this.assistantBlockText(entry), editor.getCursor())`，Notice 在 `:4886`）；历史面板 `ObsidianT3CodeView.ts:1207`（`target.editor.replaceRange(item.text, target.editor.getCursor())`，Notice 在 `:1208`）。`markdown.ts` 的 `renderSafeMarkdown` 仅在侧栏渲染使用（`ObsidianT3CodeView.ts:5078` 消息流、`:1166` 历史预览），插入路径未 import 任何净化函数（`ObsidianT3CodeView.ts:58` 仅导入 `renderSafeMarkdown`）`[源码确认]`。
2. **既有测试没有把不安全行为写进期望**：`tests/sidebar-view.test.ts` 中所有插入断言均使用良性夹具——`:3278` 断言 `'第一段\n\n第二段'`，`:2620` 断言 `'本周完成交互优化'`，`:2637` 断言 `'建议拆分模块\n\n- 第一点'`；`grep` 危险关键词（`dataviewjs`、`![[`、`javascript:`、`<script`、`templater`、```` ``` ````）在 `tests/sidebar-view.test.ts` 仅命中 `:669` 的线程 `link: 'javascript:alert(1)'`（横幅安全测试，与插入无关）`[亲自验证+源码确认]`。因此**不存在「必须保留的危险行为断言」**；修复后既有精确字符串断言无需修改（除非实现擅自改变良性 Notice 文案或改动 `sanitizeUntrustedMarkdown` 返回形状）。
3. **关键回归约束**：`tests/markdown.test.ts:128` 对 `sanitizeUntrustedMarkdown(huge)` 做**整体精确 `toEqual({ markdown: huge, inertFallback: true })`**。若给现有函数新增返回字段会直接破坏该断言。推荐**保留 `sanitizeUntrustedMarkdown` 签名与返回形状不变**，在 `markdown.ts` 新增只插入路径使用的纯函数（报告 82 §7.1 命名 `neutralizeUntrustedMarkdownForInsert`，本文函数名示例 `sanitizeMarkdownForInsertion` 与之等价，最终导出名由 core 契约固定）`[源码确认+推测]`。
4. **既有 `>40,000` 行为不能直接用于写笔记**：`markdown.ts:169-171` 对超长文本返回 `{ markdown: raw, inertFallback: true }`（原文不净化）；渲染路径靠 DOM `setText` 实现惰性（`:268-273`），但插入路径若直接复用会把原文（含 `![[...]]`/危险围栏）写进笔记。新插入 API 必须在超长时不落盘原文：Wave A 报告 82（§4）与 85（§5）均倾向 **fail-closed 拒绝插入 + Notice**（也提到被动 `text` 围栏备选）；`inertFallback` 在插入返回值中应表达“未中性化/调用方不得写入”，而非“已安全降级”（见 §4.1/§6 Q2）。另 82/85 实算 `'[a]('.repeat(10000)`（40,000 字符病理输入）净化耗时 1.6–3.9 s，拒绝策略可规避该 DoS 面 `[文档描述+亲自验证(输出)]`。
5. **残余高危面需 Wave A 裁决**：当前净化器原样保留内联代码 `` `$= dv.io.load(...)` ``（Dataview 内联 JS）与 `` `= ...` ``（内联 DQL）、裸 Templater `<% ... %>`、数学 `$$\href{...}$$`、行首 frontmatter `---` 等（见 §4.2 M7 与 §6 Q3/Q4 的实算输出）。报告 82/85 还发现嵌套图片/链接、标题未闭合括号、货币 `$` 吞掉净化、容器前缀围栏等共享净化器绕过（§4.5 汇总）；82/85 建议对 `[[wikilink]]` 予以保留、对插入策略额外中性化 `$=`/`=`/`<%`/数学危险命令/frontmatter。计划书 `:13` 已把「内联 Dataview JS（`` `$=` ``）」列入需 Wave A 确认的向量，本报告为其设计条件性 TDD 断言与备选策略。
6. **建议新增约 12 个最低用例，若采纳 82/85 共享核心修复则扩至约 25–35 个**：`tests/markdown.test.ts` 7 个纯函数 `it`（M1–M7）+ `tests/sidebar-view.test.ts` 5 个视图 `it`（V1–V5）；若按 82 §8/85 追加绕过向量（§4.5）与内联/模板/数学/frontmatter 策略，纯函数用例约 20–30 个、视图约 5–8 个。最低方案不改测试文件数量（40 文件），总用例约 511 → **约 523**（全量向量方案约 530–545，`[推测]`）。函数层新导出在 HEAD 上因未导出而红；视图层 V1/V2/V3/V5 在 HEAD 上因原样插入而行为性红；V4 为良性回归守卫（HEAD 即绿，修复后仍绿）。
7. **覆盖率基线**：仓库 `vitest.config.mts:18-21` 仅对 `src/context.ts` 与 `src/t3/{rpc,transcript}.ts` 设 100% per-file 阈值；`markdown.ts` 与 `ObsidianT3CodeView.ts` **都不在 per-file 门禁内**，且配置中**没有全局阈值**。计划要求整体不低于 87.71/81.12/90.45/87.71（`STATE.md:65`，40 文件 / 511 用例）；`markdown.ts` 当前 98.79% Stmts、未覆盖 `:61-65` 的 `closeBracket < 0` 分支，M1 的未闭合 `[` 夹具可顺带覆盖该分支；`ObsidianT3CodeView.ts` 约 82.28–82.33% Stmts（`74-r9-qa.md:33` 记录抖动）。Gate 必须在 PowerShell 下跑 coverage（Git Bash 盘符大小写重复条目，`LESSONS.md:51-53`、`EVALUATION.md:7`）。

---

## 2. 现有测试清单

### 2.1 `tests/markdown.test.ts`（6 个 `it`，`describe('safe native markdown sanitization & rendering')` 在 `:77`）

| 行号 | 用例名 | 断言/覆盖内容 | 对新 API 的约束 |
| --- | --- | --- | --- |
| `78-113` | `rewrites executable/plugin fences to text while keeping passive code fences, math, and unclosed fences` | 混合夹具：`![[Private.md]]`→`(blocked embed: Private.md)`（`:97`）；`![img]`→`img (blocked image)`（`:98`）、`![ref][1]`→`ref (blocked image)`（`:99`）；安全 `https` 链接保留（`:100-101`）；`javascript:`/`javascript:void(0)`/控制字符/`obsidian:`→`(blocked link)`（`:102-106`）；`<script>`→`&lt;script>...`（`:107`）；`$$a < b$$` 与内联 `` `<img src=x>` `` 保留（`:108-109`）；`dataviewjs`/`templater` 围栏→`text`（`:110-111`）；被动 ```` ```ts ```` 保留（`:112`） | 新插入函数对相同构造应有相同输出（可复用/委托）；不得改变这些文本规则 |
| `115-129` | `keeps empty fences, unbalanced brackets/parens, and falls back to inert plain text above 40,000 chars` | 空围栏 ` ```\nplain\n``` ` 原样（`:117-118`）；info string 含反引号的 ` ```js`notfence ` 不视为围栏（`:120-121`）；平衡括号 wiki 链接保留、未闭合 `[unbalanced](http://x` / `[text](noturl` 保留（`:123-125`）；`huge = 'x'.repeat(MAX_RICH_MARKDOWN_CHARS + 1)` 时 **`toEqual({ markdown: huge, inertFallback: true })`**（`:127-128`） | **硬约束**：`sanitizeUntrustedMarkdown` 返回对象不能新增字段；超长回退原文行为是渲染路径依赖，插入路径不能直接复用该分支 |
| `131-165` | `hardens rendered DOM against active elements, event handlers, untrusted SVGs, and unsafe links` | `MiniDoc`/`MiniNode` 假 DOM：`hardenRenderedMarkdown` 删 script/危险 svg、保留 `.copy-code-button` 内 svg、去 `onclick`、安全链接加 `target`/`rel`、危险链接去 href 加 `is-blocked-link` | 不变；新函数不涉及 DOM |
| `167-185` | `renders via MarkdownRenderer safely and falls back to inert plain text on oversize or renderer failure` | `renderSafeMarkdown` 正常渲染（`:173-175`）；超长→`t3c-msg-plain`（`:177-178`）；renderer 抛错→`t3c-msg-plain` 且 `textContent` 原文（`:180-183`） | 不变；新函数不改 `renderSafeMarkdown` |
| `187-243` | `blocks backslash-escaped images, multiline images, shortcut ref images, nested fences, lowercase SVGs, and stale async commits` | 转义 `\![track]`、`\![[VaultNote]]`、多行图片、shortcut ref、`obsidian://` 引用定义、blockquote/list 内 `dataviewjs`/`templater` 围栏（`:187-209`）；小写 `svg`/`link`/危险 `a` DOM 加固（`:211-224`）；`shouldCommit()` 为 false 时离屏渲染不提交（`:226-242`） | 新插入函数须覆盖转义/multiline/ref 变体（见 M3）；`renderSafeMarkdown` 的 stale 语义不变 |
| `245-269` | `safely sanitizes and renders streaming unclosed fences, bold markers, and inline code without throwing (#10)` | 流式未闭合 `**bold`、未闭合内联代码、未闭合 ` ```ts `、`dataviewjs` 实时 chunk；每个 chunk `inertFallback:false` 且渲染成功（`:251-268`） | 内联代码默认保留；若为 `$=` 新增规则，不得波及这些不含 `$=` 的用例 |

补充：`tests/markdown.test.ts:58-65` 的 `MiniNode.querySelectorAll` 仅按逗号分隔标签名做简单匹配（测试内假 DOM）；`:70-75` `MiniDoc`。新增 DOM 类用例不必要，纯文本函数测试即可。`tests/markdown.test.ts` 文件共 270 行。

### 2.2 `tests/sidebar-view.test.ts` 插入/历史面板相关用例（文件共 3816 行、51 个 `it`）

先列测试夹具（所有上述用例共用）`[源码确认]`：

- `FakeElement`：`:98-431`，`click()` 在 `:383-386` 直接同步 `dispatchEvent(new FakeEvent('click'))`；`iconButton`/`button` 的 `onclick` 用 `Promise.resolve().then(action).catch(...)`（`ObsidianT3CodeView.ts:1404-1423`），错误经 `setActionError(redactSensitiveText(...))` 进入横幅，因此点击后需 `await flush()`。
- `FakeDocument` / `FakeResizeObserver`：`:456-494` / `:433-454`；`setup.ts` 只补 `window` 与 `confirm`（`tests/setup.ts:4-11`）。
- 等待与线程夹具：`flush`/`waitUntil`（60×5ms）/`waitReady` 在 `:496-509`；`makeThread` 在 `:511-530`。
- `beforeEach`：`:537-546` 清空 `(Notice as unknown as { messages: string[] }).messages = []`（`:540`）、`vi.clearAllMocks()`，并把 `Date.now` 固定在 `2026-11-27T12:00:00Z`；`afterEach` `vi.restoreAllMocks()`（`:548-551`）。
- `setupView`：`:553-639`。核心：
  - `mdView = new MarkdownView()`（`:566`），`mdView.file = { path: '00-Inbox/note.md', name: 'note.md', basename: 'note' }`（`:567`），`mdView.editor.getValue = () => '# Hello\nBody'`（`:568`）。
  - `app.workspace.getMostRecentLeaf` 返回 `{ view: mdView }`（`:577-582`）；`note()` 实现见 `ObsidianT3CodeView.ts:3103-3106`（必须 `view instanceof MarkdownView && view.file`）。
  - view stub：`:611-637` 替换 `app/contentEl/registerDomEvent/registerEvent/registerInterval` 并包一层 `onClose` 做 DOM 清理。
  - `MarkdownView.editor` 的真实 mock 在 `tests/__mocks__/obsidian.ts:315-323`：只有 `getSelection/getValue/getCursor/replaceRange` 四个方法，`replaceRange` 为 no-op（`:321`）；**没有 undo/transaction 方法**。`Notice` mock 在 `:333-338`（`static messages` 累积）。
  - `createRpcHarness`：`:2823-2889`，构造 `T3BackendManager` + fake RPC；`openThread` 回调 `options.detail`（`:2863-2869`），返回 `{ root, app, view, ... }`。
- CLI 夹具（历史面板）：`cliMocks.listThreads/readThread` 在 `:11-46`；`setupView()` 默认 `backendPreference:'cli'`（`:598`）。

| 行号 | 用例名 | 与插入/面板相关的夹具与断言 | 危险构造？ |
| --- | --- | --- | --- |
| `911-1012` | `renders 3-column Agent · Model · Effort popover with inert disabled buttons, Escape on document, thread lock + clone draft, usage, permissions, and connected action errors` | `:978` 把 `getMostRecentLeaf` 改成 `() => null`；`:979` 点击 `[aria-label="插入整条回复到当前光标处"]`；`:981-984` 断言 `.t3c-banner` 显示 `data-tone="error"` 且文本含 `请先打开要插入内容的 Markdown 笔记`。这是无笔记错误路径回归守卫 | 否 |
| `2580-2659` | `searches, previews and inserts an existing assistant reply from the command palette (#32)` | CLI 夹具：threadA `架构评审`（`建议拆分模块\n\n- 第一点`）、threadB `周报总结`（`本周完成交互优化`）（`:2581-2596`）。`setupView()` 后取 `activeView.editor.getCursor = () => cursor`（`cursor={line:3,ch:2}`，`:2599-2600`），`vi.spyOn(activeView.editor,'replaceRange')`（`:2601`）。打开 `view.openHistoryReplyPicker()`（`:2605`），等预览（`:2606`），`palette.hidden` 与列表/元信息断言（`:2607-2616`）；搜索过滤（`:2612-2616`）；点击 `.t3c-rp-insert` 后 **`expect(replaceSpy).toHaveBeenCalledWith('本周完成交互优化', cursor)`**（`:2620`）、`palette.hidden=true`（`:2621`）、未启动/未发送（`:2622-2623`）、`Notice.messages.at(-1)` 含 `已插入历史回复`（`:2624`）。键盘 ArrowDown/ArrowUp/Enter 后 **`toHaveBeenCalledWith('建议拆分模块\n\n- 第一点', cursor)`**（`:2628-2638`）。取消不调用（`:2640-2647`）。切换 `activeView.file={path:'other.md',...}` 后点击不调用、隐藏面板、Notice 含 `目标笔记已切换`（`:2649-2657`） | 否（全部良性） |
| `2715-2735` | `rejects the history reply picker without an open note, while closed, or when offline` | 离线（`listThreads` reject）→ `openHistoryReplyPicker()` 抛 `尚未连接 T3 Code`；`onClose` 后抛 `侧栏尚未打开`；`getMostRecentLeaf` 置 null 后抛 `请先在编辑器中打开` | 否 |
| `2783-2821` | `cancels in-flight reply picker loads when backend changes and rejects stale editor views (#32)` | 延迟 `readThread`，`backendChanged()` 后过期加载不打开面板（`:2795-2801`）；新加载显示 `有效回复`（`:2803-2809`）；构造新 `MarkdownView` `otherView` 同名同路径并替换 `getMostRecentLeaf`（`:2812-2814`），点击插入后 `replaceSpy` 未调用、面板隐藏、Notice 含 `目标笔记已切换`（`:2815-2819`）。`replaceSpy` 在 `:2791` | 否 |
| `3243-3299` | `groups consecutive assistant paragraphs into whole-reply actions and expands turn item details (#41)` | RPC harness + `detail.messages = [u1 问题, a1 第一段, a2 第二段]`（`:3245-3261`），`switchThread` 后等 3 行（`:3262-3266`）；断言第一行无 `.t3c-msg-actions`、最后一行有（`:3270-3272`）；取 `editor`（`:3274`），`vi.spyOn(editor,'replaceRange')`（`:3275`），点击 `[aria-label="插入整条回复到当前光标处"]`（`:3276`），**`expect(replaceSpy).toHaveBeenCalledWith('第一段\n\n第二段', expect.anything())`**（`:3278`）；后续 turn 项展开断言 | 否（良性两段） |
| `3301-3319` | `switches composer placeholder by layout and keeps shortcut hints readable (#43)` | 断言 `.t3c-rp-search` 的 `placeholder === '搜索历史回复…'`（`:3315-3316`）与 `aria-label`（`:3317`） | 否 |

其他细节：整个 `sidebar-view.test.ts` 中 `replaceRange` 仅出现在 `:2601`、`:2791`、`:3275` 三个 spy；`insertReplyFromPalette` 的按钮/Enter 两条入口均在 `:2605-2638` 覆盖；`assistantBlockText` 的拼接仅由 `:3243-3278` 覆盖。`tests/sidebar-view.test.ts` 没有任何 `t3c-msg-plain` 或 `renderSafeMarkdown` 断言（`grep` 无命中）`[亲自验证+源码确认]`。

### 2.3 其他测试

| 文件:行 | 用例/内容 | 与 BL-007 的关系 |
| --- | --- | --- |
| `tests/smoke.test.ts:204-214` | `registers the history reply insert command`：断言 command `id:'insert-history-reply'`、`name:'搜索并插入历史回复到当前笔记'`、`callback` 存在；调用 `callback()` 不抛并等待 reveal leaf | 只验证入口注册，不执行插入；不受影响 `[源码确认]` |
| `tests/history-replies.test.ts:34-90` | 4 个用例：`buildReplyExcerpt`（`:35-42`）、`collectHistoryReplies` 过滤/排序/上限（`:44-67`, `:84-89`）、`filterHistoryReplies`（`:69-82`） | 纯收集/搜索逻辑，当前无净化；`HistoryReplyItem.text` 保持原文供预览（已净化）与插入（待净化）共同使用。修复应落在写入边界，不应改收集结果/`charCount`/搜索语义 `[源码确认]` |
| `tests/editing.test.ts`（15 个 `it`）与 `tests/edit-review-modal.test.ts`（4 个 `it`） | 编辑提案解析/应用/回滚/Properties 审批；`src/editing/apply.ts:147`（`replace-selection` 直接 `activeEditor.replaceRange(proposal.after, from, to)`）、`:152-157`（section 编辑）、`:173`（`create-note`）也是模型产出的原文写入笔记，但都经 Diff 审批 | **超出 BL-007 两条路径**；现有测试无危险 Markdown 夹具。若文档声称“所有模型写入都净化”需修正口径或另立条目 `[源码确认]` |
| `tests/context-pack.test.ts`、`tests/knowledge-sessions.test.ts` 等 | `grep replaceRange|sanitizeUntrustedMarkdown|assistantBlockText|insertReply` 无命中 | 无关 `[亲自验证]` |

---

## 3. 受影响断言与夹具

### 3.1 既有断言影响矩阵

| 位置 | 现有断言 | 推荐方案下影响 | 若不按推荐方案的连锁影响 |
| --- | --- | --- | --- |
| `tests/markdown.test.ts:128` | `expect(sanitizeUntrustedMarkdown(huge)).toEqual({ markdown: huge, inertFallback: true })` | **0 改动**（新增独立函数） | 若给 `sanitizeUntrustedMarkdown` 返回对象加 `changed`/`count`，此处必失败；需同步修改为含新字段的对象，且 `:94,:116,:120,:123,:200,:259` 虽只解构仍可用，但破坏兼容性 |
| `tests/markdown.test.ts:78-113` 等 | 各危险构造的 `toContain`/`not.toContain` 及精确 `toBe(' ```\nplain\n``` ')`（`:118`） | **0 改动** | 若改动共享净化器的围栏/link 文案会波及；内联 `$=` 规则若只影响含 `$=` 的 span 则不波及（现有内联代码夹具不含 `$=`） |
| `tests/markdown.test.ts:167-185` | `renderSafeMarkdown` 正常/超长/renderer 失败路径（`t3c-msg-plain`、原文 `setText`） | **0 改动**；这是渲染路径回归网 | 若让插入复用 `renderSafeMarkdown` 或改 `renderSafeMarkdown` 超长行为，会破坏此断言 |
| `tests/markdown.test.ts:187-243` | 转义图片、多行图片、shortcut ref、嵌套围栏、stale commit | **0 改动**；新插入函数应继续通过同类矩阵 | 若插入函数自行实现简化正则而漏掉这些变体，M3 会发现 |
| `tests/sidebar-view.test.ts:3278` | 整条回复插入 `toHaveBeenCalledWith('第一段\n\n第二段', expect.anything())` | **0 改动**（良性文本净化后不变；仍恰好一次 `replaceRange`） | 仅当良性文本也被改写或传入额外参数时失败 |
| `tests/sidebar-view.test.ts:2620,2637` | 历史插入 `toHaveBeenCalledWith('本周完成交互优化', cursor)` / `('建议拆分模块\n\n- 第一点', cursor)` | **0 改动**（良性文本不变，cursor 对象同一引用） | 若视图改为传自定义 pos 或二次调用会失败 |
| `tests/sidebar-view.test.ts:2624` | `Notice.messages.at(-1)` `toContain('已插入历史回复')` | **0 改动**（良性路径保持原 Notice 前缀；推荐良性文案完全保持 `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`） | 若实现给良性路径也追加「已中性化 0 处」仍能过 `toContain`，但违反计划 `:15`“无危险构造时行为与既有一致”，应由新 V4 精确断言拦住 |
| `tests/sidebar-view.test.ts:2647,2655,2817` | 取消/目标切换/不同 editor 时 `replaceSpy` 未被调用；`:2657,:2819` Notice 含 `目标笔记已切换` | **0 改动**；guard 在净化前继续拒绝，不产生插入 Notice | 若实现先净化/先发 Notice 再检查目标会失败（同时 V3 追加危险夹具下的 guard 断言） |
| `tests/sidebar-view.test.ts:979-984` | 无笔记点击整条回复插入→错误横幅 `请先打开要插入内容的 Markdown 笔记` | **0 改动**；保持 editor 检查先于净化，不抛未捕获异常 | 若净化放在 editor 检查之前且对空输入/解析抛错，可能改变错误文案/路径；V1 之外的现有用例守住 |
| `tests/sidebar-view.test.ts:3315-3317`、`:2715-2735` | 面板占位符/aria/离线错误 | **0 改动** | 无关 |
| `tests/smoke.test.ts:204-214` | command 注册与 callback | **0 改动** | 无关 |

### 3.2 夹具层面的关键结论

- **没有「不安全行为被现有测试固化」**：所有插入断言只覆盖良性内容；现有测试不能替代 BL-007 的安全回归，需要新增危险夹具。
- **最小改动原则**：既有断言 0 必须改动；可选把 `:2624` 从 `toContain('已插入历史回复')` 收紧为完整良性 Notice 精确断言，但更推荐在新增 V4 中精确断言，避免改动既有用例。
- **不要 mock 净化函数**：视图测试应让真实 `markdown.ts` 实现运行，并断言字面期望插入字符串（如 `'要点：(blocked embed: Secret.md)\n\ntrack (blocked image)...'`），否则 `replaceRange` 收到函数返回值而函数本身错也会“绿”，属于同义反复。纯函数层已由 M1–M7 钉死矩阵。
- **不要复用 `assistantBlockText` 原始文本做期望**：V2 需显式构造跨消息边界的危险构造（`![\n\nalt](...)`），证明「先拼接、后净化」。若实现先对每条消息净化再 `join('\n\n')`，会重新拼出 `![` + `](...)` 图片，M/V2 会变红。
- **既有 `SidebarTab.messages` 与 `parseEditProposals` 不应被净化污染**：`ensureRowActions` 仍用原始 `assistantBlockText` 解析提案（`ObsidianT3CodeView.ts:4872`）与复制剪贴板（`:4877`）；只应在插入写入前调用净化 API，否则会改变 `tests/editing.test.ts`/`edit-review-modal` 依赖的提案解析输入，并破坏“复制原文 Markdown”的语义。

---

## 4. TDD 用例设计

### 4.1 建议纯函数契约（待 `r10-impl-core` 最终固定；对齐报告 82 §7.1）

Wave A 报告 82（§7.1）建议导出 `neutralizeUntrustedMarkdownForInsert(raw, opts)`，返回 `{ text, changed, neutralizedCount, stats, inertFallback, inertReason? }`；报告同时接受 `sanitizeMarkdownForInsertion` 作备选名。本报告采用该契约作为主方案（测试 import 名以最终契约为准）：

```ts
export interface InsertionNeutralizationResult {
  text: string;                         // ≤40k 时为可写入的中性化 Markdown；inertFallback 时调用方不得写入
  changed: boolean;                     // text !== raw（含 CRLF/空白等归一化，不直接作为 Notice 计数）
  neutralizedCount: number;             // 语义中性化事件总数（用于 Notice「已中性化 N 处不安全内容」）
  stats?: Record<string, number>;       // 可选分类计数（embeds/images/links/fences/html/inlineDataview/...）
  inertFallback: boolean;               // true = 未中性化/不可写入（超长或拒绝），调用方不得写入 text
  inertReason?: 'oversize' | 'refused';
}
export function neutralizeUntrustedMarkdownForInsert(raw: string): InsertionNeutralizationResult;
```

- **保持旧导出不变**：`sanitizeUntrustedMarkdown(raw)` 签名/行为/返回两字段不动（`tests/markdown.test.ts:128`）；共享核心可加内部统计回调，但旧函数仍只返回 `{ markdown, inertFallback }`。`renderSafeMarkdown`/`hardenRenderedMarkdown`/`MAX_RICH_MARKDOWN_CHARS` 保持不变。
- **≤ 40,000 字符**：`text` 与现有渲染净化语义一致但启用插入专属策略（`$=`/`=`/`<%`/数学危险命令/frontmatter 等，按最终契约）；`neutralizedCount` 只计语义中性化事件，**不计** CRLF→LF、围栏尾随空白归一化、安全链接标题剥离（82 实算这些会让 `text !== raw` 产生假阳性）；`changed = text !== raw`；`inertFallback = false`。
- **> 40,000 字符（主方案：拒绝，82 §4 / 85 §5）**：`inertFallback: true`、`inertReason: 'oversize'`、`neutralizedCount: 0`；调用方（视图）**不得调用 `replaceRange`**，发 Notice 说明；`text` 不要求安全化（等价于旧函数的原文回退），但任何写入测试必须证明未落盘。对应 Notice 参考 88 §3.2：`回复超过 40,000 字符，未插入；请缩短后重试。`
  - **备选方案（若主循环要求支持长回复，82 §4 选项 B / 85 提到）**：整体包进惰性被动 `text` 代码围栏（围栏长度 = `max(3, 原文最长连续反引号数 + 1)`），或分段中性化；若采用围栏，必须另行约定标志（例如 `inertFallback: false` + `wrappedAsText: true`，或严格定义 `inertFallback: true` 仍允许写入安全围栏），避免与“`inertFallback` = 不可写入”的语义冲突；视图 Notice 用 88 §3.2 超长纯文本文案 `已插入历史回复到当前光标处（回复超长，已按安全纯文本插入，Ctrl+Z 可撤销）。` / 整条对应版本。
- **内联 Dataview / Templater / 数学 / frontmatter（82 §5/§7.2、85 §4）**：推荐在共享核心修复共享缺口后，由插入入口启用专属策略（`$=`、`=` 内联代码 span 中性化；`<%` 全局转义为 `&lt;%`；数学 `\href`/`\url`/`\require` 保守处理；首行 `---` 中性化或拒绝首行插入；`%%` 按裁决）；若预览/侧栏也要一致，则改共享 `sanitizeUntrustedMarkdown`（现有测试均不含这些构造，但会影响所有渲染输出，需同步快照/文档）。具体标记文案以最终契约为准（M7 给出推荐与属性断言）。
- **返回对象与旧测试**：新函数为独立导出，`tests/markdown.test.ts:128` 不受影响；若实现把部分字段加到旧函数（不推荐），需同步改 `:128` 并复跑全部渲染用例。

### 4.2 函数层用例（写入 `tests/markdown.test.ts`，新增 import 新插入中性化函数与 `MAX_RICH_MARKDOWN_CHARS` 已导入）

> 以下用例中的 `sanitizeMarkdownForInsertion` 为本文简称；若最终采用报告 82 的 `neutralizeUntrustedMarkdownForInsert`（或计划最终契约的其他名字/返回字段），整体替换 import 与字段访问即可，断言内容不变。M1–M7 在 HEAD 上因缺少新导出而红（模块加载/调用失败），实现导出后变绿；若实现选择扩展旧函数而非新增，需同步调整 import 名并处理 §3.1 的 `:128` 断言。

**M1（良性不变 + 覆盖率补洞）** `it('keeps benign reply Markdown byte-identical and reports no neutralization')`

夹具（**逐字不变**，实算 `inertFallback:false`）：
```ts
const benign = [
  '# 标题', '', '建议拆分模块', '', '- 第一点', '- 第二点', '',
  '[文档](https://example.com) 与 [邮件](mailto:a@b.example) 和 `inline` 与 $a < b$', '',
  '$$a < b$$', '', '[ref]: https://example.com/x', '', '[ref] 与 arr[0',
].join('\n');
```
断言：
```ts
expect(sanitizeMarkdownForInsertion(benign)).toEqual({
  text: benign,
  changed: false,
  neutralizedCount: 0,
  inertFallback: false,
});
```
说明：`arr[0` 的 `[` 没有对应 `]`，会走到 `markdown.ts:61-65` 的 `closeBracket < 0` 分支（当前 Stmts 未覆盖行 `63-64`），同时验证良性未闭合方括号不被误伤。夹具刻意避开 `<https://...>` 自动链接与 `[x](<url>)` 包裹链接（两者会被现有净化器改写，见 §6 Q5）。空串 `''` 可作为同用例第二断言 `toEqual({ text:'', changed:false, neutralizedCount:0, inertFallback:false })`。

**M2（嵌入/图片/危险链接 + 计数）** `it('neutralizes embeds, images, and unsafe links with exact markers and counts')`
```ts
const raw = '见 ![[Private.md]]、![track](https://evil.example/p.png)、[点我](javascript:alert(1))、[obs](obsidian://open?vault=x)';
const expected = '见 (blocked embed: Private.md)、track (blocked image)、点我 (blocked link)、obs (blocked link)';
expect(sanitizeMarkdownForInsertion(raw)).toEqual({
  text: expected, changed: true, neutralizedCount: 4, inertFallback: false,
});
```
附加断言安全链接保留（独立夹具，实算输出）：
```ts
const safeAndBad = '[ok](https://example.com/path) 与 [mail](mailto:user@example.com) 与 [click](javascript:alert(1)) 与 [obs](obsidian://open?vault=x)';
expect(sanitizeMarkdownForInsertion(safeAndBad).text).toBe(
  '[ok](https://example.com/path) 与 [mail](mailto:user@example.com) 与 click (blocked link) 与 obs (blocked link)',
);
```
若 core 的 `neutralizedCount` 定义不同（如按扫描轮次计数），在本用例固定语义后调整数字，但必须保持 `>0` 与 `changed:true`。

**M3（转义/多行/引用图片 + 危险引用定义）** `it('neutralizes escaped, multiline, shortcut-reference images and unsafe reference definitions')`
```ts
expect(sanitizeMarkdownForInsertion(String.raw`\![track](https://evil.example/p.png) and \![[VaultNote]]`).text)
  .toBe('track (blocked image) and (blocked embed: VaultNote)');
expect(sanitizeMarkdownForInsertion('![multi\nalt](https://evil.example/multi.png)').text)
  .toBe('multi\nalt (blocked image)');
expect(sanitizeMarkdownForInsertion('![shortcut]\n[shortcut]: https://evil.example/a.png\n[badref]: obsidian://open?vault=x').text)
  .toBe('shortcut (blocked image)\n[shortcut]: https://evil.example/a.png\n(badref: blocked link reference)');
```
第一条 `neutralizedCount` 2；第二条 1；第三条 2（shortcut 图片 + `badref` 引用定义；安全 `[shortcut]: https://...` 保留）。此用例覆盖 `markdown.ts:42-45`（反斜杠前缀嵌入）、`:51-53`（转义图片）、`:91-100`（ref/shortcut 图片）、`:106-113`（引用定义）。**注意**：上述精确输出基于当前共享净化器；报告 85 §4.3 建议插入策略把所有引用式定义一律改写为纯文本 `(label: blocked link reference)`（以免容器/跨行绕过），若最终契约采纳，则第三条第 2 行应变为 `(shortcut: blocked link reference)`；测试按契约更新。

**M4（围栏：嵌套/被动/未闭合）** `it('rewrites active fences in quotes and lists to passive text while keeping passive and unclosed fences')`
```ts
expect(sanitizeMarkdownForInsertion('> ```dataviewjs\n> await dv.io.load("x")\n> ```').text)
  .toBe('> ```text\n> await dv.io.load("x")\n> ```');
expect(sanitizeMarkdownForInsertion('- ```templater\n  <% tp.file.title %>\n  ```').text)
  .toBe('- ```text\n  <% tp.file.title %>\n  ```');
expect(sanitizeMarkdownForInsertion('~~~mermaid\ngraph TD\n~~~').text)
  .toBe('~~~text\ngraph TD\n~~~');
expect(sanitizeMarkdownForInsertion('```ts\nconst a = 1;\n```').text)
  .toBe('```ts\nconst a = 1;\n```');
expect(sanitizeMarkdownForInsertion('```ts\nconst x = 1;').text)
  .toBe('```ts\nconst x = 1;');
```
前三项 `changed:true`、`neutralizedCount:3`（若分别调用则各 1）；后两项 `changed:false`、`neutralizedCount:0`。额外可加 ` ```js`notfence `（`markdown.ts:200`）与空围栏（`:204-205`）保持原样，与现有 `:118,:121` 一致。

**M5（原始 HTML 转义 vs 内联代码/数学保留）** `it('escapes raw HTML tags and comments while leaving inline code and math intact')`
```ts
const raw = '<script>alert(1)</script> 与 <img src=x onerror=alert(1)> 与 <!-- hidden --> 与 `<img src=x>` 与 $$a < b$$';
const out = sanitizeMarkdownForInsertion(raw);
expect(out.text).toBe('&lt;script>alert(1)&lt;/script> 与 &lt;img src=x onerror=alert(1)> 与 &lt;!-- hidden --> 与 `<img src=x>` 与 $$a < b$$');
expect(out.changed).toBe(true);
expect(out.neutralizedCount).toBeGreaterThanOrEqual(1); // HTML 转义计数口径未定，不钉精确值
expect(out.inertFallback).toBe(false);
// 回退示例：纯转义字符不应被再次处理
expect(sanitizeMarkdownForInsertion('&lt;script&gt;')).toMatchObject({ text: '&lt;script&gt;', changed: false, neutralizedCount: 0 });
```
注意 `&lt;script&gt;` 实算不变 `[亲自验证]`；M5 最后一个断言用 `toMatchObject` 仅因完整对象已有 M1 精确验证，也可写成 `toEqual` 四字段完整对象以保持一致风格。

**M6（>40,000 边界 + 拒绝语义为主，围栏为备选；对齐 82 §4/§7.1、85 §5）** `it('refuses to neutralize or write replies above 40,000 chars and reports a boundary-safe inert result')`
主方案（拒绝插入，82/85 倾向）：
```ts
const atLimit = 'a'.repeat(MAX_RICH_MARKDOWN_CHARS);
expect(neutralizeUntrustedMarkdownForInsert(atLimit)).toMatchObject({
  text: atLimit, changed: false, neutralizedCount: 0, inertFallback: false,
});

const over = 'x'.repeat(MAX_RICH_MARKDOWN_CHARS + 1);
const overOut = neutralizeUntrustedMarkdownForInsert(over);
expect(overOut.inertFallback).toBe(true);
expect(overOut.inertReason).toBe('oversize');
expect(overOut.neutralizedCount).toBe(0);
// 契约约定 inertFallback=true 时调用方不得写入 text；视图层由 V5 证明未调用 replaceRange。
// 若契约规定 text 仍保留原文（沿用旧函数回退行为），可加：
// expect(overOut.text).toBe(over); expect(overOut.changed).toBe(false);

const hostileOver = '![[Secret.md]]\n```dataviewjs\nawait dv.io.load("x")\n```\n' + 'z'.repeat(MAX_RICH_MARKDOWN_CHARS);
const hostileOut = neutralizeUntrustedMarkdownForInsert(hostileOver);
expect(hostileOut.inertFallback).toBe(true);
expect(hostileOut.inertReason).toBe('oversize');
expect(hostileOut.neutralizedCount).toBe(0);
```
备选方案（若最终契约选择 82 §4 选项 B 的惰性被动围栏而非拒绝）：测试改为精确断言围栏结构（以下为实算/设计输出，验证 O(n) 且不可提前闭合）：
```ts
const over = 'x'.repeat(MAX_RICH_MARKDOWN_CHARS + 1);
expect(neutralizeUntrustedMarkdownForInsert(over).text).toBe('```text\n' + over + '\n```');
const ticks = '```\n' + 'y'.repeat(MAX_RICH_MARKDOWN_CHARS);
const tickOut = neutralizeUntrustedMarkdownForInsert(ticks);
expect(tickOut.text.startsWith('````text\n')).toBe(true); // 围栏长度 = max(3, 最长反引号串+1)
expect(tickOut.text.endsWith('\n````')).toBe(true);
expect(tickOut.text.slice('````text\n'.length, -'\n````'.length)).toBe(ticks);
```
**关键**：无论选拒绝还是围栏，都绝不能像旧 `sanitizeUntrustedMarkdown` 那样把含危险构造的超长原文当普通 Markdown 交给 `replaceRange`；该测试在 HEAD 上因新导出缺失而红，V5 则直接抓住原样落盘行为。注意 82/85 实算 40k 病理输入（`'[a]('.repeat(10000)`）共享净化器耗时 1.6–3.9 s；若选围栏方案必须不调用旧净化器且加长度/性能向量（`it('handles pathological oversize input without quadratic sanitization')` 可断言耗时上限或只验证包裹 O(n) 输出）。

**M7（内联 Dataview JS，策略待裁决）** `it('neutralizes inline Dataview JS code spans when enabled by the insertion policy')`
实算现状（`[亲自验证]`）：`` `$= dv.io.load("Private.md")` `` 与 `` `` `$= nested` `` `` 均**原样输出**；`` `= this.file.name` `` 也原样。
- 若采纳推荐规则（shared sanitizer 或 insertion-only），精确断言：
  ```ts
  expect(sanitizeMarkdownForInsertion('`$= dv.io.load("Private.md")`').text)
    .toBe('(blocked inline query: $= dv.io.load("Private.md"))'); // 标记文案最终由契约/UX 定
  ```
  并在 `tests/markdown.test.ts` 追加共享净化器断言（若规则落在 `sanitizeUntrustedMarkdown`）：
  ```ts
  expect(sanitizeUntrustedMarkdown('`$= dv.io.load("Private.md")`').markdown)
    .toBe('(blocked inline query: $= dv.io.load("Private.md"))');
  // 既有内联代码保留不受影响
  expect(sanitizeUntrustedMarkdown('`<img src=x>`').markdown).toBe('`<img src=x>`');
  ```
- 若只要求插入函数、且标记文案未定，用非脆弱属性断言：
  ```ts
  const out = sanitizeMarkdownForInsertion('`$= dv.io.load("Private.md")`');
  expect(out.changed).toBe(true);
  expect(out.neutralizedCount).toBeGreaterThanOrEqual(1);
  expect(out.text).not.toMatch(/`\s*\$=/);      // 不存在以 $= 开头的内联代码 span
  expect(out.text).toContain('dv.io.load');      // 保留可见内容，非整段删除
  ```
- 若 Wave A 裁定 `$=` 不在 BL-007 范围，则本用例降级为文档化的「残余风险」测试或推迟到 SEC-7；**不要**在未裁决前写一个 HEAD 就通过的 `expect(out.text).toBe(raw)` 伪测试。

**M8（可选，渲染一致性）** `it('matches sanitizeUntrustedMarkdown output for the same in-range fixture')`：对 M2 的 `raw` 断言 `sanitizeMarkdownForInsertion(raw).text === sanitizeUntrustedMarkdown(raw).markdown`（同时已断言字面期望，非同义反复）。若 M7 规则只落在插入函数，则此一致性仅对 M2 成立，需注明例外。

### 4.3 视图层用例（写入 `tests/sidebar-view.test.ts`）

通用要点：
- 使用真实 `markdown.ts`，**不要** `vi.mock('../src/ui/markdown')`。
- 整条回复路径可用 CLI 夹具（同 `:912-927`：`cliMocks.listThreads`/`readThread` + `switchThread` + `waitUntil`）或 RPC harness（同 `:3243-3266`）；历史面板必须用 CLI 夹具（`openHistoryReplyPicker` 走 `readThreadMessagesForPicker` → CLI `readThread`）。
- 断言前先记 `const noticeCount = (Notice as unknown as { messages: string[] }).messages.length;`，点击后断言 `length === noticeCount + 1` 与 `messages.at(-1)` 精确/子串，避免历史用例残留误判。
- 每次结束 `await view.onClose()`；`afterEach` 会 `restoreAllMocks`，但清理 DOM 事件仍需 `onClose`。

**V1（整条回复危险内容）** `it('neutralizes untrusted Markdown when inserting a whole assistant reply (BL-007)')`
> HEAD 上行为性红：`replaceRange` 收到原始 `要点：![[Secret.md]]...` 且 Notice 不含 `中性化`。

夹具（CLI 路径，单条 assistant 即整条回复；或 RPC harness）：
```ts
const raw = '要点：![[Secret.md]]\n\n![track](https://evil.example/p.png)\n\n```dataviewjs\nawait dv.io.load("Secret.md")\n```';
const expected = '要点：(blocked embed: Secret.md)\n\ntrack (blocked image)\n\n```text\nawait dv.io.load("Secret.md")\n```';
const thread = makeThread({ threadId: 'th-sec', title: '安全回复' });
cliMocks.listThreads.mockResolvedValue([thread]);
cliMocks.readThread.mockResolvedValue({
  thread,
  messages: [{ role: 'user', text: '问' }, { role: 'assistant', text: raw }],
});
const { view, root, app } = setupView();
const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
const cursor = { line: 2, ch: 4 };
activeView.editor.getCursor = () => cursor;
const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
await view.onOpen();
await waitReady(view);
await (view as unknown as { switchThread: (t?: CliThread) => Promise<void> }).switchThread(thread);
await waitUntil(() => root.querySelectorAll('.t3c-msg-actions').length === 1);
await flush();
const before = (Notice as unknown as { messages: string[] }).messages.length;
root.querySelector('[aria-label="插入整条回复到当前光标处"]')!.click();
await flush();
expect(replaceSpy).toHaveBeenCalledTimes(1);
expect(replaceSpy).toHaveBeenCalledWith(expected, cursor);
const notices = (Notice as unknown as { messages: string[] }).messages;
expect(notices).toHaveLength(before + 1);
expect(notices.at(-1)).toBe('已插入当前光标处（已中性化 3 处不安全内容，Ctrl+Z 可撤销）。'); // 文案以 UX 定稿为准
await view.onClose();
```
说明：
- `expected` 来自实算 `[亲自验证]`；3 处 = embed 1 + image 1 + fence 1。
- `toHaveBeenCalledTimes(1)` + 同一 `cursor` 对象验证「单次 `replaceRange`、光标参数未被丢弃」；不调用 `editor.transaction`（mock 无此方法）。**Ctrl+Z/undo 在单测中只能验证仍走单一 `replaceRange` 且 Notice 保留 `Ctrl+Z` 提示**，真实撤销栈需隔离 Obsidian 测试库实测（§6 Q7）。
- Notice 精确文案待 `r10-ux-copy-docs`/UX 定稿；若尚未定稿，先断言 `toContain('已插入')`、`toContain('中性化')`、`toContain('Ctrl+Z')`、且不等于良性 Notice，实现定稿后替换为精确 `toBe`。
- 归组夹具若用 `createRpcHarness`（同 `:3243-3266`），需在 `ThreadDetail` 中提供 `turnItems:[]`、`runtimeRequests:[]`、`contextUsage:{status:'unknown'}`、`runIds`、`lastSequence`、`synchronized` 等字段，并 `switchThread` 后等待 `.t3c-msg-actions`；不要把 `ensureRowActions` 的 `.t3c-msg-actions` 数量写成硬编码行数以外的脆弱选择器。

**V2（跨段拼接后再净化）** `it('neutralizes constructs formed only after joining consecutive assistant paragraphs (BL-007)')`
> HEAD 上行为性红：两条 assistant 消息分别含 `前缀 ![` 与 `alt](https://evil.example/a.png) 后缀`，拼接后原样插入会形成远程图片；若实现先净化每条再 join 也会重新拼出图片。

夹具：两条连续 assistant 消息 `['前缀 ![', 'alt](https://evil.example/a.png) 后缀']`（同一 RPC detail 或 CLI messages）。`assistantBlockText` 先 `join('\n\n')` 得到 `'前缀 ![\n\nalt](https://evil.example/a.png) 后缀'`，实算净化输出为 `'前缀 alt (blocked image) 后缀'` `[亲自验证]`。
断言：
```ts
expect(replaceSpy).toHaveBeenCalledTimes(1);
expect(replaceSpy).toHaveBeenCalledWith('前缀 alt (blocked image) 后缀', cursor);
expect(notice).toMatch(/中性化/);
```
可加第二夹具（嵌入跨段）：`['前缀 ![[Pri', 'vate]] 后缀']` → join 后 `'前缀 ![[Pri\n\nvate]] 后缀'` → 实算输出 `'前缀 (blocked embed: Pri\n\nvate) 后缀'` `[亲自验证]`，证明跨段嵌入不会漏网。
此用例也验证 `assistantBlockText` 未被改动（仍按段落拼接）且操作按钮仍只在最后一段出现（可同时断言第一行无 `.t3c-msg-actions`）。

**V3（历史面板危险内容 + 预览 + 目标切换守卫）** `it('neutralizes untrusted Markdown when inserting a history reply and keeps the target-switch guard (BL-007)')`
> HEAD 上行为性红：点击插入后 `replaceRange` 收到原始 `看 ![[Private.md]] 和 [点我](javascript:alert(1))`；预览已净化（`renderSafeMarkdown`），插入未净化，正好体现两路径不一致。

夹具（照 `:2581-2603` CLI 模式）：
```ts
const threadA = makeThread({ threadId: 'th-a', title: '安全历史', updatedAt: '2026-12-17T10:00:00Z' });
cliMocks.listThreads.mockResolvedValue([threadA]);
cliMocks.readThread.mockResolvedValue({
  thread: threadA,
  messages: [{ role: 'assistant', text: '看 ![[Private.md]] 和 [点我](javascript:alert(1))' }],
});
const { view, root, app } = setupView();
const activeView = app.workspace.getMostRecentLeaf(app.workspace.rootSplit)!.view as MarkdownView;
const cursor = { line: 1, ch: 0 };
activeView.editor.getCursor = () => cursor;
const replaceSpy = vi.spyOn(activeView.editor, 'replaceRange');
await view.onOpen(); await waitReady(view);
await view.openHistoryReplyPicker();
await waitUntil(() => root.querySelector('.t3c-rp-preview')?.textContent.includes('(blocked embed: Private.md)') === true);
expect(root.querySelector('.t3c-rp-preview')?.textContent).not.toContain('![[Private.md]]');
const before = (Notice as unknown as { messages: string[] }).messages.length;
root.querySelector('.t3c-rp-insert')!.click();
await flush();
expect(replaceSpy).toHaveBeenCalledTimes(1);
expect(replaceSpy).toHaveBeenCalledWith('看 (blocked embed: Private.md) 和 点我 (blocked link)', cursor);
const notices = (Notice as unknown as { messages: string[] }).messages;
expect(notices).toHaveLength(before + 1);
expect(notices.at(-1)).toBe('已插入历史回复到当前光标处（已中性化 2 处不安全内容，Ctrl+Z 可撤销）。'); // UX 文案定稿后对齐
expect(root.querySelector('.t3c-reply-palette')!.hidden).toBe(true);

// 危险历史项 + 目标笔记已切换：净化前/后都不得插入，仍提示目标已切换
replaceSpy.mockClear();
const beforeGuard = notices.length;
await view.openHistoryReplyPicker();
await waitUntil(() => root.querySelector('.t3c-rp-item') !== null);
activeView.file = { path: 'other.md', name: 'other.md', basename: 'other' } as never;
root.querySelector('.t3c-rp-insert')!.click();
await flush();
expect(replaceSpy).not.toHaveBeenCalled();
expect(notices).toHaveLength(beforeGuard + 1);
expect(notices.at(-1)).toContain('目标笔记已切换');
await view.onClose();
```
`expected` 实算 `[亲自验证]`；2 处 = embed 1 + blocked link 1。预览断言利用 `renderSafeMarkdown` 既有行为；插入后 `renderReplyPreview` 的 `shouldCommit` 与关闭清理均由 `closeReplyPalette` 处理（`:1213-1230`）。键盘 `Enter` 入口与按钮共用 `insertReplyFromPalette`，现有 `:2626-2638` 已覆盖入口分发，本用例不必重复键盘路径；若要覆盖也可把首次插入改为对 `.t3c-rp-search` 派发 `keydown Enter`。

**V4（良性内容逐字不变 + 既有 Notice）** `it('keeps benign insertion byte-identical with the existing notice (BL-007)')`
> 回归守卫（HEAD 即绿，修复后仍绿）。可只测整条回复（历史良性路径已有 `:2620,:2637` 精确插入与 `:2624` Notice 前缀），也可两条路径各断言。
```ts
const benign = '建议保留 **重点** 与 [文档](https://example.com) 和 `code` 与 $a < b$';
// ...整条回复插入夹具（单条 assistant = benign）...
expect(replaceSpy).toHaveBeenCalledWith(benign, cursor);
expect(notices.at(-1)).toBe('已插入当前光标处（Ctrl+Z 可撤销）。');
expect(notices.at(-1)).not.toContain('中性化');
```
历史良性路径可选在 V3 的独立第二次打开前或新增小用例中断言精确 `'已插入历史回复到当前光标处（Ctrl+Z 可撤销）。'`（并保留既有 `:2624` 不动；或最小改动把 `:2624` 的 `toContain` 收紧为 `toBe` 完整串，前提是实现保证良性 Notice 完全不变）。

**V5（超长回复视图路径，按 Q2 裁决二选一）** `it('never inserts an oversized reply as raw Markdown (BL-007)')`
> HEAD 上行为性红：超长输入使旧净化器走 `inertFallback:true` 返回原文；若视图直接复用旧函数会把含危险构造的超长文本原样写入。
- 主方案（拒绝插入，82/85 倾向）：两条路径（整条回复与历史面板）各覆盖或至少一条 + 纯函数 M6；夹具 `const raw = '![[Secret.md]]\n' + 'x'.repeat(MAX_RICH_MARKDOWN_CHARS + 1);`
  ```ts
  expect(replaceSpy).not.toHaveBeenCalled();
  const notices = (Notice as unknown as { messages: string[] }).messages;
  expect(notices.at(-1)).toBe('回复超过 40,000 字符，未插入；请缩短后重试。'); // 88 §3.2 建议文案，最终 UX 定稿后对齐
  // 历史面板：按最终契约断言面板保持打开或关闭（82 §7.4 指出待 UX 决定），但不得出现「已插入」Notice
  ```
  若整条回复与历史面板的拒绝 Notice 文案不同，按 88/最终契约分别精确断言；同时可加 `expect(notices.at(-1)).not.toContain('已插入')`。
- 备选方案（若选择惰性围栏）：视图必须把 API 返回的安全文本写入，而非绕开 API：
  ```ts
  expect(replaceSpy).toHaveBeenCalledTimes(1);
  const inserted = replaceSpy.mock.calls[0]![0] as string;
  expect(inserted.startsWith('```text\n')).toBe(true); // 若 raw 含 ``` 则围栏为 4 个反引号
  expect(inserted.endsWith('\n```')).toBe(true);
  expect(inserted).not.toBe(raw);
  expect(notices.at(-1)).toMatch(/已插入.*(纯文本|超长)/);
  ```
- 由于 `raw.length = 40,020` 量级，构造与比较很快（现有 `tests/markdown.test.ts:127-128` 同规模）；若视图在 Notice 分支上区分 `inertFallback`/`inertReason`，V5 是覆盖该分支所必需。组合 `MAX_RICH_MARKDOWN_CHARS` 已从 `src/ui/markdown.ts` 导出，测试可直接 import。

**V6（可选）** `it('clears a previous action error after a sanitized whole-reply insert')`：先按 `:978-984` 置空 leaf 点击→错误横幅，再恢复 leaf、点击危险回复成功插入，断言横幅隐藏/`actionError` 清除且 Notice 为中性化文案。用于守住重构后 `ObsidianT3CodeView.ts:4885` 的 `setActionError(undefined)` 行为；非本任务最低必需。

### 4.4 测试质量约束与红→绿步骤

- **避免同义反复**：纯函数断言字面精确字符串（§4.2 已给出实算输出）；视图断言字面期望插入串，而不是 `expect(replaceSpy).toHaveBeenCalledWith(sanitizeMarkdownForInsertion(raw).text, ...)`。
- **避免只断言 `not.toContain('![[Secret.md]]')`**：防止“把整段删掉/清空”也通过；每个危险用例同时断言良性上下文保留（如 `见`、`要点：`、末尾文本）与精确中性化标记；超长惰性围栏则断言围栏结构 + 正文逐字保留。
- **精确 Notice**：良性路径断言完整既有文案；危险路径在 UX 文案定稿后断言完整新文案（含数量与 `Ctrl+Z`）；未定稿前至少断言 `已插入` + `中性化` + `Ctrl+Z` 且与良性文案不同。
- **不 mock 净化器、不 mock `Notice`**：使用 `tests/__mocks__/obsidian.ts:333-338` 的真实 `Notice.messages` 收集；不 mock `markdown.ts`。
- **异步等待稳健**：沿用 `waitUntil`/`flush`，避免新增固定 `setTimeout`；`openHistoryReplyPicker` 后等待 `.t3c-rp-item` 或预览文本（同 `:2606,:2629`）；点击后 `await flush()`；结束 `onClose()`。
- **TDD 顺序**：
  1. 在 `tests/markdown.test.ts` 加 M1–M7（导入新导出），在 `tests/sidebar-view.test.ts` 加 V1–V5；`npx vitest run tests/markdown.test.ts` 预期 M1–M7 红（缺少导出；若先只加导出桩则 M1 绿、其余按行为红）；`npx vitest run tests/sidebar-view.test.ts -t "neutralizes|keeps benign insertion|oversized"` 预期 V1/V2/V3/V5 行为性红（实际收到原文）、V4 绿。
     - 注意静态具名 import 缺失导出可能让整个 `tests/markdown.test.ts` 在模块加载阶段就失败（既有 6 个旧用例随之无法收集），这也是合法红灯；若希望旧用例在 HEAD 上仍单独可跑、新用例逐条红，可在实现前先加一个仅抛错/返回原文的导出桩，或测试内用命名空间导入 `import * as markdown` 并断言 `typeof markdown.sanitizeMarkdownForInsertion === 'function'`。无论哪种，`tests/sidebar-view.test.ts` 的 V1/V2/V3/V5 在 HEAD 上都能给出“实际收到原始危险文本”的行为性红灯（视图测试不依赖新导出即可编写）。
  2. 实现 `markdown.ts` 纯函数（超长惰性围栏 + metadata；内联 `$=` 按 Q3 裁决）→ `tests/markdown.test.ts` 全绿（含既有 6 用例）。
  3. 修改 `ObsidianT3CodeView.ts:4881-4887` 与 `:1197-1211`（以及 imports）调用新 API 并组合 Notice；`tests/sidebar-view.test.ts` 相关用例全绿，既有 51 用例不回退（重点 `:979-984,:2620-2657,:2781-2820,:3270-3278`）。
  4. 全量门禁（PowerShell）：`typecheck`、`lint`、`lint:obsidian`、`test:coverage`、`build` + `node scripts/verify-bundle.mjs`；核对 `main.js` < 294,912 B。
- **红绿证据记录**：把失败输出（实际收到原文的 `AssertionError`）与修复后通过输出记入实现子 Agent 报告/QA 报告，避免只声称“先红后绿”。

### 4.5 与同轮 Wave A 报告 81/82/85/88 的对齐补充（写作期间新落盘，供协调者收敛契约）

> 说明：81/82/85/88 在本报告初稿完成后出现；以下为只读对照，未改动其文件。它们与本文一致的结论不再重复，只列「对测试设计有增量」的部分。

- **81（路径枚举）**：确认绕过编辑审批的恰好是两条 `replaceRange` 路径（`ObsidianT3CodeView.ts:4884`、`:1207`）；结构化编辑（`src/editing/apply.ts`）与复制剪贴板（`:4876-4880`）为设计内非目标/相邻出口（与本报告 §2.3/§6 Q6 一致）；§5 同样确认现有测试未覆盖插入净化。§7 提到 `t3c-edit` 提案围栏保留与否、光标「打开时捕获 vs 插入瞬间读取」（`:1207` 在插入时 `getCursor()`）为开放问题；若契约改动光标捕获语义，会波及现有 `tests/sidebar-view.test.ts:2599-2620`（`getCursor` spy/同一 cursor 断言），需单列决策，B 轮默认保持插入瞬间读取以维持既有测试。
- **88（UX 文案）**：其 §3.2 精确 Notice 与本报告 V1/V3 建议完全一致：
  - 历史良性：`已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`；整条良性：`已插入当前光标处（Ctrl+Z 可撤销）。`
  - 历史中性化：`已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`；整条中性化：`已插入当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
  - 超长：纯文本插入分支 `…（回复超长，已按安全纯文本插入，Ctrl+Z 可撤销）。`；拒绝分支 `回复超过 40,000 字符，未插入；请缩短后重试。`
  - 不动 `aria-label="插入整条回复到当前光标处"`（`tests/sidebar-view.test.ts:979,3276` 精确查询）与 `.t3c-rp-foot` 文案（`:1006`，现有测试未断言）。V1–V5 的精确 Notice 可直接采用 88 §3.2 文案，无需等额外交互；若最终只返回布尔值（无 N），用 88 退化文案并相应改 V1/V3 断言。
- **82（净化能力目录）**：其 §7.1 推荐命名/返回形状（已并入 §4.1：`neutralizeUntrustedMarkdownForInsert`、`stats`、`inertReason`）；§4/§6.4 主张以拒绝作为超长默认（已并入 M6/V5/Q2）；§7.1 指出 `changed` 不能当 Notice 计数（CRLF、围栏尾随空白、安全链接 `"title"` 剥离都会改变字符串，`[x](https://example.com "title")` → `[x](https://example.com)`）；§8.4 列出未覆盖测试向量与幂等性要求（见下）。其 §8 向量可直接作为本报告 M1–M7 的扩展清单。
- **85（威胁模型）**：§4/§5 给出更多共享净化器绕过（嵌套图片/链接、标题未闭合括号、货币 `$` 吞掉净化、反斜杠转义反引号、多级容器围栏、引用定义容器/跨行、`<%`、数学命令、frontmatter/上下文拼接）；建议保留 `[[wikilink]]`，对 `$=`/`=`/`<%`/数学危险命令/首行 `---` 做插入策略，并在视图层加「光标在 frontmatter 内拒绝/警告」上下文守卫。若这些纳入 BL-007，测试必须同步扩展；否则 README/CHANGELOG 不得声称已覆盖。

**若按 82/85 修复共享核心/收紧插入策略，建议追加的向量（按最终契约选精确或属性断言）**：

> 证据说明：本报告亲自实算复核了 N8/N9/N11/N12 以及前文 M1–M7 的 HEAD 输出 `[亲自验证]`；N1–N7、N10、N14 的现状来自报告 82/85 的实跑记录 `[文档描述]`（未逐条复跑）；N13/N15 为设计性建议 `[推测]`。实施前用与 §1 相同的内存 runner 复跑确认。

| # | 输入（示例） | HEAD 现状 `[亲自验证/文档描述]` | 期望（建议） |
| --- | --- | --- | --- |
| N1 | `[![alt](https://evil.example/x.png)](https://example.com)` | 原样保留（远程图片 + 链接） | 阻断图片（如 `alt (blocked image)`），不产生活跃图片；82 B4/85 G1 |
| N2 | `![a [b]](https://evil.example/x.png)` | 输出 `a [b (blocked image)](https://...)`（产生新链接） | 不残留原始 URL/图片语法；82 B5/85 G1/G2 |
| N3 | `![alt](https://evil.example/x.png "a(b")` | 原样保留 | `alt (blocked image)`；82 G3/85 G3 |
| N4 | `I paid $5 for ![[Secret]] and $10` | 原样保留 | `(blocked embed: Secret)`（收紧 `$` 数学定界）；82 §1/85 G9 |
| N5 | `` \`![[Secret]]\` ``（反斜杠转义反引号） | 原样保留 | 阻断嵌入；82 §3.3/85 G8 |
| N6 | `> - > ```dataviewjs`、`- - ```dataviewjs`、`[^1]: ```dataviewjs` | 原样保留 | 围栏改 `text`；82 D/G5、85 D2/D3 |
| N7 | `> [ref]: javascript:alert(1)`、`[ref]:\njavascript:alert(1)` | 原样保留（容器/跨行） | 改写为 blocked ref；85 G9、82 §4.3 |
| N8 | `<% tp.file.title %>`、`<%* await require("fs") %>`（正文/行内代码/围栏） | 原样保留 | `&lt;%` 或 blocked marker；85 G4、82 §5 |
| N9 | `` `$= dv.io.load("Secret")` ``、`` `= this.file.name` ``（单/双反引号） | 原样保留 | 非代码文本/阻断标记；82 G7/E1、85 G7 |
| N10 | `$\href{javascript:alert(1)}{x}$` | 原样保留 | 按契约中性化数学危险命令；85 G6/82 §5 |
| N11 | `---\ntitle: injected\n---` 在文件首行插入 | 原样保留；纯函数无法感知光标位置 | 首行 `---` 中性化（如 `\---`）或视图拒绝首行插入；光标在前言区拒绝/警告（需视图测试与 fake `metadataCache.frontmatterPosition`）；85 G11/G12/H1/K1 |
| N12 | `[[Note]]`、`[[Note|alias]]` | 不变 | **保留**（内部链接；作为决策性回归断言写入）；82/85 建议 |
| N13 | 幂等性：`out = neutralizeUntrustedMarkdownForInsert(raw); out2 = neutralizeUntrustedMarkdownForInsert(out.text)` | — | `out2.text === out.text` 且 `out2.neutralizedCount === 0`（对非 `inertFallback` 结果）；82 §8.3 |
| N14 | 计数向量：`![[A]] ![b](https://x/y.png) [c](javascript:1) <script> ```dataviewjs\nx\n``` ` | — | `stats` 各为 1、`neutralizedCount === 5`（按最终计数口径）；82 §8.3 |
| N15 | 上下文拼接（视图）：光标在已有代码围栏/已有 `[label]` 后插入 | — | 若契约纳入上下文守卫：拒绝/警告或在插入文本前后加安全换行；否则文档化残余；85 K2/K3 |

> 测试规模提示：若 N1–N14 全部落地，`tests/markdown.test.ts` 将新增约 20–30 个纯函数用例（与 82 §6.4 估算一致）；再加视图 5–8 个（含可选的 frontmatter 守卫、超长拒绝/围栏分支、跨段拼接），总用例约 530–545（40 文件不变）。若最终契约仅做最小插入封装而不修复共享核心，则 N1–N11/N14 不应写成“已修复”用例，但应在计划/README 明确残余风险（82 §6.3、85 §4）。

---

## 5. 覆盖率与阈值注意

- **配置事实** `[源码确认]`：`vitest.config.mts:14-21`：
  - `coverage.include: ['src/**']`，provider `v8`，reporter `text`/`html`（`:15-17`）；
  - 仅有两条 per-file 100% 阈值：`'src/context.ts'` 与 `'src/t3/{rpc,transcript}.ts'`（branches/functions/lines/statements 均 100，`:18-21`）；
  - **没有全局 thresholds**；`markdown.ts`、`ObsidianT3CodeView.ts` 不受 per-file 强制阈值约束（整体下降只能靠计划门禁人工/QA 对比基线发现）。
- **当前基线** `[文档描述]`：`STATE.md:65`（迭代 9 最终门禁，PowerShell 7.6.11）——40 文件 / **511 用例**全过；整体 **87.71% Stmts / 81.12% Branch / 90.45% Funcs / 87.71% Lines**；`main.js` 288,117 B（门禁 294,912 B，余量 6,795 B / 2.30%）。任务书给定 `markdown.ts` **98.79% Stmts**（未覆盖 `markdown.ts:61-65` 的 `closeBracket < 0` 分支；现有测试夹具的 `[` 都有对应 `]`，静态核对一致 `[源码确认]`）；`ObsidianT3CodeView.ts` **82.33% Stmts**（`74-r9-qa.md:33` 记录两次运行 82.28 vs 82.33 抖动；`58-r8-bundle-budget.md:20` 为 82.03）`[文档描述]`。
- **预期变化** `[推测]`：
  - 新增 M1–M7 后，`markdown.ts` 现有未覆盖行 `63-64` 被 M1 覆盖，Stmts 有望从 98.79% 升至 100%；新函数新增约 20–40 条语句（若按 82/85 修复共享核心则更多），若 M1–M7 覆盖 `changed/neutralizedCount/inertFallback/inertReason` 各分支，应保持 ≥98.79% 并争取 100%。注意 M5 的 HTML 计数分支、M6 超长边界/拒绝分支（若选围栏则含围栏长度分支）、M7 若启用 `$=` 分支要分别覆盖，避免新增未覆盖行拉低整体。
  - `ObsidianT3CodeView.ts` 新代码约 10–20 行；V1/V3 覆盖危险分支，V4/既有良性用例覆盖良性分支，V5 覆盖超长分支（若视图中存在独立判断）；预计该文件维持 82% 左右并略升。
  - 整体变更仅集中在两个 `src` 文件，整体 coverage 预计与基线持平或小幅上升（±0.1pp 内）；**不要为了覆盖率写无断言/重复用例**。
- **运行环境坑**：`LESSONS.md:51-53` / `EVALUATION.md:7,35`：Git Bash 下 `process.cwd()` 盘符小写导致 v8 coverage 同文件双条目（小写项 0%），误触发 per-file 100% 阈值失败；必须在 PowerShell 下运行 `npm run test:coverage`（CI `D:\a\...` 不受影响）。本报告未跑 coverage（避免与其他 Agent 并发）；基线数字来自 `STATE.md`/QA 报告 `[文档描述]`。
- 测试数量/耗时：最低新增 12 个 `it`（markdown 7 + view 5；可选 V6 则 13）→ 总用例约 **523**（40 文件不变）；若按 82/85 扩展到 §4.5 向量则约 530–545。`tests/sidebar-view.test.ts` 占整套测试主要耗时（历史约 8.5s，`03-test-suite-audit.md:6`；本次 6 个定向用例 3.32s），新 view 用例均为内存 fake DOM + `readThread` mock，预计增加约 1s 以内 `[推测]`。计划门禁要求不低于 40 文件 / 511 用例，满足。
- **包体注意**：测试文件不进 `main.js`；新增运行时代码在 `markdown.ts`（含围栏辅助/计数）与 `ObsidianT3CodeView.ts`（调用与 Notice）。当前余量仅 6,795 B，需在实现后看 `main.js` 字节数（计划 `:18`），避免新函数引入大正则/重复解析逻辑；优先复用现有 `sanitizeUntrustedMarkdown` 逻辑而非复制整套正则 `[推测]`。

---

## 6. 风险与开放问题（实施前需裁决）

1. **Q1（core 契约）新函数名与 metadata 语义**：按 §4.1/报告 82 §7.1 建议 `neutralizeUntrustedMarkdownForInsert(raw) => { text, changed, neutralizedCount, stats?, inertFallback, inertReason? }`（备选名 `sanitizeMarkdownForInsertion`）；需确认 `changed` 是 `text !== raw`（保守，CRLF/空白/链接标题等归一化也会为 true）还是「发生危险中性化或惰性降级」；`neutralizedCount`/`stats` 按语义事件计数（不计归一化），HTML 转义按标签数还是 `<` 数、围栏按次还是行需写死。无论选哪种，`tests/markdown.test.ts:128` 的旧函数精确返回必须保持 `[源码确认]`。
2. **Q2（core/UX）超长 >40,000 策略**：报告 82（§4）与 85（§5）倾向 **拒绝插入 + Notice（fail-closed）**，并指出 40k 病理输入存在 O(n²) 耗时；本文初稿曾推荐惰性 `text` 围栏（保内容、O(n) 包裹、可单测），现以拒绝为主方案、围栏为备选。需协调者在最终契约二选一：拒绝时视图 `replaceRange` 不调用、Notice 采用 88 §3.2 `回复超过 40,000 字符，未插入；请缩短后重试。`（历史面板保持打开或关闭待 UX 定）；围栏时另定标志与 Notice `…（回复超长，已按安全纯文本插入，Ctrl+Z 可撤销）。`。对应 M6/V5 断言按裁决固定 `[推测]`。
3. **Q3（Wave A 威胁模型/净化目录）内联 Dataview JS 与 DQL**：计划 `:13` 提到 `` `$=` ``；报告 82（§5.2/§7.2/§8.2）与 85（E1/§4.5）均确认 `` `$=` `` 与 `` `= ...` `` 在行内代码（含双反引号）中当前原样保留并建议插入策略中性化，同时修复反斜杠转义反引号绕过（N5）。需裁决：精确改写形式（整段 blocked 标记 vs 保留代码 span 但改写前缀）、是否也落入共享 `sanitizeUntrustedMarkdown`（影响预览/侧栏；现有测试无 `$=` 夹具，不破坏既有断言，但改变渲染输出需文档说明）或仅插入函数；M7 精确输出/属性断言随裁决固定；若暂不处理，应明确残留风险，不要用“已全部净化”措辞。
4. **Q4（Wave A 威胁模型）其它残余向量与范围**：实算显示以下输入当前不变：普通 wikilink `[[Note]]` / `[[Note|alias]]` / `[[Note#^block]]`、裸 `<% tp.file.title %>` / `<%* ... %>`（Templater 语法，位于围栏外）、数学 `\href{javascript:...}`（Obsidian MathJax 行为未验证）、frontmatter `---\ntitle:...\n---`（在光标 0 插入可能改变笔记 Properties）、`%% ... %%` 隐藏注释，以及把已净化回复插入到现有代码围栏/行中间时的上下文拼接。报告 82/85 建议：`[[wikilink]]` **保留**（作为决策性断言 N12）；`<%`、数学危险命令、首行 `---` 纳入插入策略；视图加 frontmatter 内光标守卫（需 `metadataCache.frontmatterPosition` 夹具）；`%%`/上下文拼接（K2/K3）视范围决定。需明确哪些属于 BL-007、哪些登记后续（SEC-7 或新 backlog）；每项纳入时补对应纯函数/视图断言（策略未定前不加“HEAD 也通过”的空断言），详见 §4.5 N1–N15。
5. **Q5（UX 文案）Notice 精确文案与计数**：推荐良性保持现状：整条 `已插入当前光标处（Ctrl+Z 可撤销）。`、历史 `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`；危险变为 `已插入当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。` / `已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`（与 88 §3.2 完全一致）；超长见 Q2。另需注意 `changed` 误报：82 实算 CRLF→LF（`line1\r\nline2` → `line1\nline2`）、围栏尾随空白归一化（```` ```ts ```` → ` ```ts`）、安全链接标题剥离（`[x](https://example.com "title")` → `[x](https://example.com)`）都会使 `text !== raw`，但并非危险中性化；此外现有净化器会把正常 autolink `<https://example.com>` 转义为 `&lt;https://example.com>`。因此应内部统计语义事件 `neutralizedCount`（82 §7.1），`changed` 仅用于调试/预览；`changed = neutralizedCount > 0 || inertFallback` 或独立判定可避免“已中性化”误报。M1 良性夹具已避开这些构造，M1 断言 `changed:false`；若 core 选择以 `text !== raw` 做 `changed`，需在契约注明或在 M1 中避免 CRLF/标题链接（当前已避免）并接受生产端保守提示。
6. **Q6（范围/顺序）其它写入路径与拼接顺序**：`src/editing/apply.ts:147,152-157,173`（经 Diff 审批的编辑提案）仍写模型原文；`assistantBlockText` 的复制按钮（`:4876-4880`）也保留原文到剪贴板；`parseEditProposals`（`:4872`）继续消费原文。确认这些均为有意非目标并在文档/评审中说明；插入路径必须「先 `assistantBlockText` 拼接、再净化」（V2 固定该顺序），且 editor 存在性检查保持在净化前（既有 `:979-984` 守住）。
7. **Q7（验证缺口）Ctrl+Z/undo 与真实 Obsidian 行为**：`tests/__mocks__/obsidian.ts:315-323` 的 editor 无 undo 栈，单测最多证明仍调用一次 `replaceRange` 且 Notice 保留 Ctrl+Z 文案；真实撤销、阅读视图对已插入 `text` 围栏/转义结果的渲染、以及带 Dataview 插件的内联代码行为，需在隔离测试库桌面实测（不得触碰真实 Vault）。若本轮未做，计划/README 只能写“单元测试验证”，不得写“Obsidian 实测验证”`[推测]`。
8. **Q8（测试/门禁）覆盖率与测试计数口径**：本报告未实跑全量 coverage（约束避免并发）；实施/QA 在 PowerShell 复跑后以真实输出更新基线。注意整体覆盖率有 ±0.02–0.05pp 抖动（`74-r9-qa.md:33`），不要为 0.01pp 反复改测试；`vitest.config.mts` 无全局阈值，若整体显著下降需人工定位。若 `r10-impl-view` 将测试放进新文件，文件数会变 41，需同步文档/计划口径（推荐直接加在现有两个测试文件，保持 40 文件）。

---

## 7. 关键结论（Takeaways）

- 现有测试对两条插入路径只用了良性夹具，**没有需要翻转的不安全断言**；核心约束是 `tests/markdown.test.ts:128` 的严格返回对象、`renderSafeMarkdown` 的渲染/回退行为，以及良性插入的精确字符串（`:2620,:2637,:3278`）与既有 Notice 前缀（`:2624`）`[源码确认+亲自验证]`。
- 推荐新增独立导出 `neutralizeUntrustedMarkdownForInsert`（82 §7.1 命名；备选 `sanitizeMarkdownForInsertion`，保留旧 `sanitizeUntrustedMarkdown` 不变）：≤40k 输出复用/扩展净化规则并返回 `neutralizedCount` 语义计数（CRLF/空白/链接标题归一化不计）；>40k 按 82/85 主方案 fail-closed 拒绝插入并 Notice（惰性 `text` 围栏为备选，需另定标志）；内联 `` `$=` ``/`` `=` ``、`<%`、数学危险命令、首行 `---`/frontmatter 光标守卫等待最终契约（88 §3.2 精确 Notice 已与本报告建议一致）。
- 建议新增 **最低 12 个 `it`**：`tests/markdown.test.ts` M1–M7（良性不变+覆盖 `:63-64`、嵌入/图片/链接计数、转义/多行/引用图片与引用定义、围栏、HTML 转义 vs 内联代码/数学、>40k 边界与拒绝、内联 `$=`）；`tests/sidebar-view.test.ts` V1–V5（整条危险、跨段拼接后净化、历史面板危险+预览+目标切换守卫、良性精确回归、超长视图拒绝/围栏），可选 V6 错误清除。**若按 82 §8/85 与 §4.5 追加 N1–N14 绕过向量与策略修复**，纯函数用例约 20–30 个、视图约 5–8 个，总用例约 530–545（40 文件不变）；最低方案 511 → 约 523。
- 覆盖基线：整体 87.71/81.12/90.45/87.71（40 文件/511 用例）；`markdown.ts` 98.79% Stmts（`:61-65` 分支可被 M1 覆盖）；`ObsidianT3CodeView.ts` 82.33% 左右；per-file 100% 阈值只约束 `context.ts` 与 `t3/{rpc,transcript}.ts`；coverage 必须在 PowerShell 跑。82 §6.4 估算共享核心修复新增 1.5–3 KB，而 `main.js` 余量仅 6,795 B，测试向量可通过但包体门禁可能需缩减 `stats`/策略（报告 87 负责复核）。
- 所有精确输出均已通过内存实算验证（`[亲自验证]`）；未决策略（导出名/字段、超长拒绝 vs 围栏、`$=`/`<%`/数学/frontmatter 策略、Notice 文案与计数、共享核心绕过修复范围）已在 §4.5 与 §6 Q1–Q8 列出，实施前由计划「最终实现契约」统一写死，避免测试与实现各说各话。

---

## 来源与行号索引

- 计划：`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:7-18`；安全：`docs/autonomous-dev/research/2026-12-20/04-security-privacy-audit.md:17,31,60`；测试审计：`.../03-test-suite-audit.md:6,18,45`；QA：`.../74-r9-qa.md:33`；基线与配置：`docs/autonomous-dev/STATE.md:57-65`、`EVALUATION.md:7,35`、`LESSONS.md:51-53`、`vitest.config.mts:14-21`、`package.json:7-16`。
- 源码：`src/ui/markdown.ts:4,6-14,20-22,41-116,61-65,106-113,118-160,168-220,169-171,222-253,259-296`；`src/ui/ObsidianT3CodeView.ts:58,970-1007,1002,1009-1058,1155-1179,1166,1181-1195,1197-1211,1207-1211,1213-1230,1404-1423,3103-3106,4827-4867,4869-4888,4872,4876-4887,5070-5088`；旁路：`src/editing/apply.ts:147,152-157,173`；`src/main.ts:169-173,235-243`。
- 测试：`tests/markdown.test.ts:1-270`（用例 `:78-113,:115-129,:131-165,:167-185,:187-243,:245-269`；严格等值 `:128`）；`tests/sidebar-view.test.ts:1-3816`（夹具 `:98-431,:456-509,:511-551,:553-639`；用例 `:911-1012,:2580-2659,:2715-2735,:2783-2821,:3243-3299,:3301-3319`；harness `:2823-2889`）；`tests/__mocks__/obsidian.ts:99-120,315-323,333-338`；`tests/setup.ts:4-11`；`tests/smoke.test.ts:204-214`；`tests/history-replies.test.ts:34-90`；`tests/editing.test.ts`（15 个 `it`）；`tests/edit-review-modal.test.ts:117-190`（4 个 `it`）。
- 仓库状态：HEAD `8af4150`，分支 `feat/autonomous-dev`；工作区初始仅未跟踪计划文件 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md`；写作期间同轮报告 81/82/85/87/88 落盘（仅只读对照，见 §4.5）；本报告为 `docs/autonomous-dev/research/2026-12-20/86-r10-test-fixtures.md`。
- 同轮 Wave A 报告（§4.5 只读引用）：`81-r10-insertion-paths.md`、`82-r10-sanitizer-catalog.md`（§4/§5/§6.4/§7/§8）、`85-r10-threat-model.md`（§4/§5/G 组/H 组/K 组）、`88-r10-ux-copy-docs.md`（§3.2/§3.3）；`87-r10-bundle-budget.md` 负责包体预算复核。
