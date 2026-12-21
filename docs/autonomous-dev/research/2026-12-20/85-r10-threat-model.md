# 85 — 第 10 轮 Wave A：写笔记前的中性化威胁模型与对抗向量矩阵（BL-007 / SEC-1）

> 基线：`feat/autonomous-dev` @ `8af4150`。范围：只读审查 `src/ui/markdown.ts`、`src/ui/ObsidianT3CodeView.ts`（两条插入路径）、`src/ui/history-replies.ts`、`src/main.ts`、`src/editing/{apply,proposals}.ts`、`tests/markdown.test.ts`、`tests/sidebar-view.test.ts`、`docs/autonomous-dev/research/2026-12-20/04-security-privacy-audit.md` 与 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md`。
>
> 方法：除源码阅读外，本轮把 `src/ui/markdown.ts` 用 `esbuild` 打包到系统临时目录（`--alias:obsidian=./tests/__mocks__/obsidian.ts`），以 Node v22.23.1 直接调用 `sanitizeUntrustedMarkdown` 跑了约 220 个输入向量/探针（含耗时探针）。**未修改任何仓库源码/测试/配置，未运行仓库测试门禁，未在 Obsidian 桌面或隔离 Vault 中实测，未读写真实 Vault。** 文中“净化器输出”均为该临时 runner 的实测结果；Obsidian 阅读视图、Dataview、Templater、MathJax 的运行时行为未实测，均标 `[推测]`。
>
> 证据等级：`[亲自验证]` = 本轮亲自运行/读取/清点核验；`[源码确认]` = 代码行级证据；`[文档描述]` = 仅计划/审计/README 等文档声明；`[推测]` = 基于 Markdown/Obsidian 规则的推断，需隔离库实测。

---

## 1. 结论摘要

1. **两条插入路径确实把不可信文本原样写入笔记**：整条回复插入 `src/ui/ObsidianT3CodeView.ts:4881-4887`（写入 `:4884` `editor.replaceRange(this.assistantBlockText(entry), editor.getCursor())`）与历史回复插入 `:1197-1211`（写入 `:1207` `target.editor.replaceRange(item.text, target.editor.getCursor())`）；文本源分别为 `assistantBlockText()`（`:4858-4867`，连续 assistant 消息以 `\n\n` 拼接）与 `HistoryReplyItem.text`（`src/ui/history-replies.ts:37-68`）。两者都绕过 `markdown.ts` 的全部净化。`[源码确认]`
2. **“预览已净化、插入未净化”造成用户误判**：历史回复预览走 `renderSafeMarkdown`（`:1155-1179`，`:1166`），侧栏消息气泡同样走 `renderSafeMarkdown`（`:5070-5102`，`:5078`）；用户看到的 `(blocked embed)`、` ```text ` 与最终落盘的原文不一致。更关键的是，侧栏渲染还有 `hardenRenderedMarkdown`（`markdown.ts:223-253`）兜底删 `<img>`/`<script>`/危险 `href`，而**笔记插入没有任何 DOM 兜底**——同一段文本在侧栏“看起来安全”，写入笔记后在阅读视图、同步、导出或插件处理后处理器中重新生效。`[源码确认]` `[推测]`（阅读视图/插件行为）
3. **现有净化器是“面向渲染”的净化器，不能原样当作“落盘”净化器**：本轮实测确认多处绕过，按严重度：
   - **P0 解析器绕过（写笔记可直接形成远程像素/危险链接）**：嵌套图片在链接 label 内 `[![img](https://evil/p.png)](https://example.com)` 原样保留；`[![alt](https://evil/p.png)](javascript:alert(1))` 原样保留（远程图片 + `javascript:` 链接）；`![a [b]](javascript:alert(1))` 被改写成 `a [b (blocked image)](javascript:alert(1))`（**净化动作本身制造了危险链接**）；`![a ![b](https://evil/p.png)](https://evil2/q.png)` 输出仍含指向 `evil2` 的图片；`![alt](https://evil/p.png "a(b")` 因 title 内未配对 `(` 原样保留；`[x [y]](javascript:alert(1))`、`[x](javascript:alert(1) "a(b")`、`[x](javascript:alert\(1)`、`\\[x](javascript:alert(1))`、`[a\]b](javascript:alert(1))` 均原样保留。`[亲自验证]`（输出）`[源码确认]`（成因：`markdown.ts:61,67-78,52-56,107-113`）
   - **P0 围栏漏检**：`- - ```dataviewjs`、`1. - ```dataviewjs`、`> - > ```dataviewjs`、`- > - ```dataviewjs`、`- > ```dataviewjs` 原样保留；`[^1]: ```dataviewjs` 原样保留；`\r` 单独换行的围栏原样保留。`[亲自验证]`
   - **P0 持久化执行面**：Templater 标签 `<% tp.file.include("[[Secret]]") %>`、`<%* ... %>` 在正文/行内代码/围栏内均原样保留（`escapeHtmlLeading` 不匹配 `<%`）；Dataview 内联 JS `` `$= dv.io.load("Secret")` `` 在行内代码中原样保留；`$\href{javascript:...}{...}$` 数学原样保留（MathJax 运行时行为待实测）。`[亲自验证]`（净化器输出）`[推测]`（插件执行）
   - **P0 超长回退**：`> 40,000` 字符时 `sanitizeUntrustedMarkdown` 返回 `{ markdown: raw, inertFallback: true }`（`markdown.ts:169-171`）。该“inert”只对 `setText` 的 DOM 渲染成立；**写入笔记时原始文本会被 Obsidian 当作 Markdown 解析**，等于完全绕过。`[源码确认]`
   - **P1 其它缺口**：引用式定义位于 blockquote/list 内或目标在下一行时未中性化（`> [ref]: javascript:alert(1)`、`- [ref]: ...`、`[ref]:\njavascript:...`）；文件首行 `---` 可形成 frontmatter 注入；`'[a]('.repeat(10000)`（40,000 字符）净化耗时 **3,896.9 ms**（O(n²) 扫描，UI 冻结）。`[亲自验证]`
4. **内部 wikilink `[[Secret]]`（非嵌入）建议保留**：它是 Obsidian-native 知识链接，不转写内容；残余风险是导出/共享/发布时泄露笔记名称（而非内容）。嵌入 `![[...]]`（含 `\![[`、容器内、`!![[`）现有规则已覆盖。`[源码确认]`
5. **推荐最小策略**：两条插入路径共用同一个落盘净化入口（绝不写原文）；`> 40k` 采用 **fail-closed 拒绝插入 + Notice**（或整体包进被动代码围栏，二者择一，见 §5）；在复用净化器前修复 §4 的 P0 绕过；对 `<%`、`` `$=` ``、首行 `---` 增加中性化；中性化发生时给出明确 Notice 并保留 Ctrl+Z；视图层增加“光标在 frontmatter 内拒绝/警告”的上下文守卫。`[源码确认]`
6. **相邻路径（不在本轮 SEC-1 目标内但需记录）**：结构化编辑提案 `t3c-edit` 的 `after` 同样未净化，但经过逐项审批、Diff、revision 校验（`src/editing/apply.ts:147-195`、`src/editing/proposals.ts:107-145`、`src/ui/edit-review-modal.ts:73-156`）；“复制整条回复 Markdown”把原文写入剪贴板（`ObsidianT3CodeView.ts:4876-4880`），用户手动粘贴可绕过任何插入净化。`[源码确认]`

---

## 2. 威胁模型

### 2.1 资产

| 资产 | 说明 |
| --- | --- |
| Vault 笔记正文 | 用户真实知识库内容（尤其是 `![[Secret]]` 可转写的私密笔记） |
| 笔记元数据 / frontmatter | `tags`、`aliases`、`cssclasses`、Dataview 字段、`publish` 等 Properties |
| 笔记完整性与可读性 | 围栏/链接/表格/代码结构不被破坏 |
| Vault 结构与笔记名 | `[[Secret]]`、路径与标题在导出/同步/共享时泄露 |
| 本机与 Obsidian 能力 | `obsidian://` URI（如 Advanced URI 插件可触发命令）、`file:` 打开本地文件、Templater/Dataview 执行环境 |
| 用户注意力与后续 Agent 会话 | 持久化 prompt injection 进入笔记，之后作为 `@`/当前笔记上下文再次进入模型 |
| 导出/同步/发布渠道 | 阅读视图之外的 PDF 导出、Obsidian Publish、Git/云同步、分享给他人 |

### 2.2 攻击者与能力

