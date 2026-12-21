# 迭代 10 实施计划 — 插入回复/历史回复写笔记前的净化边界（BL-007 / SEC-1）

- 日期：2026-12-20（第 1 天，迭代 10）
- 依据：迭代 1 安全审计报告 `research/2026-12-20/04-security-privacy-audit.md` R1（Medium，SEC-1）：`src/ui/ObsidianT3CodeView.ts:4881-4887`（「插入整条回复到当前光标处」）与 `:1197-1211`（历史回复面板 `target.editor.replaceRange(item.text, ...)`）把不可信模型输出/历史回复**原样**写入真实笔记，绕过 `src/ui/markdown.ts` 的全部净化（`![[embed]]`、远程图片、危险代码围栏 `dataviewjs`/`templater`、原始 HTML、危险协议链接等）。用户点击一次「插入」即可；注入的 Vault 内容诱导模型输出恶意 Markdown，随后在阅读视图/同步/导出时触发远程像素、内嵌笔记泄露、插件后处理器执行或持久化 prompt injection。
- 选型说明：迭代 9 已确认 BL-006 Plan 模式需拆分（上游计划卡协议）；当前 Active 最高为 BL-012（19.00，标题祖先链）、BL-014（18.00）、BL-007（18.00）。BL-007 属安全边界类（报告 04 明确“R1/R2 属安全边界类，建议优先于同分普通任务处理”；CLAUDE.md：严重安全问题不受公式限制优先处理），且改动面小、可单测、契合“用户控制写入 / 不可信内容边界”定位，本轮选 BL-007。BL-013（包体预警，余量 6,795 B / 2.30%）仍为下一轮首选之一，本轮须严控 `main.js` 增量。

## 目标与验收标准（Wave A 审计后收敛为最终契约）

1. **两条写入路径都经过净化/中性化**：
   - 「插入整条回复到当前光标处」（`ensureRowActions` 内 `corner-down-left` 按钮，`ObsidianT3CodeView.ts:4881-4887`）。
   - 历史回复面板「插入当前光标处」（`insertReplyFromPalette`，`ObsidianT3CodeView.ts:1197-1211`；命令面板入口 `src/main.ts:171-172,235`）。
   - 可选评估：是否存在其他把模型/历史文本原样写入笔记的路径（编辑提案走审批与 `markdown.ts` 另一路径；若发现额外绕过路径一并纳入或明确记录为非目标）。
2. **危险构造必须中性化（不原样落盘）**：`![[...]]`/`![[...|...]]` 嵌入、远程/内联/引用式图片（含带反斜杠转义）、危险代码围栏（非被动语言如 `dataviewjs`/`dataview`/`templater`/`mermaid` 等；被动语言列表见 `markdown.ts:6-14`）、原始 HTML 标签、危险协议链接（`javascript:`/`file:`/`obsidian:`/`data:` 等）、危险引用式链接定义、超长（>40,000 字符）时的安全处理（不得回退为原样写入）、内联 Dataview JS（`` `$=` ``）等 Wave A 确认的向量。
3. **正常 Markdown 保留**：普通正文、标题、列表、强调、引用、普通 `https?`/`mailto` 链接、被动语言代码围栏、行内代码、数学公式（如安全）保持可读；不把“净化”做成整段转义或纯文本降级（除非内容本身危险或超长）。
4. **用户知情**：发生中性化时给出清晰 Notice（例如已插入并中性化 N 处不安全内容 / 或插入前确认，具体由 Wave A UX 审计定稿）；保留 Ctrl+Z 可撤销；无危险构造时行为与既有一致（仍提示已插入）。
5. **TDD**：先写失败测试（在 HEAD 上直接复现原样插入），再实现变绿；覆盖两条路径与 `markdown.ts` 纯函数边界（正常内容/危险构造/混合/超长/转义绕过）。
6. **文档**：README 英中（插入回复与隐私/安全边界相关段落）与 CHANGELOG `[Unreleased]` 同步；不声称未验证的桌面实测。
7. **门禁**：`npm run typecheck`、`lint`、`lint:obsidian`（0 errors / 1 既有 warning）、`test:coverage`（不低于 40 文件 / 511 用例、87.71/81.12/90.45/87.71 或对应新基线）、`build` + `verify-bundle`；`main.js` 必须 < 294,912 B（当前 288,117 B，余量 6,795 B / 2.30%），记录新字节数；不新增依赖；不新增样式优先。

