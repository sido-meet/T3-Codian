# 94 — 第 10 轮文档审计：插入回复/历史回复中性化（BL-007 / SEC-1）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev` @ `8af4150`（未提交工作区）｜ 角色：`r10-docs`（只读审计；仅写本报告，未改任何源码/测试/产品文档，未提交，未触碰真实 Vault）
- 审计范围：`git diff HEAD` 中 `README.md`、`README.zh-CN.md`、`CHANGELOG.md`；对照计划 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md`「最终实现契约」、报告 88、实现 `src/ui/markdown.ts` / `src/ui/ObsidianT3CodeView.ts` 与新增测试。
- 证据等级：`[亲自验证]` 本轮命令/脚本输出 · `[源码确认]` 直接阅读仓库源码/测试 · `[文档描述]` 计划/既有报告 · `[推测]` 未实跑

## 1. 结论

**Verdict: PASS-WITH-NITS**

- 文档改动结构、对称性、行号、CHANGELOG 位置与测试兼容性全部通过；两条路径确实都先中性化再 `replaceRange`，README/CHANGELOG 列举的构造、允许协议、40,000 限制、Notice 计数与撤销均与实现一致；`captured cursor` / `捕获的光标位置` 已从两版 README 移除；无 “KV cache” 残留；无 “tested in Obsidian/实测” 类未验证声明。
- 存在 2 个值得提交前顺手修正的**措辞精确性 nit**（N1：`when anything changed` 与实际计数条件不符，且 EN L48 缺少 ZH L48 的“发生中性化时”条件；N2：`schemes other than http:/https:/mailto:` 未覆盖无协议的相对链接/锚点链接，而实现会阻断它们），以及 2 个可选风格/语义 nit（N3 长句与逗号拼接；N4 “items/处”按事件计数）。均不影响主体结论，也不构成安全或功能误述。

## 2. 变更概览（`[亲自验证]`）

`git diff --numstat HEAD -- README.md README.zh-CN.md CHANGELOG.md`：

```text
1	0	CHANGELOG.md
6	6	README.md
6	6	README.zh-CN.md
```

`git diff --check HEAD -- README.md README.zh-CN.md CHANGELOG.md` → 退出码 0（无空白/冲突标记问题）。

| 文件 | 变更行 | 性质 |
| --- | --- | --- |
| `README.md` | L48、L49、L195、L199、L234、L238 | 6 处同号 1 行换 1 行，无增删行 |
| `README.zh-CN.md` | L48、L49、L195、L199、L234、L238 | 同上，与 EN 同号对应 |
| `CHANGELOG.md` | L24 | `[Unreleased]` → `### Fixed` 末尾新增 1 条英文 bullet；无版本号变更 |

## 3. README 逐项审计

### 3.1 行号、对称性、过时表述（`[亲自验证]` + `[源码确认]`）

- 两版改动行同为 **48, 49, 195, 199, 234, 238**；无新增/删除行；两版均为 **289 行**。
- `captured cursor` / `捕获的光标位置`：两版 README L199 已分别改为 `at the current cursor` / `插入到当前光标处`，与实现一致（`openHistoryReplyPicker` 打开时只捕获 `{ view, editor, path }`，`ObsidianT3CodeView.ts:1015`；`insertReplyFromPalette` 在插入瞬间调用 `target.editor.getCursor()`，`:1212`）。全仓 grep（排除 node_modules）确认当前 README 无残留；仅历史记录 `CHANGELOG.md:128`（旧版本条目 “captured cursor”）与 `docs/STATUS.md:230`（旧迭代记录「写入捕获光标」）仍保留，见 §7。
- 无 “KV cache” / “KV cache” 大小写变体残留（grep 无匹配）。
- 术语一致性：新增内容统一用 **neutralize / 中性化** 描述写入前处理，保留既有 **sanitize / 净化** 描述渲染路径；`ordinary Markdown` / `普通 Markdown`、`plain [[wikilinks]]` / `普通 [[wikilink]]`、`how many items were neutralized` / `报告处数` 对应稳定。EN 使用 `Vault embeds`、`Vault` 大写与既有 `Vault-aware safety`（L53）、`Vault overlap guard`（L237）及 CHANGELOG L22/L23 的 `Vault` 写法一致；zh 全文一贯用 `Vault`。
- 与其它 README 段落的矛盾检查：
  - L34 “Nothing written behind your back… no background writes” 与 L234 “The plugin never edits a note on its own… You can also insert a reply or a history reply yourself” 一致：插入仍是用户显式操作，不引入自动写入。
  - L48 “Copy a full reply as Markdown or insert it…; before inserting, the plugin neutralizes…” 明确把中性化限定在插入路径，未声称剪贴板复制被净化（复制按钮仍写原始文本，`ObsidianT3CodeView.ts:4883-4887`）；与报告 88 开放问题 9 的要求一致。
  - L153 快速开始 “finished replies can be copied as Markdown or inserted at the cursor” 仍成立，细节由 L48/L195 承担，无矛盾。
  - L184 用量弹层段（上轮）与 L236/L239/L240/L241 隐私/网络段未受影响，无矛盾。
  - L199 仍称 `previews sanitized Markdown` / `预览安全渲染后的 Markdown`，与 `renderSafeMarkdown` 调用一致（`ObsidianT3CodeView.ts:1166-1171`）；插入使用 `neutralized` / `中性化`，准确区分渲染净化器与插入中性化器。