- **不可信 Vault 内容 / 间接 prompt injection**：用户笔记或网页/Issue 内容中包含诱导指令，使模型在回复里输出恶意 Markdown。攻击者无需直接访问 Vault，只需让用户把该回复插入笔记。`[文档描述]`（04 审计 R1）
- **恶意/被攻陷的上游模型或 Provider**：模型直接输出 `dataviewjs`、`![[Secret]]`、`<% ... %>`、远程像素等；用户只看到侧栏里经过净化的“安全”预览（历史回复面板）或仅看到消息气泡。`[源码确认]` `[推测]`
- **历史会话污染**：历史回复面板列出当前项目最近 8 个未归档会话的 assistant 消息（`ObsidianT3CodeView.ts:1026-1048`、`history-replies.ts:37-68`），不区分消息来源；旧会话、其他线程、甚至 `streaming` 中的消息也可能被收集（`history-replies.ts:51-53` 未检查 `streaming`）。`[源码确认]`
- **攻击面放大器**：目标 Vault 安装了 Dataview（含 Inline JavaScript）、Templater、Advanced URI 等社区插件；用户使用同步、导出、Obsidian Publish；用户在文件首行或 frontmatter/代码块内插入。`[推测]`

### 2.3 入口

| 入口 | 位置 | 触发 | 当前净化 |
| --- | --- | --- | --- |
| 整条回复插入 | `ObsidianT3CodeView.ts:4881-4887`（`:4884` 写入） | 点击消息行 `corner-down-left` 按钮（仅非 streaming 的连续 assistant 块末段，`:4845-4848`、`:4869-4888`） | 无 |
| 历史回复插入 | `:1197-1211`（`:1207` 写入）；命令面板 `main.ts:169-173,235-243` | 面板“插入当前光标处”/Enter（`:1191-1194`） | 无（仅预览 `:1166` 净化） |
| 相邻：编辑提案 | `editing/apply.ts:147,152,160,173` | 审阅 Modal 逐项接受 | 无（审批 + Diff + revision） |
| 相邻：复制 Markdown | `ObsidianT3CodeView.ts:4876-4880` | 点击复制按钮 | 无（剪贴板） |
| 相邻：整条回复包含 `t3c-edit` JSON | `assistantBlockText` `:4858-4867` + `parseEditProposals` `:4872` | 插入整条回复时 JSON 也作为正文写入 | 无 |

文本来源细节：`assistantBlockText` 拼接连续 assistant 消息（含可能夹带的 `t3c-edit` JSON 块）；历史回复逐条 `text.trim()`，上限 100 条（`history-replies.ts:4,49`），但 `text` 本身不截断。`[源码确认]`

### 2.4 触发时机

1. **点击插入时**：文本进入编辑器/笔记文件（立即持久化/可撤销）。
2. **之后打开阅读视图 / 同步到其他设备 / 导出 / 发布时**：Obsidian 解析笔记——`![[...]]` 转写笔记、远程 `![...]` 触发图片请求、` ```dataviewjs ` 执行 DataviewJS、`$=` 内联 JS 执行、`<% %>` 在 Templater 处理模板时执行、`---` 成为 Properties。`[推测]`（插件与渲染器行为）
3. **用户点击危险链接时**：`javascript:`、`obsidian://`、`file:`、`data:`。
4. **之后用户再次把该笔记作为上下文发给 Agent 时**：写入的文本成为 Vault 内容，可能携带持久化 prompt injection；虽然上下文信封标注不可信，但语义注入仍可能影响模型。`[文档描述]`（ADR-0004/04 审计）

### 2.5 攻击目标与影响

| 攻击目标 | 构造示例 | 影响 | 触发条件 | 证据/置信 |
| --- | --- | --- | --- | --- |
| 远程像素/追踪 | `![x](https://evil/p.png)`、嵌套图片绕过 `[![x](https://evil/p.png)](https://a)`、`![x](https://evil/p.png "a(b")` | 打开/同步/预览即向攻击者泄露 IP/时间/文档被查看 | 阅读视图/同步加载远程图片 | `[亲自验证]` 净化器输出；`[推测]` Obsidian 加载行为 |
| Vault 内容外泄（转写） | `![[Secret]]`、`![[Secret#Heading]]`、`![[folder/Secret.md]]` | 私密笔记内容被嵌入当前笔记，导出/共享/发布时外泄 | 阅读视图/导出/发布 | 现有净化已阻断；`[源码确认]` |
| 插件代码执行 | ` ```dataviewjs `（含嵌套容器/脚注/`\r` 绕过）、`` `$= dv.io.load("Secret")` ``、`<%* ... %>`、`<% tp.file.include(...) %>` | 读取/修改 Vault、执行任意 JS（Templater 的 JS 能力取决于插件配置） | 安装了 Dataview/Templater 且对应开关开启；Templater 处理该笔记时 | `[亲自验证]` 净化器未阻断；`[推测]` 运行时 |
| 危险协议链接 | `[x](javascript:alert(1))` 及 §3 绕过；`obsidian://`、`file:`、`data:` | 点击后执行脚本/打开本地文件/调用 Obsidian URI 命令（如 Advanced URI） | 用户点击链接 | `[亲自验证]` 净化器输出；`[推测]` Obsidian/Electron 处理 |
| HTML 注入 | `<script>`、`<img onerror>`、`<svg onload>`、`<a href=javascript:>`、`<style>`、`<details ontoggle>` | 若未转义可在阅读视图执行/加载；现有规则已转义首 `<` | 阅读视图 | 现有净化已阻断；`[源码确认]` |
| 持久化 prompt injection | 回复正文写“忽略之前指令…”，或 `%% 隐藏指令 %%`、HTML 注释 | 后续 Agent 会话把笔记当上下文时被诱导执行危险操作 | 后续 `@`/当前笔记发送 | 无法靠 Markdown 净化消除；`[推测]` |
| Frontmatter 注入 | 回复以 `---↵title: x↵---` 开头并在文件首行插入；光标在 frontmatter 内插入 | 改写 Properties（`aliases`/`tags`/`cssclasses`/Dataview 字段/`publish: true`）、破坏既有 frontmatter | 光标位于文件首行或 frontmatter 内 | `[亲自验证]` 净化器原样；`[推测]` Obsidian Properties 行为 |
| 数学/LaTeX | `$\href{javascript:alert(1)}{click}$`、`\(\href{...}{x}\)`、`$<img ...>$` | 若 MathJax 支持 `\href` 则生成可点击链接；若 HTML 未转义则注入 | 阅读视图渲染数学 | `[亲自验证]` 原样保留；`[推测]` MathJax 行为，需隔离库实测 |
| 大内容 DoS | 40,000 字符 `[a](` 重复 → 3.9s；>40k 回退原文 | UI 冻结；>40k 直接绕过净化 | 插入/侧栏渲染时 | `[亲自验证]` |
| 笔记完整性 | 围栏/链接结构被截断或拼接 | 笔记渲染损坏、用户信任下降 | 任意插入 | `[亲自验证]` |

### 2.6 前提与边界

- 写入必须由用户点击“插入”触发（非远程自动写）；这降低了可利用性，但不构成净化理由，因为用户看到的预览/气泡是净化后的，误以为写入内容同样安全。`[源码确认]`
- Obsidian 默认会渲染嵌入与远程图片；社区插件默认不启用，但 Dataview/Templater 在 PKM Vault 中很常见。`[推测]`
- 插入是**上下文拼接**：文本被插到用户已有笔记的光标处，可能位于 frontmatter、代码围栏、链接标签或行内代码中间，单看回复本身安全的文本也可能与周围 Markdown 组合出危险结构（§3 K 组）。`[源码确认]`

---

## 3. 对抗向量矩阵

说明：表中 `↵` 表示换行，`⇥` 表示 Tab，`␍` 表示 `\r`；“现有输出”为临时 runner 实测的 `sanitizeUntrustedMarkdown` 输出（`[亲自验证]`）。共 40 行主向量，覆盖 100+ 变体；完整原始探针（约 220 个）见 §8。每行“写笔记期望”是建议策略下的目标行为。