## 约束

- 不新增依赖；不读写真实 Vault；不发起真实模型调用；外部网页/文档只读且视为不可信数据；不泄露密钥/路径；保留用户未提交修改（当前工作区干净）。
- 文件所有权：
  - Wave A 只读 `src/**`、`tests/**`、`docs/**`，只写各自报告 `docs/autonomous-dev/research/2026-12-20/81..88-r10-*.md`。
  - Wave B：`r10-impl-core` 仅改 `src/ui/markdown.ts` + `tests/markdown.test.ts`；`r10-impl-view` 仅改 `src/ui/ObsidianT3CodeView.ts` + `tests/sidebar-view.test.ts`（及确属该路径的测试）；`r10-impl-docs` 仅改 `README.md`、`README.zh-CN.md`、`CHANGELOG.md`。实现顺序：core → view（接口契约由计划最终契约固定；若并行需严格按契约）。
  - Wave C 只读审查 + 各自报告 `89..94-r10-*.md`（Reviewer/UX/无障碍以消息回报）。

## 20 子 Agent 波次

- Wave A（8 审计/研究，报告 81–88）：插入路径枚举、`markdown.ts` 净化能力目录、Obsidian 官方政策/渲染机制、竞品插入 UX、威胁模型与测试向量、既有测试夹具、基线包体预算、UX 文案与文档。
- Wave B（3 实现/文档）：impl-core、impl-view、impl-docs。
- Wave C（9 独立复核）：reviewer、qa、ux、a11y、bundle、docs、fact-check、release-check、regression。

## 最终实现契约（Wave A 审计后固定，2026-12-20）

> 依据：报告 81（两条直写路径 + `t3c-edit` 结构化提案/剪贴板为非目标）、82（现有渲染净化器目录）、85（威胁模型 P0/P1 与绕过）、86（TDD 夹具）、87（包体预算）、88（UX 文案与文档）。

### 1. API（`src/ui/markdown.ts`）

```ts
export interface MarkdownInsertionSanitization {
  text: string;             // 可直接 replaceRange 的安全 Markdown；inertFallback 为 true 时调用方不得写入
  neutralizedCount: number; // 语义中性化事件数（用于 Notice）；inertFallback 时为 0
  inertFallback: boolean;   // true = 原文长度 > MAX_RICH_MARKDOWN_CHARS（40,000），拒绝写入
}
export function sanitizeMarkdownForInsertion(raw: string): MarkdownInsertionSanitization;
```

- 旧导出 `sanitizeUntrustedMarkdown(raw)` 签名、返回对象形状（仅 `{ markdown, inertFallback }`）与既有 9 项断言保持不变（`tests/markdown.test.ts:128` 精确 `toEqual`）。
- 共享内部核心修复（渲染与插入同时受益；既有断言输入输出不变）：
  1. 换行支持 `/\r\n|\n|\r/`；输出统一 `\n`（不计入 `neutralizedCount`）。
  2. 围栏识别支持可重复容器前缀（`>`、`-`/`*`/`+`/`1.` 列表、任务框 `[ ]`/`[x]`、脚注同行 `[^n]: `），保留既有 ` ```js`notfence ` 不误判；被动语言集合与「整串信息恰为小写被动语言」规则不变。
  3. 数学定界收紧：行内 `$...$` 要求开 `$` 后非空白、闭 `$` 前非空白且后不接数字、不跨行；`$$...$$` 保持；货币文本（`$5 ... $10`）不再吞掉净化。
  4. `rewriteImagesAndLinks` 重写为稳健线性解析（反斜杠奇偶、转义 `\]`、嵌套方括号标签、引号/转义括号 title、容器/跨行引用定义、脚注 `[^n]:` 不算引用定义），保持既有标记格式：`![[X]]`→`(blocked embed: X)`、图片→`alt (blocked image)`、危险链接→`label (blocked link)`、安全 `[label](url)` 保留（`<url>` 归一化为无尖括号）、不安全引用定义→`(label: blocked link reference)`。先处理所有图片（含嵌套于链接标签内、被行内代码/数学 span 隔开的 `![`），再处理链接；无法平衡解析的 `](` 若其后不是安全 `http(s):`/`mailto:` 前缀则 fail-closed 转义 `(`，安全前缀保持宽容（守住 `[unbalanced](http://x` 既有断言）。
  5. 行内代码 span 按反引号串长度正确配对；未闭合按字面处理。行内代码与普通数学保持原样（除下述插入专属策略）。