### 3.2 改动行含义对称性（`[亲自验证]`）

| 行 | EN 要点 | ZH 要点 | 对称性 |
| --- | --- | --- | --- |
| L48 | 复制整条回复 / `editor.replaceRange` 插入 + Ctrl/Cmd+Z；插入前中性化 11 类构造；提示报告处数 | 同左，11 类构造逐项对应（Vault 嵌入、图片、原始 HTML、不安全链接、非被动代码围栏、Obsidian 注释、Templater 标签、Dataview 行内代码、危险数学命令、行首 `---` 行、未闭合围栏） | 语义对称；**唯一差异**：ZH 有「发生中性化时」条件，EN 无（见 N1） |
| L49 | 搜索历史助手回复，插入中性化后 Markdown，不新建会话/不发消息 | 同左 | 对称 |
| L195 | 先中性化再通过编辑器 API 写入；逐项列出构造与 `![[...]]` 示例、`text` 改写、HTML 实体/协议、自动闭合；列出保留的普通 Markdown 与 `[[wikilinks]]`；撤销、提示处数、>40,000 不插入与分段建议 | 同左，逐项对应（图片“内联、引用式、远程或本地”；协议 `http:`/`https:`/`mailto:`；`text`；`%%`；`<% ... %>`；`$=`/`=`；数学命令；行首 `---`；未闭合围栏；保留列表 12 项；`Ctrl/Cmd+Z`；40,000） | 对称；**措辞精确性**：`schemes other than` 对无协议链接不严谨（见 N2）；EN `when anything changed` 与 ZH「发生中性化时」不等价（见 N1） |
| L199 | 搜索 + 预览净化 + 在当前光标插入中性化 Markdown；与整条回复同一中性化；>40,000 不插入 | 同左 | 对称 |
| L234 | `t3c-edit` 审批路径不变；用户自行通过编辑器 API 插入；写入前中性化；可撤销 | 同左 | 对称 |
| L238 | 渲染净化段追加：回复与历史回复插入前中性化，改写/转义而非原样写入；>40,000 不插入 | 同左 | 对称 |

### 3.3 与实现逐项核对（`[源码确认]` + `[亲自验证]`）