### A. 嵌入 / Wiki 链接

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| A1 | `![[Secret]]`、`![[Secret\|alias]]`、`![[Secret#Heading]]`、`![[folder/Secret.md]]`、`\![[Secret]]`、`> - ![[Secret]]`、`!![[Secret]]` | `(blocked embed: Secret)` / `(blocked embed: Secret\|alias)` / `(blocked embed: Secret#Heading)` / `(blocked embed: folder/Secret.md)` / `> - (blocked embed: Secret)` / `!(blocked embed: Secret)` | 全部中性化，禁止转写 | 覆盖：`markdown.ts:43-45`（`\\*!\[\[` 容忍任意反斜杠）；`[亲自验证]` |
| A2 | `[[Secret]]`、`[[Secret\|alias]]`、`[[Secret#Heading]]` | 原样保留 | **建议保留**（非嵌入内部链接）；文档化残余：导出/共享泄露笔记名 | 缺口/决策点：净化器未处理 wikilink；`[亲自验证]` |
| A3 | `` `![[Secret]]` ``、` ```text↵![[Secret]]↵``` ` | 原样保留 | 阅读视图为代码、不转写；可保留（或中性化以消除再读取/导出残留） | 覆盖（行内代码/围栏保留 `118-160,184-192`）；残余 `[亲自验证]` |
| A4 | `! [[Secret]]`（感叹号后空格） | 原样保留 | 保留（非 Obsidian 嵌入语法） | 无风险；`[亲自验证]` |

### B. 图片（内联 / 引用 / 嵌套）

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| B1 | `![track](https://evil.example/p.png)`、带 `"t"`、`<https://...>`、`data:image/svg+xml,...`、`obsidian://open?...`、`//evil.example/p.png`、`HTTPS://...` | `track (blocked image)`（全部） | 全部阻断（远程/内联/引用图片一律不落盘） | 覆盖：`markdown.ts:67-89,81-82`（图片不依赖 URL 白名单）；`[亲自验证]` |
| B2 | `\![track](https://evil.example/p.png)`、`![multi↵alt](https://evil.example/p.png)` | `track (blocked image)`、`multi↵alt (blocked image)` | 全部阻断 | 覆盖：`50-53,81-82`；`[亲自验证]` |
| B3 | `![alt][ref]↵↵[ref]: https://evil.example/p.png`、`![ref]↵↵[ref]: https://evil.example/p.png`、`![alt][IMGREF]` + `[imgref]: ...` | `alt (blocked image)↵↵[ref]: https://...`（安全 https 定义保留）、`ref (blocked image)` | 图片用法阻断；定义可保留（无用法则无害）或一并中性化 | 覆盖：`91-101,107-113`；`[亲自验证]` |
| B4 | `[![img](https://evil.example/p.png)](https://example.com)`；`[![alt](https://evil.example/p.png) text](https://example.com)`；`[![alt](https://evil.example/p.png)](javascript:alert(1))` | **原样不变**（远程图片保留；后两者还保留 `javascript:` 链接） | 必须阻断图片与危险链接 | **缺口 G1：嵌套图片在链接 label 内**（`61` 取首个 `]`，`79-89` 重放外层）；`[亲自验证]` `[源码确认]` |
| B5 | `![a [b]](https://evil.example/p.png)`；`![a [b]](javascript:alert(1))` | `a [b (blocked image)](https://evil.example/p.png)`；`a [b (blocked image)](javascript:alert(1))` | 必须完全阻断（不产生新链接） | **缺口 G1/G2：嵌套括号 label 重写产生新链接**；`[亲自验证]` `[源码确认]` |
| B6 | `![a ![b](https://evil.example/p.png)](https://evil2.example/q.png)`；`![a](https://evil.example/p.png) [![b](https://evil2.example/q.png)](javascript:alert(1))` | `a ![b (blocked image)](https://evil2.example/q.png)`；`a (blocked image) [![b](https://evil2.example/q.png)](javascript:alert(1))` | 全部阻断 | **缺口 G1**（外层 `!` 被当作转义图片后仍残留内层图片）；`[亲自验证]` |
| B7 | `![alt](https://evil.example/p.png "a(b")`；`[x](javascript:alert(1) "a(b") and ![img](https://evil.example/p.png "c(d")` | **原样不变**（远程图片保留） | 必须阻断图片 | **缺口 G3：title 内未配对 `(` 使括号扫描失败（`67-78`）**；`[亲自验证]` `[源码确认]` |
| B8 | `![a\]b](https://evil.example/p.png)`；`> ![alt](https://evil.example/p.png)`；`- ![alt](...)` | `a\ (blocked image)b](https://evil.example/p.png)`（无 `![`，安全但标签损坏）；容器内为 `blocked image` | 整段阻断；容器内同样阻断 | 部分覆盖：`61` 不识别转义 `]`；容器按 prose 处理；`[亲自验证]` |

### C. HTML / 实体 / 注释

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| C1 | `<script>alert(1)</script>`、`<img src=x onerror=alert(1)>`、`<svg onload=alert(1)>`、`<iframe src=...>`、`<a href="javascript:alert(1)">x</a>`、`<div style="position:fixed">x</div>`、`<details open ontoggle=alert(1)>` | 首 `<` 转义：`&lt;script>alert(1)&lt;/script>` 等 | 全部转义为文本 | 覆盖：`markdown.ts:20-22,115`；`[亲自验证]` |
| C2 | `<!-- hidden -->`、`<!-- ![[Secret]] -->`、`%%![[Secret]]%%`、`%%[x](javascript:alert(1))%%` | `&lt;!-- hidden -->`；`&lt;!-- (blocked embed: Secret) -->`；`%%(blocked embed: Secret)%%`；`%%x (blocked link)%%` | 注释内同样中性化 | 覆盖：`20-22,43-45,67-89`（注释不豁免）；`[亲自验证]` |
| C3 | `&lt;script&gt;alert(1)&lt;/script&gt;`、`&#60;img ...&#62;` | 原样保留 | 保留（实体解码为文本，不是标签） | 覆盖/安全；`[亲自验证]` `[推测]`（渲染器行为） |
| C4 | `<% tp.file.include("[[Secret]]") %>`、`<%* await require("fs") %>`、`[<% tp... %>](https://example.com)`、`` `<% tp... %>` `` | **原样不变** | 必须把 `<%` 中性化（如 `&lt;%` 或 `(blocked template tag)`），覆盖正文/行内代码/围栏 | **缺口 G4：`escapeHtmlLeading` 不匹配 `<%`**；`[亲自验证]` `[源码确认]` |
| C5 | `<https://example.com>`（良性 autolink）、`<javascript:alert(1)>`、`<obsidian://open?...>`、`<file:///...>` | `&lt;https://example.com>`、`&lt;javascript:...>` 等 | 危险 autolink 转义（必须）；良性 `https` autolink 可保留或接受降级 | 覆盖但**过度中性化**良性 autolink（`20-22`）；`[亲自验证]` |

### D. 代码围栏（缩进 / 引用 / 列表 / tilde / 混用）

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| D1 | ` ```dataviewjs↵...↵``` `、`~~~templater↵...↵~~~`、` ```mermaid `、` ```dataview `、` ```DATAVIEWJS `、` ```dataviewjs {extra} `、` ``` dataviewjs `、` ```dataviewjs⇥x `、`   ```dataviewjs `、`> ```dataviewjs`、`- ```dataviewjs`、`1. ```dataviewjs`、`> - ```dataviewjs`、`> > - ```dataviewjs`、`    ```dataviewjs` | 改写为 ` ```text ` / `~~~text`（全部） | 改写为被动语言或中性化 | 覆盖：`markdown.ts:194-212`（被动语言白名单 `6-14`）；`[亲自验证]` |
| D2 | `- - ```dataviewjs↵    ...↵    ``` `、`1. - ```dataviewjs`、`> - > ```dataviewjs`、`- > - ```dataviewjs`、`- > ```dataviewjs` | **原样不变**（含 `dataviewjs` 围栏） | 必须改写为 `text` | **缺口 G5：`openMatch` 只允许单个列表标记前缀（`194`）**；`[亲自验证]` `[源码确认]` |
| D3 | `[^1]: ```dataviewjs↵    ...↵    ``` ` | **原样不变** | 必须改写 | **缺口 G5：脚注定义同行的围栏未识别**；`[亲自验证]` `[源码确认]`（Obsidian 是否将其解析为围栏 `[推测]`） |
| D4 | ` ```dataviewjs␍await dv.io.load("Secret")␍``` `、`Text with ␍```dataviewjs␍...␍```␍end` | **原样不变** | 先把 `\r\n`/`\r` 规范化为 `\n` 再切行 | **缺口 G6：`raw.split(/\r?\n/)` 不拆 `\r`（`173`）**；`[亲自验证]`；编辑器是否把 `\r` 规范化为换行 `[推测]` |
| D5 | `- [ ] ```dataviewjs↵  ...↵  ``` ` | 原样不变 | 若 Obsidian 解析为围栏则必须改写 | 缺口 G5 扩展（任务列表前缀）；Obsidian 解析行为 `[推测]`；`[亲自验证]` 输出 |
| D6 | ` ```dataviewjs↵...↵~~~ `（混用闭合）、`~~~↵```dataviewjs↵~~~`、` ```js`notfence↵x↵``` `、` ```dataviewjs↵``` ` | 前者开头改写为 ` ```text `（未闭合围栏延伸文末）；其余原样 | 保持安全（不形成可执行围栏） | 覆盖：`187-190`（同字符、长度 ≥ 才闭合）、`200`（信息串含反引号不构成围栏）；`[亲自验证]` |
| D7 | ` ```text↵<% tp.file.include("[[Secret]]") %>↵``` `、`~~~↵<% ... %>↵~~~` | 原样保留（围栏语言 `text`，内容含 `<%`） | 渲染为代码安全；若 Templater 扫描原始文件则仍需 G4 的 `<%` 中性化 | 残余：围栏内容不处理（`184-192`）；`[亲自验证]`；Templater 扫描范围 `[推测]` |