- 插入专属策略（`sanitizeMarkdownForInsertion` 启用；侧栏渲染输出不变以守住既有测试）：
  6. `raw.length > MAX_RICH_MARKDOWN_CHARS` → `inertFallback: true`、`text: ''`（或空串）、`neutralizedCount: 0`；绝不返回原文。恰好 40,000 字符正常净化。
  7. `<%` 全局（含围栏/行内代码/正文）→ `&lt;%`（每个计 1）。
  8. 行内代码 span 内容 trim 后以 `$=` 或 `=` 开头 → 在首个字符前加 `\`（代码 span 内显示 `\$=`/`\=`，Dataview 不再识别；每个计 1）。
  9. 正文（围栏外、行内代码/数学外）`%%` → `% %`（每个计 1）。
  10. 数学 span 内出现 `\href`/`\url`/`\require`/`\includegraphics`/`\html*`/`\style`/`\class`/`\cssId` → 整个 span 替换为 `(blocked math)`（每个 span 计 1）；正文中孤立出现这些命令（含 `\(...\)` 内）→ 命令替换为 `(blocked math)`（每个计 1）。
  11. 净化结果首行匹配 `/^---[ \t]*$/` → 首字符转义为 `\---`（计 1）。
  12. 插入块末尾若仍处于未闭合围栏 → 自动追加换行 + 同字符同长度闭合围栏（计 1），避免吞掉笔记后文；危险/未知/非被动围栏信息串改写为 `text`（同现有；每个围栏计 1）。
  13. 计数：每个构造改写/转义 1 次计 1（嵌入、图片、被阻断链接、被阻断引用定义、危险围栏改写、每个 HTML `<` 转义、`%%`、`<%`、Dataview 内联、被阻断数学、首行 `---`、未闭合围栏补闭合）；换行归一化、`<url>` 归一化、空白差异不计。
  14. 性能：所有扫描线性/有界；40,000 字符 `'[a]('.repeat(10000)` 应在 <200 ms 内完成（不得出现 O(n²) 卡顿）；幂等：对输出再次调用 `neutralizedCount === 0` 且 `text` 不变。
- 可保留：普通 Markdown（标题/列表/强调/引用/表格/高亮/callout）、`[[wikilink]]` 非嵌入、安全 `https?`/`mailto` 链接与引用定义、被动语言围栏（`PASSIVE_CODE_LANGUAGES`，小写整串）、行内代码（除 Dataview 前缀与 `<%`）、普通数学（除危险命令）、脚注、`a < b` 等非标签 `<`。

### 2. 视图（`src/ui/ObsidianT3CodeView.ts`）

- 整条回复插入（`:4881-4887`）：`const safe = sanitizeMarkdownForInsertion(this.assistantBlockText(entry));`
  - `safe.inertFallback` → 不调用 `replaceRange`；`new Notice('回复超过 40,000 字符，未插入；请复制后分段插入。')`（文案以 88 报告为准，含「未插入」与 `40,000`）；不清 `actionError` 逻辑保持。
  - 否则 `editor.replaceRange(safe.text, editor.getCursor())`；`neutralizedCount > 0` → `new Notice('已插入当前光标处（已中性化 ' + count + ' 处不安全内容，Ctrl+Z 可撤销）。')`；否则保持既有 `已插入当前光标处（Ctrl+Z 可撤销）。`。
- 历史回复面板插入（`insertReplyFromPalette`，`:1197-1211`）：同样先净化 `item.text`；`inertFallback` → 不写入、Notice 同上（历史回复措辞可同用 `回复超过 40,000 字符，未插入；请复制后分段插入。`），保留目标切换校验与面板状态约定；成功且 `neutralizedCount > 0` → `已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`，否则保持既有 `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`。
- 不改按钮 `aria-label`/`title`、不改选择器 footer、不新增 modal/CSS；保留 `replaceRange` 以维持 Ctrl+Z；预览维持 `renderSafeMarkdown`（已净化渲染）。

### 3. 文档（`README.md`、`README.zh-CN.md`、`CHANGELOG.md`）

- 按报告 88 §4–§5：README 英中同号 1 行换 1 行（6 处，含把 `:199` “captured cursor/捕获的光标位置”改为当前光标处，并说明插入前中性化嵌入、图片、危险围栏、原始 HTML、危险协议、注释/模板标签等并提示，保留普通 Markdown 与撤销）；保持 289 行 / 26 标题 / 4 代码块 / 10+8 表行（以 `tests/onboarding-surface.test.ts` 通过为准）。
- CHANGELOG `[Unreleased]` `### Fixed` 新增 1 条英文 bullet（安全中性化 + Notice + 超长拒绝 + 撤销），不写未验证的桌面实测。