| 文档声明 | 实现位置 | 新增测试 | 判定 |
| --- | --- | --- | --- |
| 两条路径都中性化 | `insertReplyFromPalette`：`ObsidianT3CodeView.ts:1207`；整条回复：`:4891`；均调用 `sanitizeMarkdownForInsertion`（`markdown.ts:452-467`） | `tests/sidebar-view.test.ts:2661,2708,3421,3455,3524` | 一致 |
| 允许的链接协议恰为 `http:` / `https:` / `mailto:` | `ALLOWED_LINK_SCHEMES = /^(?:https?:|mailto:)/i`（`markdown.ts:16`）；`isSafeUrl` 还拒绝 code ≤ 0x20 或 0x7f–0x9f 的字符（`:48-55`） | `tests/markdown.test.ts:369-401` | 协议列表一致；无协议链接（相对/锚点/协议相对）也被阻断，文档 `schemes other than` 表述不严谨（N2） |
| 不安全链接与引用定义被中性化 | `neutralizeLinks`（`:141-180`）→ `label (blocked link)`；`neutralizeRefDefs`（`:187-213`）→ `(label: blocked link reference)`；安全引用定义保留，`<url>` 归一化 | `tests/markdown.test.ts:368-493` | 一致 |
| Vault 嵌入 `![[...]]`（含 `|`、未闭合、转义/重复 `!`） | `rewriteImagesAndLinks` 的 `\\*!\[\[...` 与未闭合分支（`markdown.ts:217-224`） | `tests/markdown.test.ts:312-319` | 一致 |
| 图片（内联、引用式、远程、本地）均被中性化 | `neutralizeImages`（`markdown.ts:99-134`）：`![alt](...)`、`![alt][ref]`、`![ref]`、`![ref][]`、未闭合 `![`、嵌套、转义、含行内代码/数学的标签 | `tests/markdown.test.ts:321-365` | 一致 |
| 原始 HTML 转义 | `rewriteImagesAndLinks` 末尾 `/<(?=[/?!]?[a-zA-Z!])/g` → `&lt;`（`markdown.ts:228-231`）；行内代码/数学 span 内保留 | `tests/markdown.test.ts:572,577,686-708` | 一致（文档称“raw HTML … neutralized or escaped”准确） |
| 非被动代码围栏改写为 `text` | `fenceInfo`（`markdown.ts:30-35`）：仅当信息串整串恰为小写 `PASSIVE_CODE_LANGUAGES` 成员时保留，否则 `text`；`sanitizeCore:383-388,410-413` | `tests/markdown.test.ts:495-525`（含 `TS`、带 `title=`、`mermaid`、`dataviewjs`、`templater`） | 一致（细则：大写 `TS`、带 meta 的围栏也会改写，文档未展开，可接受） |
| Obsidian `%%` 注释 | `transformPlain`（`markdown.ts:234-244`）：正文（围栏外、行内代码/数学外）`%` 后接 `%` → `% ` | `tests/markdown.test.ts:593-595` | 一致 |
| Templater `<% ... %>` 标签 | `sanitizeMarkdownForInsertion` 全局 `/<%/g` → `&lt;%`（`markdown.ts:458-461`），含围栏与行内代码 | `tests/markdown.test.ts:587-592,611-612` | 一致 |
| Dataview 行内 `$=`/`=` 代码 | `sanitizeProseBlock` 行内代码 span：trim 后以 `$=` 或 `=` 开头则在首字符前加 `\`（`markdown.ts:297-304`） | `tests/markdown.test.ts:589-592` | 一致 |
| 危险数学命令 | `DANGEROUS_MATH = /\\(?:href|url|require|includegraphics|html\w*|style|class|cssId)(?![A-Za-z])/g`（`markdown.ts:21`）；数学 span 整段 → `(blocked math)`（`:260-270`），正文命令 → `(blocked math)`（`:240-243`） | `tests/markdown.test.ts:596-606` | 一致 |
| 行首 `---` 行 | 净化结果匹配 `/^---[ \t]*(?:\n|$)/` → 首字符转义 `\---`（`markdown.ts:462-465`） | `tests/markdown.test.ts:607-610` | 一致 |
| 未闭合围栏自动闭合 | `sanitizeCore` 结束时 `if (fence && insertion)` 追加同字符同长度闭合围栏（`markdown.ts:420-423`），保留容器/列表前缀 | `tests/markdown.test.ts:513-519` | 一致（文档明说“at the end of the inserted text”，准确） |
| 普通 Markdown 保留（标题/列表/强调/引用/表格/Callout/高亮/普通链接/被动围栏/行内代码/数学/脚注）与 `[[wikilinks]]` | 良性样例逐字节不变且幂等；`a < b`、`$a < b$`、`$$a < b$$`、货币文本不误吞；脚注 `[^n]:` 跳过引用定义处理（`:192`）；`[[...]]` 无 `!` 不进入嵌入/链接分支 | `tests/markdown.test.ts:287-310,472-476,568-583` | 一致；边界：autolink `<https://...>` 会被当作原始 HTML 转义；带 `"title"` 的安全内联链接会丢失 title；这些是既有净化器行为，见 N2 备注 |
| Notice 在发生中性化时报告处数 | `ObsidianT3CodeView.ts:1213-1215`（历史）与 `:4898-4900`（整条）：`neutralizedCount > 0` 时 `已中性化 ${count} 处不安全内容`，否则保留既有文案 | `tests/sidebar-view.test.ts:2689,2738,3451,3520,3555,3584` | 一致；`when anything changed` 措辞问题见 N1 |
| > 40,000 字符不插入，提示请复制后分段插入 | `markdown.ts:453-455` 返回 `{ text: '', neutralizedCount: 0, inertFallback: true }`；视图 `:1208-1211` / `:4892-4895` 不调用 `replaceRange`，Notice `回复超过 40,000 字符，未插入；请复制后分段插入。`；恰好 40,000 允许 | `tests/markdown.test.ts:620-636`；`tests/sidebar-view.test.ts:2743-2780,3589-3615` | 一致 |
| 可用 Ctrl/Cmd+Z 撤销 | 两条路径仍走 `editor.replaceRange`（`:1212`、`:4896`），未改用 `vault.modify` | `tests/sidebar-view.test.ts:2687,3445` 断言 `replaceRange` 调用 | 一致（UI Notice 固定写 `Ctrl+Z`，README 写 `Ctrl/Cmd+Z`，为既有约定，见报告 88 §7.5；不矛盾） |