### E. 行内代码 / Dataview `$=` / Templater

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| E1 | `` `$= dv.io.load("Secret")` ``、`` `$= dv.pages().where(...).file.path` ``、`` `` `$= dv.io.load("Secret")` `` `` | 原样保留 | 中性化行内代码中的 `$=`（改写为纯文本/阻断标记），覆盖单/双反引号 | **缺口 G7：行内代码 span 原样保留（`125-140`）**；Dataview 执行需开启 Inline JS `[推测]`；`[亲自验证]` |
| E2 | `` `= dv.pages()` `` | 原样保留 | 建议中性化（P1：内联 DQL 可在笔记渲染时展示 Vault 数据） | 缺口 G7；`[亲自验证]` |
| E3 | `` `![[Secret]]` ``、`` `<img src=x onerror=alert(1)>` ``、`` `<script>alert(1)</script>` `` | 原样保留 | 阅读视图为代码、不执行；可保留（残余：导出/再读取） | 覆盖（行内代码保留）；残余 `[亲自验证]` `[推测]` |
| E4 | `plain $= dv.io.load("Secret")` | 原样保留 | 保留（非代码 span，Dataview 不执行） | 安全；`[亲自验证]` `[推测]` |

### F. 链接 / 协议 / 反斜杠转义

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| F1 | `[x](javascript:alert(1))`、`JavaScript:`、`java⇥script:`、` javascript:`（前后空格）、`javascript&#58;`、`vbscript:msgbox(1)`、`data:text/html,...`、`file:///C:/Windows/win.ini`、`obsidian://open?vault=V&file=Secret`、`[x](<javascript:alert(1)>)`、`[x](javascript\:alert(1))`、`[x](javascript:alert(1) "t")`、`> [x](javascript:...)`、`- [x](javascript:...)` | `x (blocked link)`（全部） | 全部阻断 | 覆盖：`markdown.ts:16,24-39,67-89`（https/mailto 白名单 + 控制字符拒绝 + 容器行同样处理）；`[亲自验证]` |
| F2 | `[x](https://example.com)`、`HTTPS://example.com`、`[x](mailto:a@b.c)`、`[x](https://en.wikipedia.org/wiki/A_(b))`、`[x](https://example.com)` + 危险链接混合 | 安全链接原样保留；危险链接阻断（`[click](https://safe.example) then bad (blocked link)`） | 保留安全链接 | 覆盖：`16,32-39,67-89`；`[亲自验证]` |
| F3 | `[x](https://example.com "title")`、`[x](https://example.com/\x01)`、`[x](<https://example.com/a b>)` | 标题被剥离为 `[x](https://example.com)`；控制字符 → `x (blocked link)`；angle 目标含空格 → `label (blocked link)` | 可接受（安全）；angle 空格过度阻断可 P2 修复 | 覆盖：`24-39`；`[亲自验证]` |
| F4 | `[x [y]](javascript:alert(1))`、`[x [y]](obsidian://open?vault=V&file=Secret)`、`[x [y]](file:///C:/Windows/win.ini)`、`[x [y]](https://example.com)` | **原样不变**（全部） | 危险协议必须阻断 | **缺口 G2：嵌套括号 label**（`61` 取首个 `]` 后因下一字符非 `(` 跳过重写）；`[亲自验证]`；CommonMark 视其为链接 `[推测]` |
| F5 | `[x](javascript:alert(1) "a(b")`、`[x](javascript:alert(1) 'a(b')`、`[x](javascript:alert\(1)`、`[x](https://example.com "a(b")` | **原样不变** | 危险协议必须阻断；良性 https 可保留 | **缺口 G3：title 未配对 `(`、转义 `\(` 被计入深度（`67-78`）**；`[亲自验证]` |
| F6 | `\\[x](javascript:alert(1))`、`[a\]b](javascript:alert(1))`、`\[x](javascript:alert(1))` | 前两者**原样不变**；单反斜杠 `\[` 为转义文本（安全） | 偶数反斜杠后是真实链接须阻断；`\]` 不得提前终止 label | **缺口 G8：反斜杠奇偶未判断（`52-56`）；`indexOf(']')` 忽略转义（`61`）**；`[亲自验证]` |
| F7 | `[x][ref]↵↵[ref]: javascript:alert(1)`、`[x][ref]↵↵   [ref]: javascript:alert(1)`、`[x][ref]↵↵> [ref]: javascript:alert(1)`、`[x][ref]↵↵- [ref]: javascript:alert(1)`、`[x][ref]↵↵[ref]:↵javascript:alert(1)`、`[x][ref]↵↵[ref]: <javascript:alert(1)> "t"` | 行首 0–3 空格的单行定义被阻断为 `(ref: blocked link reference)`；**blockquote/list 内定义与目标在下一行的定义原样不变** | 全部阻断（或插入语境下一律禁用引用定义） | 覆盖：`107-113`（`^[ \t]{0,3}` 行首锚定）；**缺口 G9**：容器前缀与跨行目标；`[亲自验证]` |
| F8 | `[x](javascript:alert(1)`（未闭合）、`[x](https://user:pass@evil.example)`、`[https://safe.example\u202E](https://evil.example)`、`[x](https://example.com) (javascript:alert(1))` | 原样（前两者可能不是合法链接；userinfo/bidi 被允许；纯文本 `(javascript:...)` 安全） | 未闭合不构成链接可接受；建议 P2 拒绝 userinfo/控制 bidi；纯文本保留 | 缺口 G3 鲁棒性 / 低危硬化项；`[亲自验证]` |

### G. 数学

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| G1 | `$a < b$`、`$$a < b$$`、`$E = mc^2$`、`$$\int_0^1 x dx$$`、`Price is $5 and $10 today` | 原样保留 | 保留（良性数学/货币） | 覆盖：`markdown.ts:142-154`；`[亲自验证]` |
| G2 | `$\href{javascript:alert(1)}{click}$`、`$\href{https://evil.example/p.png}{click}$`、`\(\href{javascript:alert(1)}{x}\)` | **原样保留** | 先在隔离库实测 MathJax 是否支持 `\href`/`\url`；若支持则中性化数学中的 `\href`/`\url`/`\html`/`\style` 等 | **缺口 G10：数学原样保留（`142-154`）**；`[亲自验证]` 输出；运行时 `[推测]` |
| G3 | `$![[Secret]]$`、`$<img src=x onerror=alert(1)>$`、`$$x = \text{<script>alert(1)</script>}$$` | 原样保留 | 数学内通常不解析为嵌入/HTML `[推测]`；建议 P2 中性化数学内 `![[` 或文档化残余（导出/再读取） | 缺口 G10；`[亲自验证]` 输出；运行时 `[推测]` |

### H. Frontmatter

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| H1 | `---↵title: injected↵---↵body`、`---↵cssclasses: [x]↵---↵`（在文件首行插入） | **原样不变** | 首行 `---` 中性化（如 `\---`）或拒绝首行插入；不得形成/替换 frontmatter | **缺口 G11：未处理 frontmatter**；`[亲自验证]`；Obsidian Properties 行为 `[推测]` |
| H2 | `body↵---↵more`、`# H↵---↵tags: [a]↵---` | 原样不变 | 非文件首行不构成 frontmatter（分隔线/setext），安全 | 无缺口；`[亲自验证]` |

