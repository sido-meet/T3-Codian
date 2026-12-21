# 82 — 第 10 轮 Wave A：`src/ui/markdown.ts` 净化能力目录与笔记插入可复用性评估（BL-007 / SEC-1）

- 角色/日期：`r10-sanitizer-catalog`；2026-12-20（第 1 天，迭代 10）；分支 `feat/autonomous-dev`；基线 HEAD `8af4150`。
- 范围：只读 `src/ui/markdown.ts`、`tests/markdown.test.ts`、`tests/sidebar-view.test.ts`（插入相关用例）、`src/ui/ObsidianT3CodeView.ts`（两条插入路径与预览）、`src/ui/history-replies.ts`、`src/editing/apply.ts`、`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md`、既有报告 04/81/88。未修改任何源码/测试/配置，未读写真实 Vault，未联网，未运行 `npm run build/test`（仅以内存方式实跑纯函数，见下）。
- 方法：用 `esbuild.transformSync` 读取并转换 `src/ui/markdown.ts` **真实源码**（不是手抄逻辑），在 `vm` 沙箱中 stub `obsidian` 后调用导出的 `sanitizeUntrustedMarkdown`，对约 200 个输入向量实跑并记录输入→输出、`changed`、`inertFallback` 与耗时。该实跑只验证净化器纯函数输出；Obsidian 渲染/插件行为（数学解析、Dataview/Templater 执行、CommonMark 容器差异）未在 Obsidian 实测，均标 `[推测]`。
- 证据等级：`[亲自验证]` = 本轮实跑/直接读取核验（含上述内存实跑）；`[源码确认]` = 源码行级确认；`[文档描述]` = 计划/报告声明；`[推测]` = 未实测推断。
- 说明：`markdown.ts:1-2` 只依赖 `obsidian` 的 `MarkdownRenderer` 类型/值，`sanitizeUntrustedMarkdown` 及其内部函数为纯字符串函数、无 DOM 依赖；`hardenRenderedMarkdown` 与 `renderSafeMarkdown` 依赖 DOM/`Component`，不能直接用于写入笔记。

## 1. 结论摘要

1. **`sanitizeUntrustedMarkdown` 是“面向侧栏渲染”的改写器，不是完整的落盘中性化器**：它对 `![[...]]` 嵌入、所有图片（含引用式/多行/反斜杠转义）、危险/未知/非被动语言围栏、普通行内/引用式不安全链接、`<tag` 原始 HTML、`%%` 内部的嵌入/图片有明确改写；但**不解析** frontmatter、`%%` 注释本身、Templater `<% %>`、行内代码 span、数学 span，也不处理 Obsidian 渲染时的插件 postprocessor。`[亲自验证]`（`markdown.ts:41-160,168-220` + 实跑）
2. **直接复用于「写入笔记」会留下多类真实绕过，其中 4 类是高优先级**（侧栏靠 `hardenRenderedMarkdown` 的 DOM 兜底，笔记落盘没有 DOM 兜底，`markdown.ts:223-253` 不适用于插入）：
   - **数学 `$` 启发式吞掉净化**：`I paid $5 for ![[Secret]] and $10`、`price $5 ![alt](https://remote/x.png) $10`、`cost $5 <img src=x> $10` 全部**原样通过**（`changed:false`）；原因是 `sanitizeProseBlock` 只要求开 `$` 后非空白，未检查闭 `$` 前空白/后接数字，见 `markdown.ts:142-154`。`$5 ![[Secret]] $ 10` 同样原样通过。`[亲自验证]`
   - **图片/链接被行内代码或数学 span 或嵌套括号切断**：`![`code`](https://remote/x.png)`、`[`a`](javascript:alert(1))`、`[$x$](javascript:alert(1))`、`[![alt](https://remote/x.png)](https://example.com)`、`[x ![alt](https://remote/x.png) y](https://example.com)` 全部**原样通过**（`changed:false`）。徽章式 `[![alt](img)](link)` 是模型常见输出。`[亲自验证]`
   - **嵌套/转义方括号标签绕过链接协议检查**：`[a [b] c](javascript:alert(1))`、`[a \] b](javascript:alert(1))` 原样通过；`![a [b]](javascript:alert(1))` 被改写为 `a [b (blocked image)](javascript:alert(1))`，图片去掉了却留下 `javascript:` 链接。`[亲自验证]`
   - **反斜杠转义反引号绕过**：`` \`![[Secret]]\` ``、`` \`<img src=x>\` `` 原样通过；CommonMark 中 `\`` 是字面反引号，`![[Secret]]`/`<img>` 不在代码 span 内（Obsidian 侧行为 `[推测]`）。`[亲自验证]` 净化器输出；`[推测]` 渲染后果
3. **围栏容器前缀差异与引用式定义缺口**：`> ```ts\n![[Secret]]\n> ````、`- ```ts\n![[Secret]]\n  ````、`> ```ts\n> a\n![[Secret]]\n> ```` 全部原样通过（进入 fence 状态后逐行 `result.push(line)`，不看容器前缀，`markdown.ts:185-192`）；`> [r]: javascript:alert(1)`、`- [r]: javascript:alert(1)`、`[r]:\n  javascript:alert(1)` 也原样通过（引用定义正则只匹配行首 0–3 空格/制表符单行，`markdown.ts:107-113`）。CommonMark 下这些行可能脱离围栏/仍构成定义（`[推测]`，需隔离库实测）。
4. **行内代码/数学/Templater/Dataview 是“保留区”，也是持久化残余面**：`` `$= dv.pages()` ``、`` `= this.file.name` ``、`<% tp.file.title %>`、`<%* ... %>`、`$\href{javascript:alert(1)}{click}$`、`$$\require{html}\href{...}$$` 均原样保留（`markdown.ts:118-160`）。侧栏只是当前渲染；写入笔记后它们**持久化**，阅读视图/插件触发时可能执行（Dataview 内联 JS/DQL、Templater、MathJax 链接）；其中 Dataview 在侧栏离屏渲染是否执行仍是 04 报告 §5 的未验证项。`[亲自验证]` 输出 + `[文档描述]` 04:60 + `[推测]` 插件后果
5. **`>40,000` 字符返回原文（`inertFallback: true`）**：`markdown.ts:169-171`。侧栏用 `setText` 做惰性 DOM 纯文本（`markdown.ts:268-273`）；但笔记里**不存在“纯文本模式”**，把 `inertFallback` 的原文写进笔记等于完全绕过净化。插入路径必须另行处理（拒绝/分段/提高上限/惰性围栏），不得原样写入。另实跑发现 `rewriteImagesAndLinks` 在 `[a](` 重复 10,000 次（40,000 字符）时耗时 **1633 ms**（`indexOf(']')` + 括号扫描的二次行为），提高上限前需注意卡顿风险。`[亲自验证]`
6. **有损/误伤（对正常回复）**：所有图片（含安全 `https:`）都变 `alt (blocked image)`；`mermaid` 变 ```` ```text ````；带属性/大写的围栏（` ```ts title="x" `、` ```TS `）变 `text`；脚注定义 `[^1]: just a note` 被误判为引用定义 → `(^1: blocked link reference)`（`markdown.ts:107-113`）；`<details>`/`<kbd>`/`<br>`/`<https://...>` 自动链接被转义为可见文本；链接标题被丢弃、`<url>` 包裹被剥掉、URL 内空白截断；`%%...%%` 原样保留（隐藏内容持久化）。`[亲自验证]`
7. **元数据现状**：返回形状只有 `{ markdown, inertFallback }`（`markdown.ts:168`），没有 `changed`/计数。调用方若用 `out !== raw` 判定，会因 CRLF→LF 归一化（`line1\r\nline2` → `line1\nline2`）、围栏尾随空白归一化（` ```ts ` → ` ```ts`）、安全链接标题剥离等产生**假阳性**。Notice 需要的“N 处”必须由净化器内部按事件计数，不能靠字符串比较。`[亲自验证]`
8. **既有测试约束**：`tests/markdown.test.ts:128` 用 `toEqual({ markdown: huge, inertFallback: true })` 精确断言返回对象形状，直接给 `sanitizeUntrustedMarkdown` 增加字段会破坏该测试；`tests/markdown.test.ts:108-112,187-209` 断言了具体改写文案与围栏结果；`tests/sidebar-view.test.ts:2620,2637,3278` 断言普通文本原样写入。建议**保持现有导出与默认输出不变**，新增独立的插入中性化导出（内部共享核心）。`[源码确认]`

## 2. 净化器结构与控制流（速览）

| 阶段/函数 | 位置 | 作用与关键限制 |
| --- | --- | --- |
| 常量 | `markdown.ts:4-18` | `MAX_RICH_MARKDOWN_CHARS=40_000`；`PASSIVE_CODE_LANGUAGES` 55 个被动语言；链接白名单 `^(?:https?:\|mailto:)`；`DANGEROUS_ELEMENTS`（DOM 阶段用） |
| `isSafeUrl` | `:32-39` | 仅 `http(s):`/`mailto:`，且拒绝码点 `<=0x20` 与 `0x7f`；相对路径、`#anchor`、`//host`、`obsidian:`、`file:`、`data:`、`javascript:` 全拒绝 |
| `rewriteImagesAndLinks` | `:41-116` | 先全局替换 `\\*!\[\[...\]\]`（含反斜杠转义）；再单遍扫描 `![...](...)`、`[...](...)`（平衡括号）、`![alt][ref]`/`![ref]`/`![ref][]`；再逐行改写引用定义；最后 `escapeHtmlLeading` 转义 `<` |
| `sanitizeProseBlock` | `:118-160` | 按“反引号代码 span → `$`/`$$` 数学 span → 普通片段”切分；**代码 span 与数学 span 原样保留**，只对普通片段调用 `rewriteImagesAndLinks`。未闭合反引号不保护后续文本（最终仍会被 `rewriteImagesAndLinks` 处理）；反斜杠转义的反引号未被识别 |
| `sanitizeUntrustedMarkdown` | `:162-220` | `>40_000` 直接返回原文 + `inertFallback:true`；按 `/\r?\n/` 切行（**CRLF 归一化为 LF**）；维护围栏状态：fence 内逐行原样 `result.push(line)`；fence 外累积 prose 行后整块 `sanitizeProseBlock`；开围栏行按语言改写为保留/`text` |
| `hardenRenderedMarkdown` | `:222-253` | 仅用于 DOM：移除 `DANGEROUS_ELEMENTS`、`on*` 属性、非 `.copy-code-button` 下的 `<svg>`；`<a>` 安全 href 加 `target=_blank`/`rel`，不安全 href 移除并加 `is-blocked-link`。**笔记插入无法使用** |
| `renderSafeMarkdown` | `:259-296` | 调用净化器；`inertFallback` → `setText` 纯文本 DOM；否则离屏 `MarkdownRenderer.render` → `shouldCommit` 检查 → `hardenRenderedMarkdown` → 挂载；异常 → 纯文本兜底。**仅在侧栏消息（`ObsidianT3CodeView.ts:5078`）与历史回复预览（`:1166`）使用** |