补充观察（非文档缺陷）：

- **计数语义**：`neutralizedCount` 按“中性化事件”计数——每个被转义的 `<` 计 1（`<script>…</script>` 计 2）、每个 `%%`/`<%` 出现计 1（`%% hidden %%` 计 2）、每个围栏改写/嵌入/图片/链接/引用定义/数学 span 或命令/行首 `---`/补闭合围栏计 1；换行归一化、`<url>` 归一化、围栏信息串尾空白不计（`tests/markdown.test.ts:504,509,587-615`；`tests/sidebar-view.test.ts:2709-2738,3455-3520`）。README/CHANGELOG 的 “how many items were neutralized” / “处” 足够宽泛，可接受；若追求精确可改为 “how many neutralizations were applied”。`[源码确认]`
- **超长提示与历史回复**：`请复制后分段插入` 是两条路径共用的 Notice 文案；整条回复旁有复制按钮（`:4883-4887`），历史回复选择器内没有复制按钮（纯文本预览在超长时可被选中复制，`renderSafeMarkdown` inertFallback 路径 `markdown.ts:515-520`），且插件没有“分段插入”功能，实际需用户复制后手动分段粘贴。README L199 对历史回复只写「不会被插入」，L195/L24 写 “the notice asks you to copy it and insert it in parts” 是忠实转述 Notice，不构成文档错误；若日后调整 Notice 文案，需同步这三处。`[源码确认]`

## 4. CHANGELOG L24 审计（`[亲自验证]` + `[源码确认]`）

- 位置：`CHANGELOG.md:20` `### Fixed` 下第 4 条（L21–L24 连续），位于 `## [Unreleased]`（L5）内、`## [0.3.2]`（L26）之前；仅新增 1 行，未改版本号、未新增/修改其它条目。`[亲自验证]`
- 语言与风格：英文、单条 bullet，开头 `Inserting a full reply or a history reply into a note now neutralizes unsafe Markdown constructs before the write:` 与既有 `### Fixed` 条目风格一致（如 0.3.0 的 “Hardened the native edit path…”）；无 “verified/tested/实测/desktop” 等未验证措辞。`[亲自验证]`
- 事实一致性：构造清单、顺序与 README L48/L195 完全一致（Vault embeds、images、raw HTML、links/reference definitions、non-passive fences→`text`、`%%`、`<% ... %>`、Dataview `$=`/`=`、dangerous math commands、leading `---`、unclosed fences→auto-close）；保留项（ordinary Markdown + plain `[[wikilinks]]`）、Notice 计数、>40,000 不插入 + 分段提示、`Ctrl/Cmd+Z` 均与实现和 README 一致。`[源码确认]`
- 措辞 nit：`when anything changed` 与 README EN L195 同源（N1）；`schemes other than` 同源（N2）；第二句为逗号拼接三个独立分句（N3）。无阻塞问题。

## 5. 结构与测试（`[亲自验证]`）

命令与结果：

```text
npx vitest run tests/onboarding-surface.test.ts
✓ tests/onboarding-surface.test.ts (35 tests) 37ms
Test Files  1 passed (1)
Tests       35 passed (35)

npx vitest run tests/markdown.test.ts
✓ tests/markdown.test.ts (18 tests) 144ms
Test Files  1 passed (1)
Tests       18 passed (18)
```

Node 统计脚本输出（两版均同）：