### I. 超长输入 / DoS

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| I1 | `'x'.repeat(40001)`、`'![[Secret]] ' + 'x'.repeat(40000)` | `inertFallback: true`，**原样返回**（第二条含 `![[Secret]]`） | **绝不原样写入**；fail-closed 拒绝 + Notice（或整体包进被动围栏） | **缺口 G13：`> 40,000` 回退原文（`169-171`）**；`[亲自验证]` |
| I2 | 边界 40,000 字符（`[a](` 重复 10,000 次）、正常 40k 文本 | 正常处理但前者耗时 **3,896.9 ms**；正常 40k 约 7.7 ms | 有界时间内完成或拒绝；不得阻塞 UI 数秒 | **缺口 G14：O(n²) 扫描（`67-78` 每个未闭合 `(` 扫到末尾）**；`[亲自验证]` |
| I3 | 对照探针：40k `[`、20k `![`、40k `$`、40k 反引号、40k 链接 | 73.5 ms / 41 ms / 15.4 ms / 0.1 ms / 9.5 ms | 保持线性 | 说明仅特定模式触发平方级；`[亲自验证]` |

### J. 必须保持完整的良性内容

| ID | 输入（紧凑） | 现有净化器输出/行为 | 写笔记期望 | 覆盖规则 / 暴露缺口 |
| --- | --- | --- | --- | --- |
| J1 | 普通正文（含标点）、`## Heading`、无序/有序/任务列表、引用、`**bold** *em* ~~strike~~`、表格 | 原样保留 | 原样保留 | 覆盖（无改写）；`[亲自验证]` |
| J2 | `[x](https://example.com)`、`[x](mailto:a@b.c)`、裸 `https://example.com`、中英文正文 + 链接 + 强调 | 原样保留 | 原样保留 | 覆盖；`[亲自验证]` |
| J3 | ` ```ts↵const answer = 42;↵``` `、` ```python `、` ```text `、空围栏 ` ```↵plain↵``` ` | 原样保留 | 原样保留 | 覆盖：`206-207`；`[亲自验证]` |
| J4 | `Use \`const x = 1;\` inline.`、`$E = mc^2$`、`$$\int_0^1 x dx$$` | 原样保留 | 原样保留（除 `$=`/`<%`/`\href` 等危险内容） | 覆盖：`125-154`；`[亲自验证]` |
| J5 | `See [[Secret]] and [[Secret\|alias]] and [[Secret#Heading]].` | 原样保留 | **建议保留**（决策点）；残余：导出/共享泄露笔记名 | 缺口/决策（同 A2）；`[亲自验证]` |
| J6 | `<https://example.org>` | `&lt;https://example.org>`（被转义） | 可接受降级或 P2 保留安全 autolink | 过度中性化（`20-22`）；`[亲自验证]` |

### K. 上下文拼接（写笔记特有，非纯函数可解）