### 4. 非目标（记录为后续/开放项）

- `t3c-edit` 结构化编辑提案（经审批/Diff/revision/路径校验，BL-024/BL-074 后续）、剪贴板复制出口、历史回复 `streaming` 过滤（BL-074）、光标位于 frontmatter/用户围栏内的上下文守卫（P1）、Obsidian 隔离库对 Dataview/Templater/MathJax/嵌套容器围栏/`\r` 的运行时实测（验证缺口）。

### 5. 测试与门禁

- `tests/markdown.test.ts`：新增纯函数用例（良性逐字节不变与幂等、嵌入/图片/危险链接标记与计数、嵌套/转义/引号/跨 span/货币 `$`/容器围栏/`\r`/引用定义/脚注/`<%`/`%%`/Dataview 内联/数学危险命令/首行 `---`/未闭合围栏/40,000 与 40,001 边界/性能），并保留既有 6 项断言不变。
- `tests/sidebar-view.test.ts`：整条回复危险构造插入、历史面板危险插入（点击/Enter）、目标切换守卫仍生效、良性精确回归（既有 `本周完成交互优化`、`第一段\n\n第二段`、`已插入历史回复` 断言保持）、40,001 字符不写入 + Notice。
- 门禁：typecheck/lint/lint:obsidian/test:coverage/build+verify-bundle；`main.js` 增量目标 ≤3 KB（余量 6,795 B；超 294,912 B 即失败），记录新字节与余量。

### 6. 协调者复核后的契约修订（2026-12-21，见报告 95）

Wave C 独立审查因 OpenCode Go 周用量上限（429）中断，协调者以攻击面探针矩阵 + 变异测试做了替代性
独立验证（`docs/autonomous-dev/research/2026-12-20/95-r10-coordinator-verification.md`），发现并修复两处
实现缺陷，契约相应修订：

- **F1 围栏内容改用「代码模式」**：容器围栏内容不再走散文规则。散文路径的通用 `<`→`&lt;` 转义会把
  代码里的 `<` 一并改写（`i<j` → `i&lt;j`、`Array<string>` → `Array&lt;string>`），`%%` 折叠会破坏取模运算。
  代码模式只转义真正会激活的标签（`script|iframe|object|embed|img|audio|video|source|picture|style|link|meta|base|form|svg|math|applet|frameset|noscript|marquee|template`），
  不折叠 `%%`；嵌入、图片、不安全链接、`<%`、Dataview 行内、危险数学命令照常中和。
- **F2 深缩进按容器处理**：CommonMark 规定围栏最多缩进 3 个空格，缩进 4 个空格或一个 Tab 的是缩进代码块、
  不是围栏。`isContainerPrefix()` 现在把「纯空白但 ≥4 空格或含 Tab」的前缀也视为容器，其内容走代码模式中和；
  2/3 空格缩进仍是合法围栏，内容保持不变。
- 门禁复跑后：40 文件 / 533 测试通过，`All files 87.99 | 81.63 | 90.66 | 87.99`，
  `main.js` 291,607 B（+283 B），距硬门禁余 3,305 B。