**侧栏与笔记的防线差异**：侧栏即使净化器漏掉某个 `<img>`/`javascript:` 链接，还有 `hardenRenderedMarkdown` 在渲染后删除元素/清空 href；笔记插入只有文本写入（`ObsidianT3CodeView.ts:1207,4884`），没有 DOM 阶段。因此“插入复用净化器”必须以**源码级完全中性化**为标准，不能把 DOM 兜底当作已有控制。`[源码确认]`

## 3. 构造 × 净化行为表

> 表内输出均为对真实源码实跑结果（`[亲自验证]`）；`\|` 为表格转义。除特别注明外 `inertFallback=false`、输出中的 `<` 转义来自 `escapeHtmlLeading`（`:20-22`）。

### 3.1 嵌入、图片、链接、引用定义

| 构造（输入示例） | 现状输出 / 行为 | 有损/风险 | 备注 |
| --- | --- | --- | --- |
| `![[Note]]` | `(blocked embed: Note)` | 嵌入被替换为可见文字；有损但符合渲染策略 | `:43-45` |
| `![[Note\|alias]]`、`![[Note#Heading\|alias]]`、`![[image.png\|300]]` | `(blocked embed: Note\|alias)`、`(blocked embed: Note#Heading\|alias)`、`(blocked embed: image.png\|300)` | 同上；目标原文保留在说明文字中 | 实跑 |
| `![[Note`（未闭合） | `(blocked embed) [[Note` | 安全；仍残留 `[[Note` 普通 wikilink | `:45` |
| `\![[Note]]`、`\\![[Note]]` | `(blocked embed: Note)` | 反斜杠被一并吃掉 | `:43-44` |
| `!![[Note]]` | `!(blocked embed: Note)` | 安全 | 实跑 |
| `! [[Note]]`、`！[[Note]]`（全角） | 原样不变 | 非 Obsidian 嵌入语法 | 实跑 |
| `![[Note\nline]]` | `(blocked embed: Note\nline)` | 安全 | `[^\]]*` 跨行 |
| 标题/表格/标注/引用/列表/frontmatter/`%%` 内的 `![[Note]]` | 均替换为 `(blocked embed: Note)` | 安全 | `:173-217` 按行处理，prose 阶段统一处理 |
| 行内代码/数学/围栏内的 `![[Note]]` | 原样保留（如 `` `![[Note]]` ``、`$![[Note]]$`、```` ```md\n![[Note]]\n``` ````） | 代码/数学内通常不解析为嵌入（`[推测]` 见 §6） | `:118-160,185-192` |
| `[[Note]]`、`[[Note\|alias]]`、`[[Note#H\|a]]`（普通 wikilink） | 原样不变 | **保留**（非嵌入；可作为内部链接） | 实跑 |
| `![alt](https://remote/x.png)` | `alt (blocked image)` | **所有图片均被阻断**，含安全 https；有损 | `:81-82` |
| `![](https://remote/x.png)` | `image (blocked image)` | 同上 | 实跑 |
| `![alt](data:image/png;base64,AAAA)`、`![alt](attachments/x.png)`、`![alt]([[Note]])` | `alt (blocked image)` | 所有协议/相对路径/内联 data 均阻断 | 实跑 |
| `![alt](<https://remote/x.png>)`、`![alt](url "title")`、`![alt](\nurl)`、`![multi\nalt](url)` | `alt (blocked image)` | 平衡括号/多行/尖括号均可识别 | `:67-88` |
| `\![alt](https://remote/x.png)`、`\\![alt](url)` | `alt (blocked image)` | 反斜杠转义绕过已处理 | `:52-53,81-82` |
| `![alt][ref]`、`![ref]`、`![ref][]`、`![alt][noref]` | `alt (blocked image)` / `ref (blocked image)` | 引用式图片一律阻断；**即使 `[ref]: https://safe` 安全定义仍保留，图片用法也被改写**（有损且不直观） | `:91-101` |
| `![alt] (https://remote/x.png)`（括号前有空格/换行） | `alt (blocked image) (https://remote/x.png)` | 图片已去掉，但 URL 变可见文字/潜在自动链接；有损 | 实跑 |
| `![a [b]](https://remote/x.png)` | `a [b (blocked image)](https://remote/x.png)` | 图片去掉，但**留下 `[b (blocked image)](url)` 链接**；URL 仍可点击 | `:61-65,91-99` 首次 `]` 截断 |
| `![a [b]](javascript:alert(1))` | `a [b (blocked image)](javascript:alert(1))` | **高危**：图片改写反而生成 `javascript:` 链接；侧栏 DOM 会清 href，笔记无兜底 | 实跑 |
| `![a ![b](https://evil.example/p.png)](https://evil2.example/q.png)` | `a ![b (blocked image)](https://evil2.example/q.png)` | **高危绕过**：内层图片仍保留（指向 `evil2`） | 实跑 |
| `![a\]b](https://evil.example/p.png)` | `a\ (blocked image)b](https://evil.example/p.png)` | 图片去掉但标签损坏、URL 残留为文本/潜在链接 | `:61` 不识别转义 `]` |
| `![alt](https://evil.example/p.png "a(b")` | **原样不变** | **高危绕过**：title 内未配对 `(` 使括号扫描失败（`depth !== 0` 放行） | `:67-78` |
| `[![alt](https://remote/x.png)](https://example.com)` | **原样不变** | **高危绕过**：外层 `[` 扫描把内层图片 URL 当链接 URL，整段未改写；笔记中远程图片会加载 | 实跑 |
| `[x ![alt](https://remote/x.png) y](https://example.com)` | **原样不变** | 同上（链接标签内图片不处理） | 实跑 |
| `![`code`](https://remote/x.png)`、`![$x$](https://remote/x.png)`、`![alt](https://remote/`x`.png)` | **原样不变** | **高危绕过**：行内代码/数学 span 把图片切开，两段都未命中图片规则 | 实跑 |
| `[ok](https://example.com/a?b=1&c=2)`、`[mail](mailto:a@b.com)`、`[x](HTTPS://EXAMPLE.COM/A)` | 原样不变 | 保留 | `:16,84-85` |
| `[x](<https://example.com/a?b=1>)` | `[x](https://example.com/a?b=1)` | 去尖括号，语义等价 | `:24-30` |
| `[x](https://example.com "title")` | `[x](https://example.com)` | **标题丢失**（有损）；`changed` 会为 true | 实跑 |
| `[x](https://example.com/a b)` | `[x](https://example.com/a)` | 空白处截断 URL（有损） | `:28` |
| `[x](<https://example.com/a b>)` | `x (blocked link)` | 尖括号 URL 内含空格 → 被 `isSafeUrl` 拒绝（有损） | 实跑 |
| `[x](javascript:alert(1))`、`file:`、`obsidian:`、`data:`、`Note.md`、`sub/Note.md`、`../secret.md`、`#heading`、`//example.com/a`、`ftp:`、`tel:` | `x (blocked link)` | 安全（非 `http(s)`/`mailto` 全拒） | `:16,32-39,84-85` |
| `[x](javascript&#58;alert(1))`、`javascript%3A...`、`JaVaScRiPt:`、`java\tscript:`、`java\nscript:`、URL 含控制字符 `\u0001`/`\u007f` | `x (blocked link)` | 安全（实体/百分号/大小写/控制字符均不通过） | 实跑 |
| `[a [b] c](javascript:alert(1))` | **原样不变** | **高危绕过**：嵌套方括号标签；CommonMark 视为合法链接（`[推测]` Obsidian 行为） | 实跑 |
| `[a \] b](javascript:alert(1))`、`[a\]b](javascript:alert(1))` | **原样不变** | 同上（转义方括号标签） | 实跑 |
| `[x](javascript:alert(1) "a(b")`、`[x](javascript:alert\(1)` | **原样不变** | **高危绕过**：title 内未配对 `(` 或 `\(` 被计入括号深度，整段放行 | `:67-78` |
| `\\[x](javascript:alert(1))` | **原样不变** | **绕过**：偶数反斜杠后 `[` 是真实链接（CommonMark），仅判断前一个字符 `\` | `:52-56` |
| `` [`a`](javascript:alert(1)) ``、`[$x$](javascript:alert(1))` | **原样不变** | **高危绕过**：行内代码/数学切开链接 | 实跑 |
| `[x](javascript:alert(1)`（括号不平衡） | 原样不变 | 可能不被解析为链接（`[推测]`）；未按不安全链接处理 | 实跑 |
| `[x](https://e.com/<script>)` | `[x](https://e.com/&lt;script>)` | `<` 被转义进 URL（轻微有损） | 实跑 |
| `[x]([[Note]])`、`[x]([[Note\|alias]])` | `x (blocked link)` | 相对/非白名单协议被拒；内部链接应使用 `[[wikilink]]` | 实跑 |
| `[r]: https://example.com`、`[r]: mailto:a@b.com`、`[r]: https://example.com "title"` | 原样不变 | 安全引用定义保留 | `:107-113` |
| `[r]: javascript:alert(1)`、`[r]: <file:///etc/passwd>`、`[r]: Note.md`、`[r]: ![[Secret]]` | `(r: blocked link reference)` | 不安全定义被替换 | 实跑 |
| `[r]: <https://example.com/x> "title"` | `[r]: &lt;https://example.com/x> "title"` | 安全定义保留但 `<` 被 `escapeHtmlLeading` 转义 → 定义失效/显示异常（有损） | 实跑 |
| `> [r]: javascript:alert(1)`、`- [r]: javascript:alert(1)`、`1. [r]: javascript:alert(1)`、`> > [r]: ...` | **原样不变** | **绕过**：引用定义在引用块/列表内未匹配；侧栏 DOM 会清 href，笔记无兜底 | `:108` 仅 `^[ \t]{0,3}` |
| `[r]:\n  javascript:alert(1)` | **原样不变** | **绕过**：多行引用定义未匹配（CommonMark 允许目标换行，`[推测]`） | 实跑 |
| `    [r]: javascript:alert(1)`（4 空格） | 原样不变 | CommonMark 视为缩进代码，非定义（安全） | 实跑 |
| `text[^1]\n\n[^1]: just a note` | `text[^1]\n\n(^1: blocked link reference)` | **有损 bug**：脚注定义被当成引用定义销毁；`[^1]` 悬空 | `:108` 未排除 `^` |
| `text[^1]\n\n[^1]: https://example.com` | 原样不变 | 仅因“目标”是安全 URL 而侥幸保留，不一致 | 实跑 |
| `text[^1]\n\n[^1]: ![[Secret]]` | `text[^1]\n\n(^1: blocked link reference)` | 安全但整条脚注丢失 | 实跑 |

### 3.2 HTML、注释、标注、数学、frontmatter

| 构造（输入示例） | 现状输出 / 行为 | 有损/风险 | 备注 |
| --- | --- | --- | --- |
| `<script>alert(1)</script>` | `&lt;script>alert(1)&lt;/script>` | 安全；可见文本 | `:20-22,115` |
| `<img src=x onerror=alert(1)>`、`<svg onload=...>`、`<iframe>`、`<span style>`、`<a href="javascript:...">`、`<kbd>`、`<br>`、`<details><summary>` | 开头 `<` 转义为 `&lt;`（闭合标签同样） | 安全；`<details>`/`<kbd>`/`<br>` 等正常排版丢失（有损） | 实跑 |
| `</div>`、`<!DOCTYPE html>`、`<?xml ...?>` | `&lt;/div>`、`&lt;!DOCTYPE html>`、`&lt;?xml ...?>` | 安全 | 实跑 |
| `<!-- hidden -->`、多行注释 | `&lt;!-- hidden -->`；多行时首行 `<` 转义，内部 `![[Note]]`/图片仍按 prose 处理 | 安全；HTML 注释变可见文本（有损）。**注**：`escapeHtmlLeading` 的 lookahead `[/?!]?[a-zA-Z!]` 第二字符类含 `!`（`:21`），故 `<!--` 确实被转义；与 87 报告 §4.3 的推测不同，以实跑为准 | 实跑 |
| `a < b`、`x <3`、`1<2`、`< script>`、`<\nscript>`、`<スクリプト>` | 不变（`< script>` 的闭合 `</script>` 会被转义） | 非合法 HTML 标签；安全 | 实跑 |
| `<![CDATA[<script>alert(1)</script>]]>` | `&lt;CDATA[&lt;script>alert(1)&lt;/script> (blocked image)]>` | 安全；输出怪异（`![CDATA...` 被当成快捷引用图片） | 实跑 |
| `%%hidden%%`、`%%\nhidden\n%%` | 原样不变（`%%` 注释标记保留） | 隐藏内容持久化；同步/搜索/上下文回注可见（见 §5） | 实跑 |
| `%% ![[Note]] %%`、`%%\n![alt](https://remote/x.png)\n%%` | `%% (blocked embed: Note) %%`、`%%\nalt (blocked image)\n%%` | 注释内嵌入/图片仍被净化（好），但 `%%` 本身与隐藏文本保留 | 实跑 |
| `%% <% tp.file.title %> %%`、`%%\n![[Note]]`（未闭合） | 前者原样保留 Templater；后者嵌入被阻断 | 隐藏 Templater 风险 | 实跑 |
| `> [!warning] Be careful\n> body` | 原样不变 | 保留（安全） | 实跑 |
| `> [!warning] ![[Note]]`、`> [!warning]\n> ![alt](url)` | `> [!warning] (blocked embed: Note)`、`> [!warning]\n> alt (blocked image)` | 标注标题/正文内危险构造照常净化 | 实跑 |
| `$a < b$`、`$$a < b$$` | 原样不变 | 保留（测试 `tests/markdown.test.ts:108` 明确要求） | `:142-154` |
| `$$\n<a href="x">y</a>\n$$`、`$$\n![[Secret]]\n$$`、`$$ ![[Secret]] $$`、`$$\n\n![[Secret]]\n\n$$` | 原样不变 | 显示数学内所有 HTML/嵌入/图片**不净化**；依赖 Obsidian 将其解析为数学（`[推测]`） | 实跑 |
| `$\href{javascript:alert(1)}{click}$`、`$\url{...}$`、`$$\require{html}\href{https://evil}{x}$$` | 原样不变 | 数学命令保留；MathJax 是否生成可点击链接/加载扩展未验证（`[推测]`） | 实跑 |
| `$$<script>alert(1)</script>$$`、`$$<img src=x>$$` | 原样不变 | 显示数学内原始 HTML 未转义；若 Obsidian 未按数学解析则裸露 | 实跑 |
| `I paid $5 for ![[Secret]] and $10` | **原样不变** | **高危绕过**：货币文本被当行内数学，内部嵌入不处理 | `:142-154` |
| `price $5 ![alt](https://remote/x.png) $10`、`cost $5 <img src=x> $10` | **原样不变** | **高危绕过**：远程图片/原始 HTML 未处理 | 实跑 |
| `$5 ![[Secret]] $ 10`、`$5 ![[Secret]]\nnext line $10`、`$5 ![[Secret]] $`、`a$b ![[Secret]] c$d` | **原样不变** | 同上（闭 `$` 前空白、后接数字、跨行均不检查） | 实跑 |
| `$a$ ![[Secret]] $b$` | `$a$ (blocked embed: Secret) $b$` | 正常数学外的嵌入被阻断 | 实跑 |
| `$5 ![[Secret]]`（未闭合 `$`） | `$5 (blocked embed: Secret)` | 未闭合数学不保护后续文本（好） | 实跑 |
| `$$\n![[Secret]]\n`（未闭合 `$$`） | `$$\n(blocked embed: Secret)\n` | 未闭合显示数学不保护（好） | 实跑 |
| `$ ![[Secret]] $`（开 `$` 后空格） | `$ (blocked embed: Secret) $` | 不按数学处理（好） | 实跑 |
| `$![[Secret]]$`、`$<img src=x onerror=alert(1)>$`、`$$x = \text{<script>alert(1)</script>}$$`、`\(\href{javascript:alert(1)}{x}\)` | 原样不变 | 数学/LaTeX 内嵌入、HTML、`\href` 不处理；`\(...\)` 形式不被识别为数学（但内部也无 `[`/`<`，故原样通过） | 实跑 |
| `---\ntags: [a]\ntitle: x\n---\nbody` | 原样不变 | frontmatter 不解析、不转义；YAML 值内嵌入会被 prose 净化 | 实跑 |
| `---\ncssclasses: [wide]\n---`、`---\ntitle: "<% tp.file.title %>"\n---` | 原样不变 | 若插入到笔记第 0 行可能形成/破坏 Properties（`[推测]` 编辑器位置风险） | 实跑 |
| `---\nrelated: "![[Note]]"\n---` | `---\nrelated: "(blocked embed: Note)"\n---` | YAML 字符串被改写；安全但改变属性值 | 实跑 |
| `Title\n---`、`---`、`---\n---` | 原样不变 | 普通 setext/分隔线；与 frontmatter 区分靠位置 | 实跑 |

### 3.3 代码围栏、行内代码、其他

| 构造（输入示例） | 现状输出 / 行为 | 有损/风险 | 备注 |
| --- | --- | --- | --- |
| ```` ```dataviewjs\nx\n``` ````、```` ```dataview ````、```` ```templater ````、```` ```mermaid ````、```` ```foobar ````、```` ```MERMAID ````、```` ```svg ````、```` ```math ````、```` ```console ````、```` ```shell-session ````、```` ```c++ ```` | 开围栏改为 `text`（如 ```` ```text ````），内容原样保留 | 可执行/第三方/未知语言均降级为纯代码块；mermaid 不再渲染（有损，计划 AC 明确要求） | `:6-14,194-211` |
| ```` ```ts ````、```` ```python ````、```` ```py ````、```` ```json ````、```` ```yaml ````、```` ```html ````、```` ```sql ````、```` ```tex ````、```` ```latex ````、```` ```jsx ```` | 原样保留（仅小写、无额外信息串、且语言在被动表） | 保留（好） | 实跑 |
| ```` ```ts title="x" ````、```` ```ts {1,3} ````、```` ```ts,js ````、```` ```TS ````、```` ```TS title=x ````、```` ```ts. ```` | 改为 `text` | **有损**：属性/大写导致语法高亮丢失 | `:206` 要求 `info.trim() === langToken` |
| ```` ```ts \n ````、```` ```  ts ````、```` ```ts\t\n ```` | ```` ```ts\n ```` | 去尾随空白/前导空白；`changed` 会为 true（非安全事件） | 实跑 |
| ```` ``` ````（空语言）、```` ```\nplain\n``` ```` | 原样保留 | 保留 | `:204-205`；测试 `:116-118` |
| `~~~templater custom=arg` | `~~~text` | 同危险围栏 | `:209` |
| `~~~ts`、4 反引号 ```` ````dataviewjs ```` | `~~~ts` 保留；4 反引号危险语言 → ```` ````text ```` | 正常 | 实跑 |
| `> ```dataviewjs\n> x\n> ``` `、`- ```templater\n  ...\n  ``` `、`1. ```dataviewjs\n   ...\n   ``` `、`> - ```dataviewjs`、`> [!info]- T\n> ```dataviewjs` | 开围栏改为 `text` | 引用块/列表/编号列表嵌套已处理 | `:194` 前缀正则 |
| `- [ ] ```dataviewjs\n  x\n  ``` `、`- [x] ~~~templater\n...\n~~~`、`## ```dataviewjs\n...\n``` `、`text ```dataviewjs\n...` | **原样不变**（未识别为围栏） | **潜在绕过/依赖解析器**：任务列表复选框前缀不在 `:194` 正则内；Obsidian 是否把任务项内首行 ``` 解析为围栏未实测（`[推测]`）；标题/行内形式在 CommonMark 不是围栏（多按行内代码处理） | 实跑 |
| `- - ```dataviewjs\n    ...\n    ``` `、`1. - ```dataviewjs`、`> - > ```dataviewjs`、`- > ```dataviewjs`、`- > - ```dataviewjs` | **原样不变**（含 `dataviewjs`） | **围栏漏检**：`:194` 只允许单个列表标记且只能在 `>` 之后；嵌套列表/引用组合不匹配 | 实跑；与 85 D2 一致 |
| `[^1]: ```dataviewjs\n    x\n    ``` ` | **原样不变** | 脚注定义同行的围栏未识别；Obsidian 是否解析为围栏待实测（`[推测]`） | 实跑；与 85 D3 一致 |
| ` ```dataviewjs\rawait dv.io.load("x")\r``` `（仅 `\r` 换行） | **原样不变** | `split(/\r?\n/)`（`:173`）不拆单独 `\r`，围栏检测失败；编辑器/落盘若把 `\r` 规范为换行则可能成为真实围栏（`[推测]`） | 实跑；与 85 D4 一致 |
| ```` ```ts\n![[Secret]] <img src=x> ![a](https://remote/x.png)\n ````（未闭合） | **原样不变** | 进入 fence 状态后后续行全部原样；未闭合到 EOF 在笔记中会吞掉后续正文为代码块（完整性风险）；内容是否渲染为嵌入取决于解析器（`[推测]`） | `:185-192` |
| `> ```ts\n![[Secret]]\n> ``` `、`> ```ts\n> a\n![[Secret]]\n> ``` `、`- ```ts\n![[Secret]]\n  ``` `、`- ```ts\n![[Secret]]` | **原样不变** | **高危容器差异**：fence 状态不看行前缀；CommonMark 中无 `>`/无缩进的行会结束引用块/列表，`![[Secret]]` 可能成为顶层段落并被渲染为嵌入（`[推测]`，需隔离库实测） | `:185-192` |
| `> ```dataviewjs\n![[Secret]]\n> ``` ` | `> ```text\n![[Secret]]\n> ``` ` | 开围栏已降级，但内部嵌入仍原样（同上） | 实跑 |
| ```` ```js`notfence ````、```` ```dataviewjs x``` ````（同一行） | 不当围栏；按 prose/行内代码处理，原样保留 | 与 CommonMark 一致（反引号围栏 info 不能含反引号）；`dataviewjs x``` ` 成为行内代码 span | `:200`；测试 `:120-121` |
| `` `![[Note]]` ``、`` `<img src=x>` ``、`` `$= dv.pages()` ``、`` `= this.file.name` ``、`` `<% tp.file.title %>` ``、`` `` `$= dv.pages()` `` `` | 原样保留 | 渲染时是字面代码；但 **Dataview 内联 JS/DQL 与 Templater 持久化风险**（见 §5） | `:125-140` |
| `` `unclosed `` | 原样（且后续文本仍会被净化） | 未闭合反引号不保护后续内容（好） | 实跑 |
| `` \`![[Secret]]\` ``、`` \`<img src=x>\` ``、`` \`$= dv.pages()\` `` | **原样不变** | **高危绕过**：反斜杠转义反引号被当作代码 span 定界符；CommonMark 中 `\`` 是字面字符，`![[Secret]]`/`<img>` 不在代码内（`[推测]`） | 实跑 |
| `` \`$= dv.pages()\` `` | 原样不变 | 若解析为字面反引号，则不是代码 span，Dataview 可能不执行（`[推测]`） | 实跑 |
| `==![[Note]]==`、`**![[Note]]**` | `==(blocked embed: Note)==`、`**(blocked embed: Note)**` | 嵌入仍被阻断 | 实跑 |
| 空字符串、纯空白 | 原样不变 | — | 实跑 |
| CRLF 文本（`line1\r\nline2`） | `line1\nline2` | 换行归一化；若以输出不等判断会产生 `changed:true` 假阳性 | `:173,219`；实跑 |
| 仅 `\r` 分隔（`a\r![[Secret]]\rb`） | `a\r(blocked embed: Secret)\rb` | 未按 `\r` 切行，但全局嵌入正则仍命中 | 实跑 |
| `>40,000` 字符（40,001） | 原样返回 + `inertFallback: true` | **不得直接写入笔记**（见 §4） | `:169-171`；测试 `:127-128` |
| 恰好 40,000 字符 | 正常净化，`inertFallback:false` | 边界为 `>` | `:169` |
| 40,000 字符病理输入：`'[a]('.repeat(10000)` | 不变，耗时 **1633 ms**（85 报告另一轮实测 3,896.9 ms，同机不同负载；均确认 O(n²)） | 二次复杂度（每遇到 `[` 的 `indexOf(']')` 与括号扫描）；流式渲染/提高上限时有卡顿风险 | 实跑（本机 Node 22.23.1）；85:180 |
| 40,000 字符病理输入：`'['.repeat(40000)` / `'$'.repeat(40000)` / 普通 prose | 70 ms / 21 ms / 4.4 ms | 普通文本可接受 | 实跑 |

## 4. >40k 与回退处理

1. **现状**：`sanitizeUntrustedMarkdown(raw)` 在 `raw.length > 40_000` 时立即 `return { markdown: raw, inertFallback: true }`（`markdown.ts:169-171`），**完全未净化**。侧栏 `renderSafeMarkdown` 收到 `inertFallback` 后 `container.setText(text)`（`:268-273`），在 DOM 中是惰性文本，安全；渲染异常时也 `setText(text)` 兜底（`:289-295`）。
2. **笔记插入不能复用 `setText` 语义**：笔记里没有“纯文本 DOM”模式，`editor.replaceRange(raw)` 写进去的仍是 Markdown 源文本，`![[...]]`、`<img>`、危险围栏会被 Obsidian 解析/执行。因此：
   - 不能把 `inertFallback: true` 的 `markdown` 原样写入；
   - 不能简单把超长内容“降级为纯文本”——需要源码级中性化（或拒绝/包进惰性围栏）。
3. **可选策略与权衡**（供最终契约收敛）：

   | 方案 | 行为 | 优点 | 缺点/风险 |
   | --- | --- | --- | --- |
   | A. 拒绝插入（推荐保底） | `raw.length > 上限` → 不调用 `replaceRange`，Notice 说明“内容过长（N 字符），未插入；可复制或分段插入” | 最简单、绝不原样落盘；无性能/解析风险 | 40k+ 长回复（长代码/报告）无法一键插入；需 UX 文案 |
   | B. 提高上限并完整中性化 | 插入专用入口接受更高硬上限（如 200,000），在 40k–200k 间照常净化；超过硬上限拒绝 | 覆盖常见长回复；语义一致 | 需先解决 `[a](` 二次复杂度（40k 已 1.6s；200k 约 ~40s `[推测]`），否则可被恶意/异常回复卡死 UI；包体/测试成本 |
   | C. 分块净化 | 按行/段落切块（保持围栏状态跨块）逐块调用 ≤40k 净化后拼接 | 不改变单块复杂度上限 | 需自己维护跨块围栏状态与块边界（代码围栏、行内代码/数学可跨行）；实现复杂、容易与主净化器状态不一致；病理 `[a](` 块仍慢 |
   | D. 惰性围栏包裹 | 把超长原文包进比内容中最大反引号/波浪线更长的 `text` 围栏，并先中性化 `<%` | 不丢内容、渲染为代码块（嵌入/图片/HTML 不执行） | 用户看到的是大代码块而非 Markdown；`<%`/`%%` 若被 Templater 按原文处理仍需额外处理；语义有损 |
   | E. 截断 | 只插入前 40k 字符 | 简单 | 丢失内容且可能在代码块/嵌入中间截断，风险高，不推荐 |

4. **建议**：默认采用 **A（超过硬上限拒绝）**；若产品要求支持长回复，采用 **B**，同时修复/记忆化 `rewriteImagesAndLinks` 的括号扫描二次路径（或在插入入口对总长度设硬上限并对病理输入早退）；无论哪种，**绝不允许 `inertFallback` 原文写入**。`inertFallback` 在插入返回值中应表达“未中性化、调用方不得写入”，而不是“已降级为安全纯文本”。`[推测]` 方案选择需主循环/threat-model/UX 收敛
   - 并行报告对照：85（威胁模型）与 87（包体预算）倾向 **fail-closed 拒绝插入 + Notice**（最省字节、最安全）；86（测试夹具）推荐 **惰性 `text` 围栏**（动态取 `max(3, 原文最长连续反引号数 + 1)`，保留内容、可单测，M6/V5 已按此设计）。两者都满足计划 AC#2“不得回退为原样写入”；若选惰性围栏，需注意原文中的 `<%` 若被 Templater 按原始文件扫描仍可能触发（见 §5.2），建议先做 `<%` 中性化。`[文档描述]` 85:289、86:127-134、87:135,151

5. **元数据注意**：若插入入口用 `out !== raw` 计算是否发生中性化，CRLF 归一化与围栏尾随空白会误报；且超长回退时 `changed` 为 false 但内容最危险。建议返回 `inertFallback`/`inertReason` 并由调用方先处理，再展示 Notice。

## 5. 行内代码/数学/Dataview 残余面

### 5.1 净化器行为（`[亲自验证]`）

- 行内代码 span（`:125-140`）：成对反引号（支持多反引号定界）之间的内容**逐字保留**，不转义 `<`、不处理 `![[...]]`、不处理图片/链接、不处理 `$=`/`<%=`。未闭合反引号不保护后续文本。反斜杠转义的反引号（`` \` ``）被误当定界符，导致后续文本被当代码保留（绕过，见 §3.3）。
- 数学 span（`:142-154`）：`$...$` 与 `$$...$$` **逐字保留**；`$$` 不要求前后空白/位置，可跨行/跨空行；`$` 只要求开定界符后不是空白，**不检查**闭定界符前空白、后接数字、是否跨行、是否货币语境。代码 span 优先于数学（`` `$x$` `` 是代码）。
- 因此：`` `$= dv.pages()` ``、`` `= this.file.name` ``、`` `<% tp.file.title %>` ``、`<%* ... %>`、`$...\href{...}...$`、`$$\require{html}\href{...}$$`、`$$<img src=x>$$`、`$$<script>...</script>$$` 均原样通过。

### 5.2 写入笔记后的风险（`[文档描述]` 04:60 + `[推测]`，需隔离库实测）

| 构造 | 侧栏渲染现状 | 写入笔记后的风险 | 建议 |
| --- | --- | --- | --- |
| `` `$= ...` ``（Dataview 内联 JS） | 保留；离屏 `MarkdownRenderer.render` 是否触发 Dataview postprocessor 未实测（04 §5） | **持久化**；阅读视图在 Dataview 开启 “Enable Inline JavaScript” 时执行 JS，可访问 `dv` API（读 Vault 页面、执行查询等） | 插入策略必须中性化：如内容匹配 `^\s*\$=` 的行内代码 span，转义开定界符或改写前缀，使其不再成为代码 span；侧栏可保持现状或同步加固 |
| `` `= ...` ``（Dataview 内联 DQL） | 保留 | 持久化；阅读视图执行 DQL 查询（读取 Vault 元数据） | 同上，匹配 `^\s*=` |
| `<% ... %>`、`<%* ... %>`（Templater） | 保留（纯文本/代码/数学/围栏/frontmatter 中均保留） | 持久化；用户之后以该笔记为模板、运行 “Replace templates in active file” 或触发新文件模板时执行 `tp` API（文件读写等）。Templater 是否处理代码块内标签未实测 | 插入策略把 `<%` 替换为 `&lt;%`（阅读视图仍显示 `<%`；Templater 原始文本不再匹配）；至少覆盖 prose/代码/frontmatter |
| 数学中的 `\href`/`\url`/`\require` | 保留 | 阅读视图由 MathJax 渲染；是否生成可点击链接、是否允许 `\require` 加载扩展未实测 | 插入策略阻断/转义这些命令（如 `\href`/`\url`/`\require`），或把含这些命令的数学 span 降级为代码/文本 |
| `$5 ... $10` 货币文本 | 原样（吞掉内部净化） | 若 Obsidian 不按数学解析，内部 `![[embed]]`/`<img>`/远程图片成为活跃 Markdown | 收紧 `$` 规则：闭 `$` 前非空白、后不接数字、行内不跨行（或按 Obsidian 实测规则对齐）；见 §7 |
| 围栏内 `$=`/`<%` | `dataviewjs`/`templater`/未知围栏已改 `text`；被动围栏（如 `md`）内保留 | 被动围栏渲染为代码块，Dataview 不处理；Templater 按原始文件触发时仍可能处理 | 插入策略对 `<%` 全局处理；被动围栏内容保持原样以不破坏代码示例 |
| `%% ... %%` 隐藏内容 | 保留 `%%`；内部嵌入/图片仍被净化 | 持久化隐藏文本；可隐藏 prompt injection/指令，之后作为上下文再次送入模型；同步/搜索可见 | 插入策略中性化 `%%`（如 `% %` 或转义），或明确接受该风险并在文档说明 |

### 5.3 结论

- 行内代码与数学“原样保留”对**渲染**是正确取舍（避免把代码/公式里的 `<`、`![[` 改坏；既有测试 `tests/markdown.test.ts:108-109` 锁定 `` `<img src=x>` `` 与 `$$a < b$$` 不变）。
- 对**写入笔记**则不够：插入中性化需要独立的“保留区例外策略”（Dataview 内联、Templater、数学危险命令、`%%`），并且必须收紧 `$` 数学定界规则以消除“货币文本吞掉净化”的绕过。这些策略应只在插入入口生效（或通过选项开启），以免破坏侧栏既有输出与测试。

## 6. 可复用性评估（收益 / 损失 / 风险）

### 6.1 正常回复插入时的可见变化（复用 `sanitizeUntrustedMarkdown` 原样）

| 正常回复内容 | 复用后写入笔记的文本 | 用户可见影响 | 评价 |
| --- | --- | --- | --- |
| 普通正文/标题/列表/强调/引用/表格/标签/高亮/块 ID | 逐字节不变 | 无 | 符合预期 |
| ` ```ts ` 代码块（小写、无属性） | 逐字节不变 | 正常渲染高亮 | 符合预期 |
| ` ```ts title="x" ` 或 ` ```TS ` | 开围栏变 `text` | 高亮丢失；代码仍可读 | 有损，可接受/可改进 |
| ` ```mermaid ` 图 | 变 `text` 代码块 | 图不渲染，显示源码 | 计划 AC 明确将 mermaid 列为需中性化；有损但可接受 |
| `![alt](https://example.com/x.png)` 图片 | `alt (blocked image)` | 图片消失 | 与“阻断远程像素/图片”一致；需文档说明 |
| `[![badge](img)](https://...)` 徽章 | **原样不变（现状绕过）** | 远程图片会加载 | 必须先修复（见 §7） |
| `[[Note]]` / `[[Note\|alias]]` 内部 wikilink | 逐字节不变 | 正常成为内部链接 | 保留（符合知识工作流） |
| `[x](https://example.com)` 普通 https 链接 | 逐字节不变 | 正常 | 符合预期 |
| `[x](https://example.com "title")` | 标题被去掉 | 悬浮提示丢失 | 轻微有损 |
| 行内代码 `` `const x = 1` `` | 逐字节不变 | 正常 | 符合预期（但 `$=`/`<%` 需插入策略例外） |
| 数学 `$a+b$` / `$$a < b$$` | 逐字节不变 | 正常 | 符合预期（但 `\href`/`\url` 与 `$` 启发式需处理） |
| 脚注 `text[^1]\n\n[^1]: note` | 定义被改为 `(^1: blocked link reference)` | 脚注失效，出现怪异文本 | **现有 bug**，建议共享修复（跳过 `[^...]` 标签） |
| `<details>`、`<kbd>`、`<br>`、`<https://...>` | 标签/尖括号被转义为可见文本 | 折叠块/按键样式/换行/自动链接失效 | 安全取舍；有损 |
| `%% hidden %%` Obsidian 注释 | 逐字节不变 | 隐藏内容落盘 | 安全策略需决定是否中性化 |
| `---\ntitle: x\n---`（回复开头） | 逐字节不变 | 若光标在笔记第 0 行，可能形成/破坏 Properties | 需位置感知或前导 `---` 处理 |
| 普通文本 `本周完成交互优化`、`建议拆分模块\n\n- 第一点` | 逐字节不变 | 无 | 满足既有测试 `tests/sidebar-view.test.ts:2620,2637,3278` |

### 6.2 收益

- `sanitizeUntrustedMarkdown` 已是纯函数、同步、无 DOM 依赖、已导出（`markdown.ts:168`），可直接在 `ObsidianT3CodeView` 两条插入路径调用，无需新依赖。
- 覆盖了计划 AC#2 的大部分构造：`![[...]]`（含别名/转义/多行）、内联/多行/引用式图片、反斜杠转义图片、非被动/危险/未知围栏（含引用块/列表嵌套）、原始 HTML 标签、`javascript:`/`file:`/`obsidian:`/`data:`/相对协议链接、不安全引用定义。
- 被动语言列表、链接白名单、占位文案已与侧栏预览一致，用户“预览看到的”与“落盘得到的”在大多数构造上一致（历史回复预览走 `renderSafeMarkdown`，`ObsidianT3CodeView.ts:1166`）。

### 6.3 风险与缺口（复用前必须处理或明确接受）

按对“写入笔记”的影响排序：

1. **`$` 数学启发式吞掉净化（高）**：`$5 ... $10` 等普通货币/符号文本使中间 `![[...]]`/`<img>`/`![...]()` 全部跳过净化；笔记中若未被解析为数学则直接成为嵌入/远程图片/HTML。侧栏也受影响（嵌入不被 `hardenRenderedMarkdown` 删除）。
2. **图片/链接嵌套与跨 span 绕过（高）**：`[![alt](url)](https://...)`、`[x ![alt](url) y](https://...)`、`` ![`code`](url) ``、`` [`a`](javascript:...) ``、`[$x$](javascript:...)`、`![alt](https://remote/`x`.png)` 均原样通过。
3. **方括号标签绕过（高）**：`[a [b] c](javascript:alert(1))`、`[a \] b](javascript:alert(1))` 原样通过；`![a [b]](javascript:alert(1))` 生成 `javascript:` 链接。侧栏靠 `hardenRenderedMarkdown` 清 href 掩盖了该问题，笔记无兜底。
4. **转义反引号绕过（高）**：`` \`![[Secret]]\` ``、`` \`<img src=x>\` `` 原样通过。
5. **围栏容器前缀差异（高，`[推测]` 渲染）**：`> ```ts\n![[Secret]]\n> ````、`- ```ts\n![[Secret]]\n  ```` 原样通过；CommonMark 下内容行可能脱离容器成为顶层 Markdown。
6. **引用定义容器/多行缺口（中高）**：`> [r]: javascript:...`、`- [r]: javascript:...`、`[r]:\n  javascript:...` 原样通过；笔记中可能仍定义危险引用。
7. **任务列表围栏未识别（中，`[推测]` 渲染）**：`- [ ] ```dataviewjs` 未被围栏正则匹配，原样通过；Obsidian 是否按任务项内围栏解析需实测。
8. **持久化插件面（中高）**：`` `$= ...` ``/`` `= ...` ``（Dataview）、`<% ... %>`（Templater）、数学 `\href`/`\url`/`\require`、`%%` 隐藏文本均原样落盘。
9. **>40k 原样回退（高）**：见 §4。
10. **误伤/有损（中低）**：脚注定义被毁、`<details>`/`<kbd>`/`<br>`/自动链接被转义、链接标题/尖括号被处理、`mermaid`/带属性围栏降级、`![a [b]](url)` 输出畸形。
11. **性能（中）**：`[a](` 重复 10k 次 1.6s（40k 输入）；流式渲染与长插入均可能卡顿。
12. **元数据缺失（中）**：无 `changed`/计数；字符串比较会被 CRLF/空白归一化污染。

### 6.4 三种实现路线与复杂度估算

| 路线 | 做法 | 估算工作量 | 包体影响（余量 6,795 B / 2.30%，计划 `:18`） | 优点 | 缺点 |
| --- | --- | --- | --- | --- | --- |
| 1. 原样复用 | 视图两处直接 `const { markdown, inertFallback } = sanitizeUntrustedMarkdown(text)`；>40k 自行处理；`changed = markdown !== text` | 视图 ~15–25 行 + 测试 | 几乎 0（仅导入与调用） | 最快；与侧栏一致 | 继承 §6.3 全部缺口；无计数；>40k 需另写；`$`/嵌套图片等绕过直接落盘 |
| 2. 共享核心 + 选项/新导出（推荐） | 把 `rewriteImagesAndLinks`/`sanitizeProseBlock` 加内部统计回调与策略选项；新增 `neutralizeUntrustedMarkdownForInsert(raw, opts)`（或 `sanitizeMarkdownForInsertion`），默认侧栏路径输出不变；修复 §6.3 的共享缺口（数学定界、嵌套图片/链接、转义反引号、引用定义容器/脚注、围栏容器前缀）并加测试 | 核心 ~80–160 行改动 + 视图 ~20 行 + 测试 20–30 向量 | 87 报告内存探针：`markdown.ts` 约 40 行包装 +502 B（B1）、约 90 行 +1,088 B（B2）、140 行外推约 +1.7–2.2 KB；视图 helper +308 B；总增量约 **+0.8–2.5 KB**（Option A 纯复用仅 +344 B）。87 建议目标 ≤2 KB、硬上限 ≤3 KB | 一套规则两处受益；元数据/计数集中；测试可复用；预览与落盘一致 | 触碰共享函数有回归风险（需严格守住既有 9 个 markdown 测试与 3 个 sidebar 插入断言）；包体需盯紧 |
| 3. 独立插入中性化器 | 新模块/新函数，独立策略（保留/改写规则与侧栏不同），仅复用导出的小工具或复制常量 | 新 ~150–300 行 + 测试 | 87 估算：复制现有净化规则约 +2.5–3.5 KB；独立重写约 +2–4 KB，会显著吞噬 6,795 B 余量 | 侧栏零风险；策略可更严（Dataview/Templater/`%%`/数学命令） | 两套实现易漂移；包体压力最大；需导出/共享常量避免重复 |

**建议**：采用路线 2 的“轻量版”——保持 `sanitizeUntrustedMarkdown` 签名与返回形状不变（满足 `tests/markdown.test.ts:128` 的精确 `toEqual`），新增独立导出的插入函数返回 `{ text, changed, neutralizedCount, inertFallback, stats? }`（与 86 报告建议的 `sanitizeMarkdownForInsertion` 对齐；`stats` 可选，包体紧时省略）；共享内部核心并修复上述高优先级缺口（修复只改变此前“未改写”的输入，不改变既有断言输入）；插入专属策略（Dataview/Templater/`%%`/数学命令/`---`/超长）只在插入入口启用。若包体超限，再退回把共享缺口修复最小化、把插入专属处理做成一个小后处理函数。`[文档描述]` 87:112-116,143-154、86:110-136

## 7. 建议契约（函数名 / 返回形状 / 策略）

### 7.1 函数与返回形状（建议）

```ts
// 现有导出保持签名与行为不变（侧栏渲染路径 + tests/markdown.test.ts:128 精确断言）
export function sanitizeUntrustedMarkdown(raw: string): { markdown: string; inertFallback: boolean };

export interface InsertNeutralizationStats {
  embeds: number;        // ![[...]]（含转义/别名/多行/容器内）
  images: number;        // 内联/引用式/嵌套/跨 span 图片
  links: number;         // 不安全内联链接（含嵌套/转义标签）
  referenceDefinitions: number; // 不安全引用定义（含容器/多行；不含脚注）
  fences: number;        // 危险/未知/非被动围栏改写
  html: number;          // 原始 HTML 标签/注释转义事件（按标签或按行，需在契约固定）
  obsidianComments: number; // %% 中性化（若启用）
  templater: number;     // <% 中性化
  inlineDataview: number; // `$=` / `=` 内联代码中性化
  math: number;          // 数学内危险命令/数学定界修复导致的中性化
  frontmatter: number;   // 前导 --- 中性化（若启用）
}

export interface NeutralizedInsertion {
  text: string;                 // 可直接传给 editor.replaceRange 的文本
  changed: boolean;             // text !== raw（含归一化；用于预览/调试，不直接当 Notice 计数）
  neutralizedCount: number;     // 语义中性化事件总数（= stats 各字段之和，超长回退不计入）
  stats: InsertNeutralizationStats;
  inertFallback: boolean;       // true = 未中性化/不可写入（超长或拒绝），调用方不得写入 text
  inertReason?: 'oversize' | 'refused';
}

export function neutralizeUntrustedMarkdownForInsert(
  raw: string,
  options?: { maxChars?: number; hardMaxChars?: number },
): NeutralizedInsertion;
```

- 备选命名：`sanitizeMarkdownForInsertion`（86 报告建议名）、`prepareReplyForInsertion`。无论名称如何，**不要改变 `sanitizeUntrustedMarkdown` 的返回对象形状**；若必须共享统计，可加内部 `collectStats` 回调参数并让旧函数仍只返回两字段（避免 `tests/markdown.test.ts:128` 的 `toEqual` 失败）。若包体吃紧，可把返回形状缩减为 86 报告的四字段 `{ text, changed, neutralizedCount, inertFallback }`，省略 `stats`/`inertReason`（测试仍可锁定计数语义）。`[文档描述]` 86:110-125、87:115,152
- 计数语义需在契约固定（回应 88 报告开放问题 1）：
  - 每个构造被改写/转义一次计 1；围栏改写计 1（不按行计）；HTML 建议按“被转义的 `<` 数”或按“含标签的行”择一，测试锁定；
  - CRLF→LF、围栏信息串去空白、安全链接标题剥离等**非安全归一化不计入 `neutralizedCount`**（但 `changed` 可为 true）；
  - 超长/拒绝不计入，走 `inertFallback`/`inertReason` 单独提示；
  - `stats` 仅用于测试/调试/可选分类文案，Notice 可只用 `neutralizedCount`。

### 7.2 必须中性化（插入策略）

1. `![[...]]` 嵌入全部形态（含 `\|alias`、`#heading`、大小/尺寸、未闭合、反斜杠转义、`!![[`、链接标签/`%%`/frontmatter 内、容器内）。
2. 所有图片：内联/引用式/多行/尖括号/反斜杠转义，以及**嵌套在链接标签内**、**被行内代码/数学 span 切开**、**alt 含方括号**的图片；默认全部阻断（含安全 https）；`[![badge](img)](link)` 必须先阻断图片。
3. 危险/未知/非被动语言围栏（`dataviewjs`、`dataview`、`templater`、`mermaid`、`svg`、`math`、`console`、`shell-session`、大写/带属性等）→ 改写为 `text`；被动语言按 `PASSIVE_CODE_LANGUAGES` 保留；修复任务列表/容器前缀围栏识别；未闭合围栏在插入时建议自动补闭合围栏（防止吞掉笔记后续正文）或至少中性化其危险内容（`[推测]` 需确认 Obsidian 行为）。
4. 原始 HTML 标签/注释 → 转义 `<`（含 `<%` 之外的 `<` 规则）；`<details>` 等按现有策略降级。
5. 不安全链接协议（`javascript:`/`file:`/`obsidian:`/`data:`/相对/`//`/`tel:`/`ftp:`/控制字符/实体混淆）→ 阻断；修复嵌套方括号标签、转义方括号标签、跨代码/数学 span 标签、引用定义容器/多行。
6. 不安全引用定义；**修复脚注 `[^...]:` 不当作引用定义**（脚注体仍按 prose 净化嵌入/图片/链接）。
7. `%%...%%`：建议中性化（如 `%%` → `% %` 或 `\%\%`，需确认 Obsidian 渲染），防止隐藏内容持久化；至少隐藏 `<%`/`%%` 内指令。
8. Templater `<% ... %>`/`<%* ... %>`：`<%` → `&lt;%`（prose、代码 span、围栏、frontmatter 全覆盖）。
9. Dataview 内联 `` `$= ...` `` 与 `` `= ...` ``：在行内代码 span 内识别并中性化（如转义开定界符或插入转义，使 Dataview 不再识别为内联查询），覆盖引用块/列表内。
10. 数学：收紧行内 `$` 规则（闭 `$` 前非空白、后不接数字、不跨行；与 Obsidian 实测规则对齐），避免货币文本吞掉净化；`$$` 跨行保留但要求成对；阻断/转义数学内 `\href`/`\url`/`\require`（需隔离库验证 MathJax 行为）。
11. 前导 `---`（frontmatter 定界）：当插入块以 `---` 行开头且光标位于第 0 行或 frontmatter 内时转义/中性化，避免注入/破坏 Properties；正文中 `---` 可保留。
12. 超长：`> hardMaxChars` 返回 `inertFallback: true`（拒绝）或按 §4 选定方案；绝不原样写入。

### 7.3 可保留（建议）

- 普通 Markdown：正文、标题、列表、强调、引用、表格、标签、高亮、块 ID、callout `> [!warning]`。
- 普通 wikilink `[[Note]]`、`[[Note|alias]]`、`[[Note#H|a]]`（不是嵌入；保留内部链接价值）。`[推测]` 风险：模型可生成指向任意笔记的链接，但只是导航/图谱边，不内嵌内容；如产品不接受可在后续加开关。
- 安全链接 `[label](https://...)`、`[label](mailto:...)`（可保留标题/尖括号形式以减少有损；至少保持现有输出）。
- 被动语言小写代码围栏（可考虑大小写不敏感与忽略属性串以减少有损；需测试锁定）。
- 行内代码（除 Dataview `$=`/`=` 与 `<%` 外）、普通数学 `$...$`/`$$...$$`（除危险命令与定界走私外）、脚注（修复后）。
- 普通 `a < b`、`x <3`、`1<2` 等非标签 `<`。

### 7.4 Notice 与调用点

- 两条路径（`ObsidianT3CodeView.ts:1207`、`:4884`）统一调用同一插入中性化函数；`neutralizedCount > 0` 时使用带处数文案（88 报告建议）：
  - 整条回复：`已插入当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
  - 历史回复：`已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
- `neutralizedCount === 0` 时保持既有文案逐字不变（`已插入当前光标处（Ctrl+Z 可撤销）。` / `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`），满足既有测试 `toContain('已插入历史回复')`（`tests/sidebar-view.test.ts:2624`）。
- `inertFallback: true`（超长/拒绝）时**不调用 `replaceRange`**，给出明确 Notice（如 `回复过长（N 字符），未插入以避免写入未净化内容；可复制后分段插入。`），不关闭历史面板或按 UX 决定。
- 保留 `editor.replaceRange` 以维持 Ctrl+Z；保留历史面板目标切换校验（`:1201-1206`）与无笔记错误（`:4883`）。
- 可选：历史回复预览改为渲染“将写入的文本”（或在中性化发生时预览同文），消除预览/落盘差异（81 报告 §6.3 建议）。

### 7.5 既有测试约束（共享函数不可回归）

- `tests/markdown.test.ts:128`：`toEqual({ markdown: huge, inertFallback: true })` → 旧函数返回对象不得新增字段（除非同步改测试；建议不改）。
- `tests/markdown.test.ts:94-112`：断言 `(blocked embed: Private.md)`、`img (blocked image)`、`ref (blocked image)`、`[ok](https://example.com)`、`[wrapped](https://example.com/x)`、`bad (blocked link)`、`link (blocked link)`、`ctrl (blocked link)`、`obs (blocked link)`、`&lt;script>alert(1)&lt;/script>`、`$$a < b$$`、`` `<img src=x>` ``、```` ```text\n\nawait dv.io.load("Private.md") ````、`~~~text`、```` ```ts ````。
- `tests/markdown.test.ts:115-128`：空围栏精确输出、` ```js`notfence ` 非围栏、`[wiki](https://en.wikipedia.org/wiki/A_(b))` 与 `[unbalanced](http://x` 保留、40,001 字符回退形状。
- `tests/markdown.test.ts:187-209`：反斜杠转义图片/嵌入、多行图片、快捷引用图片、`> ```text`、`- ```text`、不含 `dataviewjs`/`templater`/`obsidian://`/`![track]`/`![[VaultNote]]`/`![multi`/`![shortcut]`。
- `tests/markdown.test.ts:245-268`：流式未闭合围栏/粗体/行内代码不抛错、`inertFallback:false`、`renderSafeMarkdown` 返回 true 且不加 `t3c-msg-plain`。
- `tests/markdown.test.ts:167-185`：超长 `renderSafeMarkdown` 加 `t3c-msg-plain`；`MarkdownRenderer.render` reject 时纯文本兜底。
- `tests/sidebar-view.test.ts:2620,2637,3278`：安全纯文本原样写入；`:2624` Notice 含 `已插入历史回复`；`:2819` 目标切换取消；`:979-984` 无笔记错误。
- 若在共享核心修复 §6.3 缺口：所有既有断言输入均不应改变输出；为每个修复新增“此前不变、现在被中性化”的测试，先红后绿。

## 8. 测试向量建议

> 建议在 `tests/markdown.test.ts` 新增 `neutralizeUntrustedMarkdownForInsert` 纯函数测试（或 `sanitizeUntrustedMarkdown` 的共享修复测试），并在 `tests/sidebar-view.test.ts` 两条插入路径各加端到端用例。以下标 `现状` 的是当前实跑输出；标 `期望` 的是建议修复后的插入输出。

### 8.1 纯函数：安全保留（应逐字节不变、`neutralizedCount === 0`）

- `'# 标题\n\n- 项 1\n- **粗体** *斜体*'`
- `'见 [[Note]] 与 [[Note|别名]] 与 [[Note#标题|别名]]'`
- `'[官网](https://example.com/a?b=1&c=2) 和 [邮件](mailto:a@b.com)'`
- ```` '```ts\nconst x = 1;\n```' ````
- `'行内 `const x = 1` 与数学 $a+b$、$$a < b$$'`
- `'> [!warning] 注意\n> 正文'`
- `'a < b 且 x <3 且 1<2'`
- `'text[^1]\n\n[^1]: 脚注内容'`（期望修复后保留；现状会被毁，见 8.3）
- `'本周完成交互优化'`、`'建议拆分模块\n\n- 第一点'`、`'第一段\n\n第二段'`（sidebar 既有断言）
- 空串、纯空白

### 8.2 纯函数：必须中性化（`neutralizedCount > 0`、输出不含活跃构造）

| 向量 | 现状 | 期望（修复后） |
| --- | --- | --- |
| `![[Note]]` / `![[Note\|alias]]` / `![[Note#H\|a]]` | `(blocked embed: ...)` | 保持 |
| `\![[Note]]` / `\\![[Note]]` / `!![[Note]]` / `![[Note` | 已阻断 | 保持 |
| `![alt](https://remote/x.png)` / `![](data:...)` / `![alt](attachments/x.png)` | `alt (blocked image)` | 保持 |
| `\![alt](url)` / `![alt][ref]` / `![ref]` / `![ref][]` | 已阻断 | 保持 |
| `[![alt](https://remote/x.png)](https://example.com)` | **不变（绕过）** | 图片被阻断；不得保留 `![alt](...)` |
| `[x ![alt](https://remote/x.png) y](https://example.com)` | **不变（绕过）** | 图片被阻断 |
| `` ![`code`](https://remote/x.png) `` / `![$x$](https://remote/x.png)` / `` ![alt](https://remote/`x`.png) `` | **不变（绕过）** | 图片被阻断 |
| `![a [b]](javascript:alert(1))` | `a [b (blocked image)](javascript:alert(1))` | 不含 `javascript:`，不留链接 |
| `![a ![b](https://evil.example/p.png)](https://evil2.example/q.png)` | `a ![b (blocked image)](https://evil2.example/q.png)` | 不含 `![b]` 活跃图片，不留指向 `evil2` 的图片 |
| `![a\]b](https://evil.example/p.png)` | `a\ (blocked image)b](https://evil.example/p.png)` | 整段阻断，不残留 URL/畸形标签 |
| `![alt](https://evil.example/p.png "a(b")` | **原样不变（绕过）** | 图片被阻断 |
| `[a [b] c](javascript:alert(1))` / `[a \] b](javascript:alert(1))` | **不变（绕过）** | 不含 `javascript:` |
| `[x](javascript:alert(1) "a(b")` / `[x](javascript:alert\(1)` / `\\[x](javascript:alert(1))` | **不变（绕过）** | 不含 `javascript:` |
| `` [`a`](javascript:alert(1)) `` / `[$x$](javascript:alert(1))` | **不变（绕过）** | 不含 `javascript:` |
| `[bad](javascript:alert(1))` / `file:` / `obsidian:` / `data:` / `Note.md` / `#h` / `//host/x` | `bad (blocked link)` | 保持 |
| `> [r]: javascript:alert(1)` / `- [r]: javascript:alert(1)` / `[r]:\n  javascript:alert(1)` | **不变（绕过）** | 定义被阻断 |
| `text[^1]\n\n[^1]: just a note` | `(^1: blocked link reference)` | **保留脚注**，不当作引用定义 |
| `text[^1]\n\n[^1]: ![[Secret]]` | 整条被毁 | 保留脚注文本、仅嵌入被阻断 |
| ` ```dataviewjs\nx\n``` ` / `dataview` / `templater` / `mermaid` / `foobar` / `TS` / `ts title="x"` | 开围栏 `text` | 保持（是否保留 `ts` 高亮可按策略） |
| `> ```dataviewjs\n> x\n> ``` ` / `- ```templater\n  x\n  ``` ` / `1. ```dataviewjs\n   x\n   ``` ` | 开围栏 `text` | 保持 |
| `- [ ] ```dataviewjs\n  x\n  ``` ` | **不变（未识别）** | 需实测 Obsidian 后决定；若可执行则改写 |
| `- - ```dataviewjs\n    x\n    ``` ` / `> - > ```dataviewjs` / `- > ```dataviewjs` / `[^1]: ```dataviewjs` / 仅 `\r` 换行的围栏 | **不变（围栏漏检）** | 改写为 `text`；切行支持 `\r` |
| `> ```ts\n![[Secret]]\n> ``` ` / `- ```ts\n![[Secret]]\n  ``` ` / `> ```ts\n> a\n![[Secret]]\n> ``` ` | **不变（容器差异）** | 内容行按 prose 中性化（嵌入被阻断） |
| ` ```ts\n![[Secret]] <img src=x> ![a](https://remote/x.png)\n `（未闭合） | 不变 | 自动补闭合围栏或中性化内部；不得吞掉后续笔记 |
| `` \`![[Secret]]\` `` / `` \`<img src=x>\` `` | **不变（绕过）** | 嵌入/HTML 被中性化 |
| `I paid $5 for ![[Secret]] and $10` / `price $5 ![alt](https://remote/x.png) $10` / `cost $5 <img src=x> $10` / `$5 ![[Secret]] $ 10` | **不变（绕过）** | 嵌入/图片/HTML 被中性化；正常数学 `$a$`/`$$a < b$$` 仍保留 |
| `$\href{javascript:alert(1)}{x}$` / `$\url{...}$` / `$$\require{html}\href{...}$$` / `\(\href{...}{x}\)` | 不变 | 危险命令被中性化（插入策略；`\(...\)` 也需覆盖） |
| `$![[Secret]]$` / `$<img src=x onerror=alert(1)>$` / `$$x = \text{<script>alert(1)</script>}$$` | 不变 | 数学内通常不解析为嵌入/HTML（`[推测]`）；按策略决定是否在数学内阻断 `![[`/`<` |
| `` `$= dv.pages()` `` / `` `= this.file.name` `` | 不变 | 插入策略中性化（Dataview 不再识别） |
| `<% tp.file.title %>` / `<%* await tp.file.read() %>` | 不变 | 插入策略 `&lt;%` 中性化 |
| `%% ![[Note]] %%` | `%% (blocked embed: Note) %%` | 嵌入已阻断；`%%` 是否中性化按策略 |
| `---\nrelated: "![[Note]]"\n---` | 嵌入被阻断 | 保持（若在笔记第 0 行插入，前导 `---` 需处理） |

### 8.3 纯函数：超长、边界与元数据

- 恰好 `MAX_RICH_MARKDOWN_CHARS`（40,000）字符：正常净化、`inertFallback:false`。
- `MAX_RICH_MARKDOWN_CHARS + 1`（40,001）字符：侧栏旧函数 `{ markdown: raw, inertFallback: true }`；插入函数 `inertFallback:true` 且调用方不写入（或按最终方案返回安全文本）。
- 超长且含 `![[Secret]]`/`<script>`：插入不得原样输出（若拒绝，`text` 不写入；若惰性围栏，输出中不得有活跃嵌入）。
- CRLF 普通文本：`changed` 可 true（归一化），但 `neutralizedCount === 0`。
- 围栏尾随空格 ` ```ts \n`：同上，`neutralizedCount === 0`（或按契约明确是否计入）。
- 计数向量：`![[A]] ![b](https://x/y.png) [c](javascript:1) <script> ```dataviewjs\nx\n``` ` → `stats` 各为 1，`neutralizedCount === 5`（按固定语义）。
- 性能回归：`'[a]('.repeat(10000)` 应在可接受时间（如 <100 ms）内完成，或插入入口有硬上限早退；避免 1.6s 卡顿。
- 幂等性：`neutralizeUntrustedMarkdownForInsert(out.text)` 应 `neutralizedCount === 0` 且 `text` 不再变化（除归一化外）。

### 8.4 视图路径（`tests/sidebar-view.test.ts`）

- 整条回复（`:3276` 同路径）含 `![[Secret]]`、`![x](https://evil/p.png)`、` ```dataviewjs `、`<script>`、`[x](javascript:alert(1))`、`[![a](https://evil/p.png)](https://e.com)`、`` `$= dv.pages()` ``、`<% tp.file.title %>`、`$5 ![[Secret]] $10`：断言 `replaceRange` 收到中性化文本、Notice 含 `已插入当前光标处` 且含处数/说明（按最终文案），且原文危险串不出现（如 `![[Secret]]`、`javascript:`、`dataviewjs`、`<script`、`$=`、`<%`）。
- 历史回复面板（`:2580` 同路径）含危险构造：`replaceRange` 收到中性化文本；Notice 含 `已插入历史回复`；目标切换仍取消且 Notice 含 `目标笔记已切换`。
- 安全纯文本回复：`replaceRange` 逐字收到原文（既有断言 `:2620,2637,3278` 保持通过）。
- >40k 回复：按最终契约断言不原样写入（不调用 `replaceRange` 或写入安全文本）与 Notice。
- 撤销：仍通过 `editor.replaceRange` 写入（不直接改文件），确保 Ctrl+Z 可用。

## 9. 开放问题

1. **Obsidian 行内 `$` 数学的精确规则**：`$5 ... $10`、`$5 ... $ 10`、跨行 `$`、闭 `$` 后接数字等是否被 Obsidian 当数学？需在隔离测试库实测，决定净化器收紧程度（过严会误伤 `$5 < 6$` 等公式，过松则绕过）。
2. **Obsidian/CommonMark 对容器围栏的解析**：`> ```ts\n![[Secret]]\n> ````、`- ```ts\n![[Secret]]\n  ```` 是否让 `![[Secret]]` 脱离围栏成为活跃 Markdown？需隔离库实测；`- [ ] ```dataviewjs` 是否被解析为任务项内围栏并触发 Dataview？
3. **Dataview 内联 JS/DQL**：`$=`/`=` 的识别是否 trim 前导空白、是否支持多反引号 span、是否只在阅读视图/实时预览执行；侧栏离屏 `MarkdownRenderer.render` 是否触发（04 §5 未验证）。需隔离库启用 Dataview 实测。
4. **Templater 触发范围**：`<%%>` 在代码块/行内代码/frontmatter 中是否执行；“Replace templates in active file”/新文件触发/文件夹模板分别何时执行；`&lt;%` 是否彻底阻止且阅读视图显示可接受。
5. **MathJax `\href`/`\url`/`\require`**：Obsidian 是否渲染可点击链接、是否允许 `\require` 加载扩展/外部资源；是否需要把含这些命令的数学整体降级。
6. **`hardenRenderedMarkdown` 移除所有非 `.copy-code-button` 下 `<svg>`（`markdown.ts:231`）**：是否会把侧栏 MathJax 的 SVG 输出一并移除（未实测）；虽不影响笔记插入，但属共享函数风险。
7. **>40k 产品策略**：拒绝插入 vs 提高上限（含修复二次扫描）vs 惰性围栏；Notice 文案与 README/CHANGELOG 表述需与 88 报告对齐。
8. **`%%` 与 `[[wikilink]]` 策略**：`%%` 隐藏内容是否必须中性化（持久化 prompt injection）；普通 `[[wikilink]]` 是否无条件保留（推荐保留）。
9. **`---` frontmatter 位置风险**：是否只在光标位于第 0 行/现有 frontmatter 内时处理，还是对插入块开头 `---` 一律转义；需 UX/编辑器行为确认。
10. **计数语义与包体**：`stats` 各字段计数口径（HTML 按标签/行；围栏按次）；新增代码能否控制在 `main.js` 余量 6,795 B 内（计划 `:18`），是否需要裁剪 `stats` 仅保留 `neutralizedCount`。
11. **是否修复共享核心的既有缺口**：嵌套图片/链接、`$` 数学、转义反引号、脚注、引用定义容器/多行、围栏容器前缀——修共享核心可同时加固侧栏（且侧栏 DOM 兜底不再掩盖问题），但触碰共享函数需新增回归测试；是否只做插入专用以降低侧栏风险，需主循环决策。
12. **预览一致性**：历史回复预览当前走 `renderSafeMarkdown`（`ObsidianT3CodeView.ts:1166`），插入走新中性化器；若两者输出不同（如插入额外处理 Dataview/Templater/数学命令），预览是否同步改为渲染插入文本？
13. **`![a [b]](url)` 等畸形输出**：应改为彻底阻断图片（不留 `[b (blocked image)](url)` 链接），需在契约中确认期望输出。

## 10. 证据索引（关键行）

- 净化器：`src/ui/markdown.ts:4`（40k）、`:6-14`（被动语言）、`:16-18`（协议白名单/DOM 危险标签）、`:20-22`（`escapeHtmlLeading`）、`:24-39`（URL 归一化与安全判定）、`:41-116`（嵌入/图片/链接/引用定义）、`:118-160`（行内代码/数学保留）、`:168-220`（`sanitizeUntrustedMarkdown` 主流程）、`:223-253`（`hardenRenderedMarkdown`）、`:259-296`（`renderSafeMarkdown`）。
- 测试：`tests/markdown.test.ts:77-270`（尤其 `:94-112,115-129,187-243,245-269`）；`tests/sidebar-view.test.ts:979-984,2580-2659,2783-2821,3243-3280`；`tests/__mocks__/obsidian.ts:99-120`（`MarkdownRenderer` mock 只做标题/段落）。
- 插入路径与预览：`src/ui/ObsidianT3CodeView.ts:1155-1179`（预览 `renderSafeMarkdown`）、`:1197-1211`（历史回复 `replaceRange` 原文）、`:4858-4867`（`assistantBlockText`）、`:4869-4888`（整条回复插入原文）、`:5078`（侧栏渲染）；`src/ui/history-replies.ts:37-68`；`src/editing/apply.ts:139-168`（审批后的编辑提案路径，非本轮目标）。
- 计划与报告：`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md:9-18`（验收标准与包体余量）；`docs/autonomous-dev/research/2026-12-20/04-security-privacy-audit.md:17,31,60`（R1/SEC-1、残余面）；`docs/autonomous-dev/research/2026-12-20/81-r10-insertion-paths.md`（路径枚举）；`docs/autonomous-dev/research/2026-12-20/88-r10-ux-copy-docs.md:121-127,264-284`（Notice 文案与开放问题）。
- 本轮实跑：以 `esbuild.transformSync` + `vm` 加载 `src/ui/markdown.ts` 真实源码，对 §3 表格所列向量逐一执行；性能探针结果见 §3.3 末三行。

### 10.1 与并行 Wave A 报告的交叉核对

- **85（威胁模型）**：向量矩阵更细（嵌套图片 alt、title 未配对 `(`、偶数反斜杠链接、转义 `]`、嵌套容器围栏、脚注同行围栏、`\r` 换行、`$![[...]]$`、`\(\href{...}\)` 等）；本轮已复跑确认并补入 §3/§8。85 建议的超长策略为 fail-closed 拒绝或惰性围栏；本报告 §4 两种都列出并给出建议。
- **86（测试夹具）**：建议新函数名 `sanitizeMarkdownForInsertion`、返回 `{ text, changed, neutralizedCount, inertFallback }`，超长推荐惰性 `text` 围栏（动态围栏长度）；本报告 §7.1 已对齐命名并注明 `stats` 可选。86 的既有测试约束分析与本报告 §7.5 一致（`tests/markdown.test.ts:128` 精确 `toEqual`、良性插入逐字不变）。
- **87（包体预算）**：基线 `main.js` 288,117 B、余量 6,795 B（2.30%）；内存探针 Option A +344 B、Option B1 +810 B、B2 +1,396 B、Option C +373 B；本报告 §6.4 已引用其数值。87 §4.3 称 `escapeHtmlLeading` 不匹配 `<!--` 属误判：`:21` 的 lookahead 第二字符类 `[a-zA-Z!]` 含 `!`，实跑 `<!-- hidden -->` → `&lt;!-- hidden -->`（见 §3.2），实现时无需再为 HTML 注释单写规则（除非要改成删除/隐藏而非转义）。
- **88（UX/文案）**：Notice 文案与计数语义建议一致（§7.4）；88 开放问题 1（计数语义）由本报告 §7.1 给出建议口径，最终以计划「最终实现契约」为准。