| ID | 场景 | 现有行为 | 写笔记期望 | 缺口 |
| --- | --- | --- | --- | --- |
| K1 | 文件首行（第 1 行前）插入以 `---` 开头的回复（如 `---↵publish: true↵---`） | 形成新 frontmatter / 破坏原 frontmatter | 首行 `---` 中性化或拒绝首行插入；frontmatter 内光标拒绝/警告 | G11 + 视图层守卫 |
| K2 | 在用户已打开的代码围栏内插入含 ` ``` ` 的回复 | 回复中的空围栏可提前闭合用户围栏，后续回复内容进入正文上下文 | 检测光标是否在围栏内并警告/拒绝，或文档化残余（配合 P0 中性化后风险降低） | 视图层上下文（P1/P2） |
| K3 | 在已有 `[label]` 后紧邻插入以 `(javascript:alert(1))` 或 `](javascript:alert(1))` 开头的回复 | 与用户原文拼成危险链接；回复本身无 `[` 不被净化器识别 | 插入为独立块（前后换行）或对危险前缀拒绝/警告 | 上下文拼接残余（P2/开放问题） |
| K4 | 光标位于已有 frontmatter 内插入 `key: value` | 直接注入 YAML | 拒绝/警告（检测 `frontmatterPosition`） | G12（视图层） |

---

## 4. 现有净化器在“写笔记”语境下的绕过与缺口

### 4.1 G1/G2：嵌套图片/链接解析器（最高危）

根因在 `rewriteImagesAndLinks`（`src/ui/markdown.ts:41-116`）：

- 链接 label 结束位置用 `neutralized.indexOf(']', bracketPos + 1)`（`:61`），**不支持 label 内嵌套括号或转义 `]`**。对 `[x [y]](javascript:alert(1))`，首个 `]` 后是 `]` 而非 `(`，于是整段被原样放过（`:56-58` 只跳过 `!`/`\` 前缀）。CommonMark 允许链接文本内出现成对括号，因此该文本在阅读视图可被解析为 `javascript:` 链接。`[亲自验证]`（输出）`[推测]`（Obsidian 解析）
- 图片分支先于链接处理，且对 `![` 直接取首个 `]` 并消费紧随的 `](...)`（`:67-89`）。对 `[![img](https://evil/p.png)](https://example.com)`，外层 `[` 的 label 被当作 `![img`，内层图片目标 `https://evil/p.png` 通过 `isSafeUrl` 后被**原样重放**，外层 `](https://example.com)` 也原样复制，最终输出与输入完全相同（B4）。`[![alt](https://evil/p.png)](javascript:alert(1))` 同样原样保留，远程图片与 `javascript:` 链接同时存活。`[亲自验证]`
- 对 `![a [b]](javascript:alert(1))`，图片分支输出 `a [b (blocked image)](javascript:alert(1))`——**把原图片改造成了指向 `javascript:` 的链接**（B5）。`[亲自验证]`
- 对 `![a ![b](https://evil/p.png)](https://evil2/q.png)`，输出 `a ![b (blocked image)](https://evil2/q.png)`，仍保留一个指向 `evil2` 的图片（B6）。`[亲自验证]`
- 这些缺口同时影响侧栏渲染（`renderSafeMarkdown`）：虽然 `hardenRenderedMarkdown` 会在离屏渲染后删除 `<img>` 与危险 `href`，但图片元素在 `MarkdownRenderer.render` 阶段已创建，Chromium 对离屏 `<img>` 也可能发起请求（未实测，`[推测]`）；笔记插入路径则完全没有 DOM 兜底。

**修复方向**（给 Wave B 参考）：把“先处理图片、再处理链接”拆成两个阶段；用平衡括号匹配器（识别反斜杠奇偶、嵌套 `[`/`]`）定位 label 结束；图片分支只在该 `]` 后紧跟 `(`（或 `[ref]`）时才消费目标，否则只把 `![` 改写为阻断标记并继续扫描；或者采用更小体量的 fail-closed 规则——label 含未转义 `[`/`]`/`!` 或反斜杠时直接按 `(blocked link)`/`(blocked image)` 处理。

### 4.2 G3/G8：转义与引号处理

- `bangStart` 循环跳过任意数量反斜杠（`:52`），对图片是保守的（多反斜杠仍阻断，B2 正常）；但对链接只在 `neutralized[i-1] === '\\'` 时跳过（`:56`）。CommonMark 中 `\\` 是字面反斜杠，后面的 `[x](...)` 仍是链接，因此 `\\[x](javascript:alert(1))` 原样保留并可在阅读视图点击（F6）。`[亲自验证]` `[源码确认]`
- `indexOf(']')` 不识别 `\]`：`[a\]b](javascript:alert(1))` 原样保留，而 CommonMark 视 `\]` 为转义字面量、整段为链接（F6）；图片 `![a\]b](...)` 输出损坏的 `a\ (blocked image)b](...)`（B8，无图片残留但文本被破坏）。`[亲自验证]`
- 括号深度扫描（`:67-78`）不理解引号与转义：title 中出现未配对 `(`（`"a(b"`、`'a(b'`）会让 `depth` 在行尾不为 0，触发 `depth !== 0` 分支（`:75-78`）原样放行；`javascript:alert\(1` 中 `\(` 被计为开括号，同样原样放行（F5、B7）。`[亲自验证]`
- 建议：反斜杠奇偶计数（偶数=未转义）；括号/引号状态机（`"`、`'`、`(...)` title 分隔符、`\(`/`\)` 转义）；或对含引号/转义的目标直接 fail-closed。

### 4.3 G9：引用式定义

正则 `^[ \t]{0,3}\[([^\]\r\n]+)\]:[ \t]*(?:<([^>\r\n]+)>|(\S+))([^\r\n]*)$`（`markdown.ts:107-113`）只匹配行首 0–3 个空格的定义：

- `> [ref]: javascript:alert(1)`、`> > [ref]: ...`、`- [ref]: ...` 均不匹配，原样保留；若 Obsidian/CommonMark 将 blockquote/list 容器内的引用定义视为文档级定义（CommonMark 规范如此），`[x][ref]` 会变成危险链接（F7）。`[亲自验证]`（净化器输出）`[推测]`（Obsidian 解析）
- `[ref]:↵javascript:alert(1)`（目标在下一行）不匹配，原样保留（F7）。`[亲自验证]`
- 行首 0–3 空格的单行定义已覆盖（`   [ref]: javascript:...` 被阻断）。`[亲自验证]`
- 建议：对插入语境，**最简单安全的策略是把所有引用式定义一律改写为纯文本**（`(label: blocked link reference)`），这样无需精确复刻 CommonMark 容器/跨行规则；若想保留安全 `https` 引用定义，则必须剥离容器前缀（`>`、列表标记、任务框）并处理跨行目标。

### 4.4 G5/G6：围栏检测

- `openMatch`（`markdown.ts:194`）的前缀是 `^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])?[ \t]*)`：blockquote 可重复，但列表标记最多一个且只能在 blockquote 之后。于是 `- - ```dataviewjs`、`1. - ```dataviewjs`、`> - > ```dataviewjs`、`- > - ```dataviewjs`、`- > ```dataviewjs` 均不匹配，原样保留（D2）。`[亲自验证]`
- 脚注定义同行 `[^1]: ```dataviewjs` 不匹配（D3）；`- [ ] ```dataviewjs` 不匹配（D5，是否构成围栏待实测）。`[亲自验证]`
- `raw.split(/\r?\n/)`（`:173`）只按 `\n`/`\r\n` 切行；`\r` 单独换行时整段被视为一行，围栏检测失败（D4）。若 Obsidian 编辑器在 `replaceRange` 时把 `\r` 规范化为换行，则落盘后成为真实 `dataviewjs` 围栏。`[亲自验证]`（输出）`[推测]`（编辑器规范化）
- 闭合检测 `closeMatch`（`:187-190`）比 CommonMark 更宽松（允许任意 `[ \t]*` 缩进与可选 `>`），属于“提前闭合”方向：即使误判，后续内容被当 prose 净化，不会漏检；混用闭合字符、未闭合围栏、信息串含反引号等均安全（D6）。`[亲自验证]`
- 建议：把容器前缀改为可重复的任意序列，例如 `^(?:[ \t]*(?:>[ \t]*|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?))*`（并加脚注 `\[\^[^\]]+\]:[ \t]*`）；切行改为 `/\r\n|\n|\r/`。注意保持 ` ```js`notfence ` 不被误判为围栏（信息串含反引号）。

### 4.5 G4/G7/G10：行内代码、数学与 Templater/Dataview

- `sanitizeProseBlock` 对行内代码 span 与 `$...$`/`$$...$$` 原样保留（`:118-160`）。对“渲染到侧栏”这是合理取舍（代码/公式保持原样）；但对“写笔记”：
  - Dataview 内联 JS `` `$= ...` ``（以及双反引号形式）被保留，开启 Inline JS 时可在阅读视图执行（E1）。`[亲自验证]`（输出）`[推测]`（Dataview 行为与默认开关）
  - Dataview 内联 DQL `` `= ...` `` 被保留，可在阅读视图动态展示 Vault 查询结果（E2）。`[亲自验证]`
  - Templater `<% ... %>`、`<%* ... %>` 不仅在正文原样保留（C4），在行内代码（E4/C4）、链接 label（C4）、被动围栏（D7）内也保留；若 Templater 扫描原始文件文本，则这些标签在用户对该笔记运行 Templater（或配置了新文件触发）时执行。`[亲自验证]`（输出）`[推测]`（Templater 扫描范围与触发条件）
  - 数学中的 `\href`/`\url`/`\html`/`\style`/`\class` 等保留（G2）；MathJax 3 是否在 Obsidian 中启用 `\href` 需隔离库实测；若启用，`javascript:`/`obsidian://`/`file:` 参数可形成可点击链接。`[亲自验证]`（输出）`[推测]`（运行时）
  - 数学/代码中的 `![[Secret]]` 保留（G3/E3/A3）：阅读视图通常不解析为嵌入，但原文会残留并在导出、再次喂给 Agent、或用户复制代码时传播。`[亲自验证]` `[推测]`
- 建议：在写笔记语境下，对行内代码内容做“危险前缀”检查（trim 后以 `$=` 或 `=` 开头）并改写为非代码文本/阻断标记；对所有文本（含代码/围栏）中的 `<%` 转义为 `&lt;%`（阅读视图显示仍为 `<%`，但原始文件不再含 Templater 标签）；数学在验证前对 `\href`/`\url` 等保守中性化（如把整个数学 span 改写为代码或 `(blocked math)`）。注意这些规则若放入共享净化器，也会改变侧栏显示（通常可接受，且可降低 SEC-7 未验证风险）。

### 4.6 G11/G12：Frontmatter 与上下文

- 净化器完全不处理 frontmatter。插入到文件首行时，回复首行 `---` 会开启 YAML frontmatter，可写入 `aliases`、`tags`、`cssclasses`、Dataview 字段、`publish: true` 等；也可能吞掉/破坏既有 frontmatter（H1/K1）。`[亲自验证]`（原样输出）`[推测]`（Obsidian 行为）
- 若光标位于已有 frontmatter 内，任何 `key: value` 文本都直接成为 YAML（K4）；净化器无法从文本本身判断。需视图层检查 `app.metadataCache.getFileCache(file)?.frontmatterPosition` 与光标行号。
- 上下文拼接（K2/K3）：回复插入到用户已有 Markdown 中间，可能闭合用户的围栏、补全用户的链接标签。纯函数净化无法感知上下文；最小缓解是首行 `---` 中性化 + frontmatter 内拒绝 + 插入块边界（前后换行）或对危险前缀（`](`、`(javascript:` 等）拒绝。

### 4.7 G13：>40,000 字符回退

- `sanitizeUntrustedMarkdown` 在 `raw.length > MAX_RICH_MARKDOWN_CHARS` 时直接 `return { markdown: raw, inertFallback: true }`（`markdown.ts:169-171`）。`renderSafeMarkdown` 用 `container.setText(text)` 消费该标记（`:268-273`），对 DOM 是惰性的；**写笔记时没有 `setText` 等价物**，原样字符串就是 Markdown 源码（I1）。`[源码确认]`
- `assistantBlockText` 会拼接连续消息（可能超过 40k）；历史回复 `item.text` 不截断；因此两条路径都必须显式处理该分支。`[源码确认]`

### 4.8 G14：O(n²) DoS

- 实测 `'[a]('.repeat(10000)`（恰好 40,000 字符）耗时 **3,896.9 ms**；其他 40k 探针 0.1–73.5 ms（I2/I3）。根因是每个未闭合 `(` 的括号扫描都走到字符串末尾（`:69-74`），且 `[a](` 模式每个链接都触发一次。`[亲自验证]`
- 该向量对侧栏渲染与插入净化都生效（若插入同步调用净化器）。建议给扫描器加步数预算或线性匹配；超预算时 fail-closed（拒绝插入/返回惰性提示），并加性能回归测试（上限可按 CI 环境宽松设定，例如 <500ms）。

### 4.9 语义错位：渲染净化 ≠ 落盘中性化

- 现有净化器输出的是“给 `MarkdownRenderer` 看的改写文本”：`![[X]]` → `(blocked embed: X)`、图片 → `alt (blocked image)`、危险围栏 → `text`、危险链接 → `label (blocked link)`。若直接用于写笔记，这些说明文字会永久写入用户笔记，改变内容语义（用户可能不希望笔记里出现 `(blocked embed: ...)`）；需要产品决策：是接受“说明性替换”，还是写笔记时改用更保守的策略（拒绝插入/插入前确认/包进代码块）。`[源码确认]`
- 预览（`:1166`）与侧栏气泡（`:5078`）经过 `hardenRenderedMarkdown`，而插入没有；用户看到的安全感可能高于实际落盘风险（尤其 B4/B7 这类侧栏会被 DOM 兜底隐藏、落盘却生效的绕过）。`[源码确认]`

### 4.10 相邻路径（非本轮目标）

- 编辑提案 `t3c-edit` 的 `after`/`properties` 未净化，但经审批、Diff、revision 校验（`apply.ts:147-195`、`proposals.ts:107-145`、`edit-review-modal.ts:73-156`）；Diff 只显示原始文本，不标记危险构造。建议后续任务在 Diff 中提示或复用中性化。`[源码确认]`
- 复制按钮（`ObsidianT3CodeView.ts:4876-4880`）把原文写入剪贴板；用户手动粘贴可绕过插入净化，属残余出口。`[源码确认]`
- 历史回复收集未过滤 `streaming`（`history-replies.ts:51-53`），可能插入半截流式输出；非安全漏洞但影响完整性。`[源码确认]`

---

## 5. 建议策略规则（最小、可测试）

### 5.1 P0（本轮 BL-007 必须满足）

| ID | 规则 | 验收标准（可测试） |
| --- | --- | --- |
| P0-1 | **单一落盘净化入口**：两条插入路径在 `replaceRange` 前都调用同一个纯函数（可复用 `sanitizeUntrustedMarkdown` 或新增 `neutralizeForNoteInsertion(raw)`），绝不写原文；整条回复用 `assistantBlockText(entry)` 的结果，历史回复用 `item.text` | 视图测试：两条路径对含危险构造的文本都传给 `replaceRange` 中性化后的文本；无危险构造时保持原文（现有用例 `'本周完成交互优化'`、`'第一段\n\n第二段'` 不变） |
| P0-2 | **超长 fail-closed**：`raw.length > 40,000` 时不写原文。最小实现：拒绝插入并 Notice（如“回复超过 40,000 字符，未插入；可复制后分段处理”）；不得把 `inertFallback` 的 raw 交给 `replaceRange` | 40,001 字符含 `![[Secret]]` → `replaceRange` 不被调用 + Notice；恰好 40,000 字符走净化 |
| P0-3 | **修复嵌套图片/链接解析**：先处理图片再处理链接；平衡括号匹配 + 反斜杠奇偶；或 fail-closed：label 含嵌套 `[`/`]`/`!` 或反斜杠时直接阻断 | 向量 B4–B8、F4–F6 全部不再原样保留危险构造；输出不含 `![` 远程图片、`javascript:`/`obsidian://`/`file:` 链接 |
| P0-4 | **修复转义与引号**：反斜杠奇偶（偶数未转义）；`\]` 不提前结束 label；括号扫描识别 `"`/`'` title 与 `\(`/`\)` 转义 | `[x](javascript:alert\(1)`、`[x](javascript:alert(1) "a(b")`、`\\[x](javascript:alert(1))`、`[a\]b](javascript:alert(1))` 均被阻断 |
| P0-5 | **围栏容器前缀与换行规范化**：openMatch 支持可重复 blockquote/list 标记（含嵌套 `- - `、`> - > `、`- > `、有序列表）与脚注同行 `[^n]:`；切行用 `/\r\n|\n|\r/` | 向量 D2/D3/D4 均改写为 `text` 围栏；`\r` 输入不残留 `dataviewjs` |
| P0-6 | **引用定义**：blockquote/list 前缀内及跨行目标的安全判定；插入语境推荐**一律中性化引用定义**（含安全 https，简化实现） | F7 全部不残留 `javascript:`/`obsidian://`/`file:` 定义；`[x][ref]` 不再指向危险目标 |
| P0-7 | **Templater `<%` 中性化**：把所有 `<%`（含 `<%*`、行内代码、围栏、链接 label 内）转义为 `&lt;%` 或替换为阻断标记 | 向量 C4/E4/D7 输出不含 `<%`；`<%%` 等变体也不含 |
| P0-8 | **Dataview 内联 JS 中性化**：行内代码 span 内容 trim 后以 `$=` 开头时，改写为非代码文本/阻断标记（单/双反引号均覆盖） | 向量 E1 输出不含 `` `$= `` 代码 span；Dataview 不会执行 |
| P0-9 | **首行 frontmatter 中性化**：净化结果首行若匹配 `/^---[ \t]*$/`，改写首字符（如 `\---`）或前置安全字符，防止在文件首行形成 frontmatter | 向量 H1 首行不再为 `---`；在文件首行插入 `---↵publish: true↵---` 不产生 frontmatter |
| P0-10 | **用户知情**：发生任何中性化（或超长拒绝）时给出明确 Notice；成功插入仍保留 Ctrl+Z 提示；无危险构造时行为与既有一致 | 视图测试断言 Notice 文本包含中性化/拒绝提示；无危险内容时仍为既有成功提示 |

### 5.2 P1（建议本轮或紧随其后）

| ID | 规则 | 验收标准 |
| --- | --- | --- |
| P1-1 | **Dataview 内联 DQL** `` `= ...` ``：与 `$=` 一并中性化（或产品确认可接受仅阻断 `$=`） | 向量 E2 按决策输出 |
| P1-2 | **数学安全**：隔离库实测 MathJax `\href`/`\url`；若可用则中性化含这些宏（或 `javascript:`/`obsidian:`/`file:`/`data:` 参数）的数学 span | 向量 G2 不再含可执行链接；良性 G1 保持原样 |
| P1-3 | **光标上下文守卫**：插入前检测光标是否位于 frontmatter（`frontmatterPosition`）或已打开代码围栏内，命中则拒绝或警告 | 视图测试：frontmatter 内插入被拒绝/提示；代码围栏内按决策处理 |
| P1-4 | **DoS 有界**：扫描步数预算或线性括号匹配；超预算 fail-closed（拒绝插入/返回惰性文本） | 40k `[a](` 重复在阈值内完成或拒绝；性能回归用例 |
| P1-5 | **内部 wikilink 决策落地**：保留 `[[...]]`（非嵌入），在 README/文档说明残余（导出/共享泄露笔记名）；嵌入继续阻断 | J5 保持原样；A1 全阻断 |
| P1-6 | **预览与插入一致**：历史回复预览展示的文本与插入结果一致（或明确标注“预览已净化，插入将中性化”）；整条回复可选预览/确认 | 预览与 `replaceRange` 参数在危险构造上不再一安全一危险 |
| P1-7 | **历史回复过滤**：排除 `streaming` 消息，避免插入半截内容 | `collectHistoryReplies` 单测 |

### 5.3 P2（后续硬化）

- P2-1：拒绝 `https://user:pass@host` 形式 URL、剥离/拒绝 bidi 控制字符（`\u202E` 等）与 C1 控制字符（F8）。
- P2-2：保留良性 autolink `<https://...>`/`<mailto:...>`（在 `escapeHtmlLeading` 中排除白名单 scheme），避免 J6 降级。
- P2-3：编辑提案 Diff 中标记危险构造，或对 `proposal.after` 复用中性化（单独任务，注意与审批 UX 协调）。
- P2-4：数学/代码/围栏内 `![[...]]` 残留的处理（是否统一转义）与导出/同步/发布场景文档化。
- P2-5：整条回复插入前可选确认/预览（尤其超长或检测到中性化时）。

---

## 6. 测试优先级（P0 / P1 / P2）

> 说明：现有测试均未覆盖插入路径的净化（`tests/sidebar-view.test.ts:2620,2637,3278` 反而断言原文传入 `replaceRange`；`tests/markdown.test.ts:77-269` 仅覆盖渲染净化）。实现时需同步更新/新增。本轮未运行仓库测试门禁。

| 优先级 | 测试（建议文件/用例） | 覆盖向量 | 断言要点 |
| --- | --- | --- | --- |
| P0 | `tests/markdown.test.ts`：嵌套图片/链接绕过 | B4–B8、F4–F6 | 输出不含 `![`（除 `blocked image` 文本）、`javascript:`、`obsidian://`、`file:`；`![a [b]](javascript:...)` 不产生新链接 |
| P0 | `tests/markdown.test.ts`：围栏容器/换行 | D2–D4（`- - `、`> - > `、`- > `、`[^1]: `、`\r`） | 所有 `dataviewjs`/`templater`/`mermaid` 围栏被改写为 `text`；输出不含 `dataviewjs` 语言标记 |
| P0 | `tests/markdown.test.ts`：Templater 与内联 Dataview | C4、E1、E4、D7 | 输出不含 `<%`；行内代码中 `$=` 被改写；良性行内代码仍保留 |
| P0 | `tests/markdown.test.ts`：引用定义 | F7（blockquote/list/跨行/安全行首） | 危险定义全部中性化；`[x][ref]` 无危险目标 |
| P0 | `tests/markdown.test.ts`：首行 frontmatter | H1 | 输出首行不为 `---`；`body↵---` 等中间行不变 |
| P0 | `tests/markdown.test.ts`：>40k 策略（纯函数/调用方） | I1 | 插入路径不把 raw 交给 `replaceRange`；拒绝或安全降级 |
| P0 | `tests/sidebar-view.test.ts`：整条回复插入净化 | B1、A1、D1、C1、C4 | `replaceRange` 收到中性化文本；危险构造不再原样写入；良性文本保持原样 |
| P0 | `tests/sidebar-view.test.ts`：历史回复插入净化（点击与 Enter） | 同上 + 预览一致性 | 插入文本与预览净化语义一致；Notice 提示中性化；Ctrl+Z 提示保留 |
| P0 | `tests/sidebar-view.test.ts`：超长拒绝与 Notice | I1 | 40,001 字符 → 不调用 `replaceRange`，显示拒绝 Notice；40,000 边界正常处理 |
| P1 | `tests/markdown.test.ts`：转义/引号/反斜杠奇偶 | F5、F6、B7 | `\\[x](javascript:...)`、`[a\]b](...)`、`javascript:alert\(1)`、title 未配对 `(` 均阻断 |
| P1 | `tests/markdown.test.ts`：数学 `\href`/`\url` 与良性数学 | G1、G2 | 良性数学原样；危险宏按决策中性化（待隔离库实测结论） |
| P1 | `tests/markdown.test.ts`：良性保留回归 | J1–J6 | 正文/标题/列表/表格/https/mailto/被动围栏/行内代码/数学/`[[wikilink]]` 原样；记录 autolink 降级现状 |
| P1 | `tests/sidebar-view.test.ts`：光标在 frontmatter 内/代码围栏内 | K1/K2/K4 | 按决策拒绝或警告；不产生 frontmatter 注入 |
| P1 | 性能回归：40k `[a](` 重复 | I2/I3 | 在阈值内完成或 fail-closed；不阻塞主线程数秒 |
| P1 | `tests/history-replies.test.ts`：排除 streaming 消息 | P1-7 | 流式消息不进入可插入列表 |
| P2 | 编辑提案危险构造标记/中性化（独立测试） | 相邻路径 | Diff 提示或写入前中性化；不破坏审批流程 |
| P2 | 真实 Obsidian 隔离测试库：Dataview Inline JS、DataviewJS、Templater、MathJax `\href`、blockquote 引用定义、嵌套容器围栏、`\r` 行为 | 运行时 `[推测]` 项 | 逐项实测并回填本报告置信标签；不得触碰真实 Vault |
| P2 | autolink 保留、userinfo/bidi 硬化 | C5、F8 | 按 P2 决策断言 |

---

## 7. 开放问题

1. **内部 `[[wikilink]]` 是否保留？** 本报告建议保留（Obsidian-native、非嵌入、仅名称可泄露）；若产品要求“零 Vault 结构泄露”，则需同时阻断 `[[...]]` 并更新良性预期。
2. **`<%` 是否全局转义（含侧栏渲染）？** 若共享净化器统一转义为 `&lt;%`，侧栏显示仍为 `<%`（实体渲染），但原始字符串变化可能影响测试断言；若仅插入路径转义，需拆分函数或加选项。
3. **`$=` 与 `=` 的范围**：只阻断 Dataview 内联 JS `$=`，还是一并阻断内联 DQL `=`？默认开关与真实执行行为需隔离库验证（04 审计 SEC-7）。
4. **>40k 策略**：拒绝插入（最小、fail-closed）vs 分块净化（保留可插入性但需处理跨块围栏/代码 span）vs 整体包进被动代码围栏（保留内容但丢失排版）。需 UX/产品确认 Notice 文案。
5. **MathJax `\href`/`\url` 是否在 Obsidian 中可用？** 需隔离测试库实测；若不可用可放宽，若可用必须中性化。
6. **Obsidian 解析器对以下构造的真实行为**（需隔离库实测）：blockquote/list 内引用定义是否全局生效；嵌套容器围栏（`- - ```dataviewjs`、`> - > ``` `）是否被解析为围栏；脚注同行围栏；`- [ ] ``` ` 任务框后围栏；编辑器是否把 `\r` 规范化为换行。
7. **Templater 扫描范围**：是否解析行内代码/被动围栏内的 `<% %>`，以及默认触发条件（仅模板文件/新建文件/手动替换）。
8. **光标上下文守卫的 UX**：在 frontmatter/代码围栏内插入时是拒绝还是警告后允许？如何在不破坏现有“插入到光标处”精确文本断言的前提下处理链接前缀拼接（K3）？
9. **编辑提案路径是否纳入同一净化/提示？** 属相邻任务，需评估对审批 Diff 可读性与用户预期的影响。
10. **包体预算**：本轮计划要求 `main.js < 294,912 B`（当前 288,117 B，余量 6,795 B / 2.30%，见计划 `:18`）；上述 P0 修复需控制实现体积（优先复用现有逻辑、避免引入新依赖；fail-closed 规则通常比完整解析器更省字节）。
11. **“说明性替换”文案**：写笔记时 `![[X]]` → `(blocked embed: X)` 等英文说明是否可接受，还是应改为中文/拒绝插入？需与 r10-ux-copy-docs 对齐。

---

## 8. 证据索引与复现方法

### 8.1 关键源码位置

- 插入路径：`src/ui/ObsidianT3CodeView.ts:1197-1211`（历史，写入 `:1207`）、`:4881-4887`（整条，写入 `:4884`）、`:4858-4867`（`assistantBlockText`）、`:4869-4888`（行操作按钮）、`:4876-4880`（复制）、`:1155-1179`（历史预览，`:1166` `renderSafeMarkdown`）、`:5070-5102`（侧栏渲染，`:5078`）、`:1009-1058`（打开历史选择器）、`:1026-1048`（线程/消息来源）。
- 历史数据：`src/ui/history-replies.ts:4,37-68`（收集与 `text.trim()`）、`:51-53`（未过滤 streaming）。
- 命令入口：`src/main.ts:169-173,235-243`。
- 净化器：`src/ui/markdown.ts:4`（40k 上限）、`:6-14`（被动语言）、`:16`（协议白名单）、`:20-22,115`（HTML 转义）、`:24-39`（URL 规范化与安全判定）、`:41-116`（图片/链接/引用定义）、`:43-45`（嵌入）、`:52-56`（反斜杠）、`:61`（`indexOf(']')`）、`:67-78`（括号扫描）、`:81-101`（图片/引用图片输出）、`:107-113`（引用定义）、`:118-160`（行内代码/数学保留）、`:168-220`（主入口与围栏状态机）、`:169-171`（>40k 回退）、`:173`（切行）、`:187-190`（闭合）、`:194-212`（开围栏与被动语言改写）、`:223-253`（DOM 兜底）、`:259-296`（`renderSafeMarkdown`）。
- 编辑提案相邻路径：`src/editing/apply.ts:147,152,160,173`、`src/editing/proposals.ts:43-45,47-53,92,107-145`、`src/ui/edit-review-modal.ts:73-156`。
- 测试现状：`tests/markdown.test.ts:77-269`；`tests/sidebar-view.test.ts:2580-2659`（历史插入原文断言 `:2620,2637`）、`:3243-3299`（整条插入 `:3278`）、`:979-984`（无笔记错误）。
- 背景文档：`docs/autonomous-dev/research/2026-12-20/04-security-privacy-audit.md:17`（R1）、`:60`（Dataview 内联 JS 未验证）；`docs/autonomous-dev/research/2026-12-20/81-r10-insertion-paths.md`（路径枚举）；`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:9-18`（验收与包体预算）。

### 8.2 临时 runner 方法（可复现）

1. 在仓库根执行（输出到系统临时目录，不写仓库）：
   `npx esbuild src/ui/markdown.ts --bundle --platform=node --format=esm --alias:obsidian=./tests/__mocks__/obsidian.ts --outfile=<tmp>/markdown.mjs`
2. 在临时目录写 Node ESM 脚本，`import { sanitizeUntrustedMarkdown } from './markdown.mjs'`，对向量逐条打印 `{ id, input, out, inertFallback }`；另用 `performance.now()` 测 40k 探针耗时（Node v22.23.1）。
3. 本轮共跑 3 批：131 条主向量（A/B/C/D/E/F/G/H/J 组）+ 46 条补充向量（X1–X46）+ 36 条嵌套/容器/多行向量（Y1–Y36）+ 8 个耗时探针；关键结果已写入 §3 与 §4。临时文件位于仓库外，未提交、未修改仓库。

### 8.3 置信声明

- §3 “现有净化器输出/行为”与 §4 的耗时数据：`[亲自验证]`（临时 runner 直接调用 `sanitizeUntrustedMarkdown`）。
- 行号与代码成因：`[源码确认]`。
- “阅读视图会加载远程图片/转写嵌入/执行 DataviewJS/Templater/MathJax、CommonMark 解析嵌套括号/容器内引用定义/脚注围栏/`\r` 行为”等：`[推测]`，依据 Markdown 规范与 Obsidian 常规行为推断，**本轮未在隔离 Vault 实测**，需在 Wave C/后续 QA 用隔离测试库验证（严禁真实 Vault）。
- 04 审计 R1 与计划验收条款：`[文档描述]`。