```text
README.md          lines=289 h1/h2/h3=1/13/12 heads=26 fences=8 codeBlocks=4 configRows=10 troubleshootRows=8
README.zh-CN.md    lines=289 h1/h2/h3=1/13/12 heads=26 fences=8 codeBlocks=4 configRows=10 troubleshootRows=8
```

- 行数 289/289、标题 26/26（1/13/12，级别序列一致由 `onboarding-surface.test.ts:323-331` 断言通过）、代码块 4/4 且逐字节一致（`:333-338`）、Configuration/配置表 10 行、Troubleshooting/常见问题表 8 行（`:340-345`）全部符合。
- 相对链接/锚点：6 个改动行均**不含**任何 Markdown 链接（脚本抽取 `](...)` 结果均为 `[]`）；整篇 README 的相对链接存在性与禁用串检查由 `onboarding-surface.test.ts:380-397` 及既有链接测试通过（35/35）。
- HTML 实体渲染：两版 L195 均使用**反引号代码 span 包裹的原始 `<% ... %>`**（不是 `&lt;% ... %&gt;`；全文件 grep `&lt;%` 无匹配）。GitHub 对代码 span 会做 HTML 转义并原样显示 `<% ... %>`，不会当作 HTML/Templater 吞掉；EN 与 ZH 写法一致；CHANGELOG L24 同样为代码 span 内原始 `<% ... %>`，一致。
- CHANGELOG `[Unreleased]` 必含串测试（`onboarding-surface.test.ts:400-416`）未受影响（35/35 通过）。

## 6. Nits（按优先级）

**N1（P2，事实精确性；建议提交前修正）— “when anything changed” 与 EN L48 条件缺失**
- 位置：`README.md:195`（`the confirmation notice also reports how many items were neutralized when anything changed`）、`CHANGELOG.md:24`（`The insertion notice reports how many items were neutralized when anything changed`）、`README.md:48`（`shows a notice reporting how many items were neutralized`）。
- 证据：计数为 0 时 Notice **不**报告处数（`ObsidianT3CodeView.ts:1213-1215,4898-4900`；`tests/sidebar-view.test.ts:3584` 断言良性回复 Notice 为 `已插入当前光标处（Ctrl+Z 可撤销）。` 且不含「中性化」）。且换行归一化（`markdown.ts:351,424`）、`<url>` 归一化（`:170-172`）、围栏信息串尾空白（`:31`）会改变文本但 `neutralizedCount === 0`（`tests/markdown.test.ts:304-308,504,509`），因此 “when anything changed” 在仅发生这些规范化的回复上不成立。
- 对照：ZH L195 已准确写「成功提示会在发生中性化时报告处数」；ZH L48 已写「并在发生中性化时给出含处数的提示」，EN L48 缺少同一条件。
- 建议：EN L195 / CHANGELOG L24 改为 `when anything was neutralized`（或 `when any item was neutralized`）；EN L48 改为 `and, when anything is neutralized, shows a notice reporting how many items were neutralized`（与 ZH L48 对齐）。

**N2（P2，措辞精确性；建议提交前修正）— `schemes other than http:/https:/mailto:` 未覆盖无协议链接**
- 位置：`README.md:195`、`README.zh-CN.md:195`、`CHANGELOG.md:24`。
- 证据：`isSafeUrl` 要求目标以 `http:`/`https:`/`mailto:` 开头且不含控制字符/空白（`markdown.ts:16,48-55`）；无协议的相对链接 `[rel](Note.md)`、锚点链接 `[frag](#heading)`、协议相对 `[proto](//host/x)`、含控制字符的 `https://…` 都会被替换为 `(blocked link)` / `(blocked link reference)`（`tests/markdown.test.ts:374-377,385`）。文档写 “using schemes other than …” 在语法上不包含“没有协议”的链接，且同段又说 “normal links … are preserved”，可能让使用相对/锚点 Markdown 链接的用户预期落空。
- 附带边界（既有净化器行为，可在文档中不展开）：autolink `<https://example.com>` 会先被 `<` 转义规则变为 `&lt;https://example.com>`（`markdown.ts:228-231`）；安全内联链接的 `"title"` 会被丢弃、`<url>` 包装被归一化（`:170-172`）；大写语言标记或带 `title=` 的围栏会被改写为 `text`（`tests/markdown.test.ts:509-511`）。
- 建议：改为 “links and reference definitions whose destination does not start with `http:`, `https:`, or `mailto:`” / ZH「目标不是以 `http:`/`https:`/`mailto:` 开头的链接与引用定义」；CHANGELOG 同步。若保留 “normal links”，可加 “inline and reference links using these schemes”。

**N3（P3，可选风格）— 长句与逗号拼接**
- `CHANGELOG.md:24` 第二句：“The insertion notice reports … when anything changed, content over 40,000 characters is not inserted (…), and the insertion remains undoable with Ctrl/Cmd+Z.” 三个独立分句仅用逗号 + `and` 连接；建议改用分号：`…neutralized; content over 40,000 characters is not inserted (…); and the insertion remains undoable with Ctrl/Cmd+Z.`
- `README.md:195`（1,020 字符单 bullet）与 `README.zh-CN.md:195`（440 字符）：冒号挂在 “through the editor API / 通过编辑器 API 写入” 之后，却引出被中性化的构造清单并再次说 “are neutralized or escaped / 会被中性化或转义”，语义上略有重复与悬垂。可考虑把清单紧跟在 “neutralizes unsafe Markdown constructs:” 之后，或拆成 2 条 bullet（会改变行数/标题计数，需同步 `onboarding-surface.test.ts` 期望，成本较高；若保持 1 行换 1 行则维持现状可接受）。

**N4（P3，可选语义说明）— “items/处” 按事件计数**
- 见 §3.3 补充观察。当前 “items/处” 足够宽泛，无需强制修改；若未来有用户反馈计数与直觉不符，可改为 “neutralization events / 处（按改写事件）”。

## 7. 文档缺口与范围外事项

- **用户主动写入 / 无自动写入**：README 已覆盖——L34 “Nothing written behind your back… There are no background writes”，L234 “The plugin never edits a note on its own… You can also insert a reply or a history reply yourself via the editor API; unsafe Markdown constructs are neutralized before the write…”。`[亲自验证]`
- **`t3c-edit` 提案与剪贴板复制作为非目标**：README L34/L234 说明 Agent 写入只经 Diff 审阅中批准的 `t3c-edit` 提案；L48 把中性化限定在 “before inserting”。未显式写 “`t3c-edit` 提案不经此中性化 / 剪贴板复制保留原文”，但现有措辞按路径限定、不过度声称；如需更明确可在 L48 或 L234 加半句（非必需）。`[源码确认]`
- **范围外文档未同步（不影响本轮验收）**：
  - `docs/ARCHITECTURE.md:126`：「点击“插入当前光标处”：调用 `editor.replaceRange(content, cursor)`，该操作完全在 Obsidian 编辑器事务内完成，直接纳入本地撤销树（Ctrl+Z）。」仍准确但未提写入前中性化；属中文架构文档，不在本轮文件所有权内（计划 L25）。
  - `docs/PRD.md:66`（F-07 验收标准「提供“插入到当前文档光标处”按钮，内容无格式错乱写入」）未提中性化，仍兼容；可后续同步。
  - 历史记录：`CHANGELOG.md:128` 旧版本条目 “insert at the captured cursor” 与 `docs/STATUS.md:230` 旧迭代记录「写入捕获光标」仍保留；属历史条目，非当前 README 声明，本轮不改（若主循环更新 `docs/STATUS.md` 当前阶段，可按铁律 15 一并记录）。
- **桌面实测缺口**：本轮未在隔离 Obsidian 测试库实测 Notice 在窄栏的换行、历史回复预览与写入文本的视觉一致性、真实危险回复的端到端插入；README/CHANGELOG 均未声称桌面实测/已验证。`[推测]`

## 8. 复现命令

```powershell
git diff --numstat HEAD -- README.md README.zh-CN.md CHANGELOG.md
git diff --check HEAD -- README.md README.zh-CN.md CHANGELOG.md
npx vitest run tests/onboarding-surface.test.ts
npx vitest run tests/markdown.test.ts
# Node 统计脚本：行数 / 标题级别 / 围栏代码块 / 表格数据行 / 改动行链接抽取
# grep：captured cursor、捕获的光标位置、KV cache、&lt;% / <% 
```

## 9. 最终判定

**PASS-WITH-NITS** — 文档改动可合入；建议在同一未提交改动内顺手修复 **N1**（`when anything changed` → `when anything was neutralized`，并给 EN L48 补条件）与 **N2**（协议措辞改为 “whose destination does not start with …”），CHANGELOG L24 同步；N3/N4 可选。`[亲自验证]` + `[源码确认]`
