# 88 — 第 10 轮 UX 文案与文档审计：插入回复/历史回复的中性化提示（BL-007 / SEC-1）

- 日期：2026-12-20 ｜ 分支：`feat/autonomous-dev` @ `8af4150` ｜ 角色：`r10-ux-copy-docs`（只读；仅写本报告，未改源码/测试/产品文档，未提交、未触碰真实 Vault）
- 依据：`docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md`（下称 plan）、`docs/autonomous-dev/research/2026-12-20/04-security-privacy-audit.md` R1/SEC-1、`docs/autonomous-dev/research/2026-12-20/81-r10-insertion-paths.md`、`src/ui/ObsidianT3CodeView.ts`、`src/main.ts`、`src/ui/confirm-modal.ts`、`src/ui/markdown.ts`、`README.md`、`README.zh-CN.md`、`CHANGELOG.md`、`tests/onboarding-surface.test.ts`、`tests/sidebar-view.test.ts`、`tests/smoke.test.ts`
- 证据等级：`[亲自验证]` 本轮命令/脚本输出 · `[源码确认]` 直接读取仓库源码 · `[文档描述]` 计划/既有报告/文档 · `[推测]` 未实跑

## 1. 结论摘要

- **推荐 UX（主方案 A）**：不增加插入前确认框。两条写入路径在 `replaceRange` 前先中性化；发生中性化时，用**插入后的 Notice** 告知处数并保留 `Ctrl+Z 可撤销`。依据：历史回复选择器按 Enter 立即插入是同步流程（`src/ui/ObsidianT3CodeView.ts:1191-1194,1207`），确认框会打断键盘流并把插入改为异步；选择器已有安全预览（`:1166`），整条回复插入是用户显式点击且可撤销；中性化本身已消除危险构造。`[源码确认]` + UX 取舍。
- **精确 Notice（中文 UI）**：
  - 无中性化（保持现有原文）：历史回复 `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`；整条回复 `已插入当前光标处（Ctrl+Z 可撤销）。`
  - 有中性化（`N > 0`）：历史回复 `已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`；整条回复 `已插入当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
  - 若核心只返回布尔值而无处数：退化为 `已插入历史回复到当前光标处（已中性化不安全内容，Ctrl+Z 可撤销）。` / `已插入当前光标处（已中性化不安全内容，Ctrl+Z 可撤销）。`
- **备选（方案 B）**：仅在发生中性化时弹 `ConfirmModal` 二次确认（标题 `回复包含不安全内容`，确认 `中性化并插入`，取消 `取消`）。需将 `insertReplyFromPalette` 与 Enter 处理改为异步，并处理确认期间目标笔记切换；成本与摩擦高于收益，不作首选。`[源码确认]` + `[推测]`
- **不新增常驻提示**：不改 `插入整条回复到当前光标处` 的 `aria-label`/`title`（`iconButton` 同源设置，`:1415`；测试 `tests/sidebar-view.test.ts:979,3276` 精确查询），不改选择器底部 `↑↓ 选择 · Enter 插入 · Esc 取消`（`:1006`，测试未断言）与可见按钮 `插入当前光标处`（`:1002`）。信息由 Notice + README 承担；如后续实测发现用户不知情，再考虑在 `.t3c-rp-foot` 追加极短提示或仅覆盖 `title`（不推荐本轮做）。
- **README**：两版各做 6 处**同号 1 行换 1 行**（`L48/L49/L195/L199/L234/L238`），不增删行/标题/代码块/表格；改后仍为 289 行、26 标题（1/13/12）、4 代码块、配置表 10 数据行、排障表 8 数据行。`[亲自验证]` 基线；改后结构由逐行替换保证（未实际改文件）。其中 L199 同时把与实现不符的 “captured cursor/捕获的光标位置” 改为 “current cursor/当前光标处”（代码在插入瞬间读取 `getCursor()`，`:1207`；见报告 81 §1.5）。
- **CHANGELOG**：在 `[Unreleased]` → `### Fixed` 末尾（现 `CHANGELOG.md:23` 之后）新增 1 条英文 bullet（安全修复性质）；若主循环归入 `### Added`，用 §5.2 备选文案。不改版本号，不写桌面实测。
- **基线验证**：`npx vitest run tests/onboarding-surface.test.ts` → **35/35 通过** `[亲自验证]`；两 README 均 289 行、26 标题、4 代码块、表 10/8 数据行 `[亲自验证]`。

## 2. 现有文案清单

### 2.1 插入/回复相关 UI 文案（`src/ui/ObsidianT3CodeView.ts`）

| 位置 | 当前文案 | 用途 | 测试断言 |
| --- | --- | --- | --- |
| `:973` | `搜索并插入历史回复` | 选择器 dialog `aria-label` | 未直接断言 |
| `:983` | `搜索历史回复…` | 搜索框 placeholder | `tests/sidebar-view.test.ts:3316` 精确断言 |
| `:984` | `搜索历史回复（正文、会话标题或模型）` | 搜索框 `aria-label` | `tests/sidebar-view.test.ts:3317` 精确断言 |
| `:992` | `关闭历史回复选择器` | 关闭按钮 `title`/`aria-label` | 未断言 |
| `:996` | `历史回复列表` | listbox `aria-label` | 未断言 |
| `:1002` | `插入当前光标处` | 选择器插入按钮可见文本 | 未断言（测试用 `.t3c-rp-insert`） |
| `:1004` | `取消` | 选择器取消按钮 | 未断言（测试用 `.t3c-rp-cancel`） |
| `:1006` | `↑↓ 选择 · Enter 插入 · Esc 取消` | 选择器底部提示 | 未断言 |
| `:1011` | `请先在编辑器中打开一篇笔记并定位光标。` | 打开选择器前置错误（Notice） | `tests/sidebar-view.test.ts:2734` `toThrow('请先在编辑器中打开')` |
| `:1012` | `T3-Codian 侧栏尚未打开。` | 同上 | `tests/sidebar-view.test.ts:2731` `toThrow('侧栏尚未打开')` |
| `:1014` | `T3-Codian 尚未连接 T3 Code，请稍候重试。` | 同上 | `tests/sidebar-view.test.ts:2728` `toThrow('尚未连接 T3 Code')` |
| `:1049` | `当前项目还没有可插入的历史回复。` | 无历史回复错误（Notice） | 未直接断言 |
| `:1112` | `无匹配回复，试试其他关键词。` | 过滤空态 | 未断言 |
| `:1149` | `来自「${item.threadTitle}」 · ${item.charCount} 字 · ${provider} · ${model}` | 预览元信息 | `tests/sidebar-view.test.ts:2610` `toContain('架构评审')` |
| `:1150` | `未选择回复` | 无选中项 meta | 未断言 |
| `:1203` | `目标笔记已切换，已取消插入。` | 目标变化取消 Notice | `tests/sidebar-view.test.ts:2657,2819` `toContain('目标笔记已切换')` |
| `:1208` | `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。` | 历史回复插入成功 Notice | `tests/sidebar-view.test.ts:2624` `toContain('已插入历史回复')` |
| `:4874` | `审阅 ${proposals.length} 个编辑提案` | 编辑提案按钮 | 未断言 |
| `:4876` | `复制整条回复 Markdown` | 复制按钮 `title`/`aria-label` | 未断言 |
| `:4879` | `已复制 Markdown。` | 复制成功 Notice | 未断言 |
| `:4881` | `插入整条回复到当前光标处` | 整条回复插入按钮 `title`/`aria-label` | `tests/sidebar-view.test.ts:979,3276` 精确查询 `[aria-label="插入整条回复到当前光标处"]` |
| `:4883` | `请先打开要插入内容的 Markdown 笔记。` | 无笔记错误（banner） | `tests/sidebar-view.test.ts:984` `toContain('请先打开要插入内容的 Markdown 笔记')` |
| `:4886` | `已插入当前光标处（Ctrl+Z 可撤销）。` | 整条回复插入成功 Notice | 未直接断言 |
| `:4307-4314` | `无法显示确认对话框，已阻止该操作。` | ConfirmModal 异常兜底 | 未断言 |
| `:4297-4302` | 标题 `工作区与 Vault 重叠` + 多段消息 | 现有确认框文案范例 | 未断言（`confirmWithModal` 已 mock，见 `tests/sidebar-view.test.ts:21-27`） |
| `src/main.ts:170-173` | 命令 id `insert-history-reply`，名称 `搜索并插入历史回复到当前笔记` | 命令面板入口 | `tests/smoke.test.ts:208` 精确断言 |
| `src/main.ts:235-243` | `无法打开历史回复选择器。` | 命令入口异常 Notice 兜底 | 未断言 |
| `src/main.ts:166` | `打开聊天面板` | 命令名 | `tests/smoke.test.ts:66` |
| `src/main.ts:176` | `搜索会话历史` | 命令名 | `tests/smoke.test.ts:223` |

### 2.2 ConfirmModal API 与现有约定

- `src/ui/confirm-modal.ts:4-9`：`ConfirmModalOptions { title, message, confirmText?, cancelText? }`。
- `:11-20`：`confirmWithModal(app, options): Promise<boolean>`。
- `:39`：默认取消按钮 `取消`；`:43`：默认确认按钮 `继续`；`:41-44`：确认按钮带 `setCta()`。
- `:36`：消息以 `text:` 写入 `<p class="t3c-confirm-text">`；`styles.css:1893` 为 `white-space: pre-line; overflow-wrap: anywhere;`，因此 `\n\n` 多段文案可用。
- `:47-53`：未选择直接关闭时 resolve `false`（fail-closed）。
- `ObsidianT3CodeView.ts:4307-4314`：`requestConfirmation(title, message)` 只透传 title/message；若需自定义确认按钮文字（如 `中性化并插入`），需直接调用 `confirmWithModal` 或扩展该 helper。

### 2.3 插入路径与预览现状

- **历史回复选择器**：`openHistoryReplyPicker`（`:1009-1058`）捕获 `ReplyTarget { view, editor, path }`（`:1015`，不含光标）；`renderReplyPreview`（`:1155-1179`）调用 `renderSafeMarkdown`（`:1166-1171`）；`insertReplyFromPalette`（`:1197-1211`）先校验目标未切换（`:1202`），再 `target.editor.replaceRange(item.text, target.editor.getCursor())`（`:1207`，光标在插入瞬间读取），随后 Notice（`:1208`），关闭选择器并恢复编辑器焦点（`:1209-1210`）。
- **键盘流**：`handleReplySearchKey`（`:1181-1195`）在 `Enter` 时 `preventDefault()` 并同步调用 `insertReplyFromPalette()`（`:1191-1194`）；按钮点击也走同一同步方法（`:1002`）。
- **整条回复**：`ensureRowActions`（`:4869-4888`）中 `corner-down-left` 按钮（`:4881-4887`）直接 `editor.replaceRange(this.assistantBlockText(entry), editor.getCursor())`（`:4884`），随后 Notice（`:4886`）；无预览。
- **复制路径**：`navigator.clipboard.writeText(this.assistantBlockText(entry))`（`:4876-4880`）仍复制原始文本到剪贴板，不涉及落盘；文档不应声称复制会被中性化。
- `iconButton`（`:1414-1423`）用同一个 `label` 同时设置 `aria-label` 与 `title`（`:1415`）；`button`（`:1404-1411`）把同步/异步 action 异常转为 `actionError` banner。
- **当前 `markdown.ts` 净化能力**（供文案核对）：`MAX_RICH_MARKDOWN_CHARS = 40_000`（`:4`）；被动代码语言白名单（`:6-14`）；`![[...]]` → `(blocked embed: ...)`（`:43-45`）；图片 → `(blocked image)`（`:81-86,98`）；不安全链接 → `(blocked link)`（`:85`）；不安全引用定义 → `(blocked link reference)`（`:107-113`）；行首 `<` 转义（`:20-22,115`）；非被动围栏改写为 `text`（`:206-210`）；`> 40,000` 字符返回 `{ markdown: raw, inertFallback: true }`（`:169-171`）——插入路径**不能**原样使用该 fallback，需按 plan AC#2 单独安全处理。
- 选择器预览已使用 `renderSafeMarkdown`（`:1166`），即预览本身是净化后的渲染；若插入复用同一净化器，预览与插入内容应基本一致（英文占位标记见 §7）。

## 3. 插入 UX 方案对比与推荐（含精确字符串）

### 3.1 设计约束

- **用户控制写入**：插入由用户显式点击或 Enter 触发；写入通过 `editor.replaceRange` 进入撤销栈（`README.md:48,234`；`ObsidianT3CodeView.ts:1207,4884`）。
- **键盘流**：选择器 `Enter` 立即插入；当前 `insertReplyFromPalette` 同步（`:1197`）。
- **已有反馈**：插入成功已有 Notice；选择器预览已是净化渲染；整条回复无预览。
- **安全目标**：危险构造不得原样落盘；中性化后仍需让用户知道内容被改动，并可 Ctrl+Z 撤销。

### 3.2 方案 A（推荐）：写入前中性化 + 写入后 Notice，无确认框

- **行为**：两条路径都先调用净化/中性化函数，得到安全 Markdown 与 `neutralizedCount`（及超长/降级标志）；`replaceRange` 只接收中性化后的文本；若 `neutralizedCount > 0` 显示带处数的 Notice，否则保留现有 Notice。
- **优点**：保持 Enter 一键插入与同步路径；无新 Modal/异步竞态；包体增量最小（仅文案/计数）；与选择器已有安全预览一致；符合“用户显式操作 + 可撤销 + 事后明确告知”。
- **缺点**：整条回复路径无预览，用户可能先看到 Notice 才知道内容被改写（但内容已安全，且可 Ctrl+Z）；对“确实想保留原始嵌入/HTML”的用户，需要撤销后手动重写（这是安全边界的有意取舍，不提供“原样插入”选项）。
- **精确字符串（中文 UI）**：
  - 无中性化（**保持现有原文**）：
    - 历史回复：`已插入历史回复到当前光标处（Ctrl+Z 可撤销）。`
    - 整条回复：`已插入当前光标处（Ctrl+Z 可撤销）。`
  - 有中性化（`N > 0`）：
    - 历史回复：`已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
    - 整条回复：`已插入当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
  - 仅布尔无计数时的退化文案：
    - 历史回复：`已插入历史回复到当前光标处（已中性化不安全内容，Ctrl+Z 可撤销）。`
    - 整条回复：`已插入当前光标处（已中性化不安全内容，Ctrl+Z 可撤销）。`
  - 超长（`> 40,000` 字符）分支（**待最终契约确认**）：若实现为纯文本安全插入，建议 `已插入历史回复到当前光标处（回复超长，已按安全纯文本插入，Ctrl+Z 可撤销）。` / `已插入当前光标处（回复超长，已按安全纯文本插入，Ctrl+Z 可撤销）。`；若实现为拒绝插入，则用 `回复超过 40,000 字符，未插入；请缩短后重试。`（或按核心实际行为定稿）。`[推测]`
- **为什么保留两个前缀而不统一**：现有测试只断言 `已插入历史回复`（`:2624`），但保留“历史回复/整条回复”区分能说明来源，且不改变无危险场景的用户体验；统一文案没有收益且增加回归风险。现有 Notice 使用 `Ctrl+Z`（ASCII），本轮保持，不引入 `Ctrl/Cmd+Z` 以免与现有 UI 不一致（README 使用 `Ctrl/Cmd+Z`，见 §7）。

### 3.3 方案 B（备选）：发生中性化时先弹 `ConfirmModal` 二次确认

- **行为**：若净化结果需要中性化，先 `await confirmWithModal(...)`；确认后写入，取消则保持选择器打开（或按设计关闭），并显示 Notice。
- **精确字符串（建议）**：
  - 标题：`回复包含不安全内容`
  - 消息（有计数）：`此回复包含 N 处不安全内容（嵌入、图片、可执行或第三方代码块、原始 HTML 或不安全链接）。\n\n继续插入时，这些内容会被中性化，不会按原样写入笔记；插入后仍可用 Ctrl+Z 撤销。`
  - 消息（无计数）：`此回复包含不安全内容（如嵌入、图片、可执行代码块、原始 HTML 或不安全链接）。\n\n继续插入时，这些内容会被中性化，不会按原样写入笔记；插入后仍可用 Ctrl+Z 撤销。`
  - 确认按钮：`中性化并插入`；取消按钮：`取消`（现有 ConfirmModal 默认是 `继续`/`取消`，需显式传 `confirmText`）。
- **成本/风险**：`insertReplyFromPalette` 需改 async，`handleReplySearchKey` 的 Enter 分支需处理 Promise/防重复触发；确认框打开期间目标笔记可能切换，确认后必须重新校验 `target`（现有 `:1202` 校验需在 await 后再做一次）；焦点/关闭语义需调整；`tests/sidebar-view.test.ts:2618-2638` 的点击/Enter 即时断言需更新；`confirmMocks.confirmWithModal` 默认返回 true（`:21-27`），还需补 cancel 路径测试。对包含任一危险构造（如普通 HTML 标签、远程图片）的回复都会多一次确认，摩擦较高；且确认框不提供“原样插入”，实际只是“取消或接受中性化”。
- **结论**：仅在“必须让用户在写入前显式同意内容被改写”成为硬性产品要求时采用；否则方案 A 足够。

### 3.4 方案 C（可选增强）：选择器/按钮的常驻提示

- 选择器底部当前 `↑↓ 选择 · Enter 插入 · Esc 取消`（`:1006`），测试未断言；可加 `· 不安全内容自动中性化`，但窄栏会换行、增加视觉噪音，不推荐默认加入。
- 整条回复按钮 `aria-label`/`title` 来自同一个 `label`（`:1415`），修改会破坏 `tests/sidebar-view.test.ts:979,3276` 的精确查询；如确需提示，可在创建后仅覆盖 `title`（保持 `aria-label` 不变）：`插入整条回复到当前光标处（不安全 Markdown 会先中性化）`，但仅悬停可见且读屏听不到，收益有限，不推荐本轮做。
- 选择器预览 meta（`:1148-1151`）可在选中项需要中性化时追加提示（如 `· 含 N 处不安全内容，插入时将中性化`），但需要把净化计数暴露给预览路径，增加耦合/包体；作为后续可选增强，不纳入本轮最小改动。

### 3.5 方案对比表

| 维度 | A：Notice-only（推荐） | B：ConfirmModal（备选） | C：常驻提示（可选） |
| --- | --- | --- | --- |
| 键盘/操作摩擦 | 低（保持 Enter 即插） | 中高（每次中性化多一次确认） | 低（仅视觉提示） |
| 写入前知情 | 否（写入后 Notice + 可撤销） | 是 | 是（若可见） |
| 实现/包体成本 | 低 | 中（异步、竞态、测试） | 中（预览计数/额外 UI） |
| 测试影响 | 小（保留现有前缀/aria-label） | 大（改同步流程与测试） | 小（footer 未断言）但需新断言 |
| 推荐 | **主方案** | 仅硬性要求时 | 不推荐本轮 |

## 4. README 英中修改建议（含行号与原文/建议文）

### 4.1 基线与约束

- 两版均 **289 行**；标题 26（h1×1 / h2×13 / h3×12）；围栏代码块 4；Configuration/配置表 10 数据行；Troubleshooting/常见问题表 8 数据行 `[亲自验证：PowerShell 统计 + npx vitest run tests/onboarding-surface.test.ts 35/35 通过]`。
- 测试强制：EN/ZH 标题级别序列一致（`tests/onboarding-surface.test.ts:323-331`）、代码块逐字节一致（`:333-338`）、两表行数（`:341-345`）、必需串/禁用串（`:347-398`）、相对链接存在（`:81-104`）、CHANGELOG `[Unreleased]` 必需串（`:400-416`）。行数 289 非测试断言，但为既有轮次惯例；本稿全部为 1 行换 1 行，保持同号同结构。
- 不改：L34（“Nothing written behind your back” 仍成立）、L45（结构化原生编辑）、L153（快速开始）、L206（配置引入）、L232-241 中除 L234/L238 外各条（账号/安全报告/显式发送/`data.json`/网络/库外文件/无遥测）。

### 4.2 建议修改（EN / ZH 同号，均为 1 行换 1 行）

#### L48（Features：Copy or insert replies / 复制或插入回复）

- 原文 EN：
  `- **Copy or insert replies.** Copy a full reply as Markdown or insert it at the editor cursor with \`editor.replaceRange\` (Ctrl/Cmd+Z restores it).`
- 建议 EN：
  `- **Copy or insert replies.** Copy a full reply as Markdown or insert it at the editor cursor with \`editor.replaceRange\` (Ctrl/Cmd+Z restores it); before inserting, the plugin neutralizes unsafe Markdown constructs (embeds, images, executable or third-party code fences, raw HTML, and unsafe links) and shows a notice when it does so.`
- 原文 ZH：
  `- **复制或插入回复。** 以 Markdown 复制整条回复，或通过 \`editor.replaceRange\` 插入到当前光标处（Ctrl/Cmd+Z 可撤销）。`
- 建议 ZH：
  `- **复制或插入回复。** 以 Markdown 复制整条回复，或通过 \`editor.replaceRange\` 插入到当前光标处（Ctrl/Cmd+Z 可撤销）；插入前会先中性化不安全的 Markdown 构造（嵌入、图片、可执行或第三方代码围栏、原始 HTML 与不安全链接），并在发生中性化时给出提示。`

#### L49（Features：History reply picker / 历史回复选择器）

- 原文 EN：
  `- **History reply picker.** Search past assistant replies and insert one into the note without starting a new conversation or sending a message.`
- 建议 EN：
  `- **History reply picker.** Search past assistant replies and insert neutralized Markdown into the note without starting a new conversation or sending a message.`
- 原文 ZH：
  `- **历史回复选择器。** 搜索当前项目的历史助手回复并插入当前笔记，不会新建会话或发送消息。`
- 建议 ZH：
  `- **历史回复选择器。** 搜索当前项目的历史助手回复，并将中性化后的 Markdown 插入当前笔记，不会新建会话或发送消息。`

#### L195（Usage → Streaming, approvals, and replies：Insert at cursor / 插入到光标处）

- 原文 EN：
  `- **Insert at cursor** writes through the editor API, so the change is undoable and shows a confirmation notice.`
- 建议 EN：
  `- **Insert at cursor** neutralizes unsafe Markdown constructs first, then writes the resulting Markdown through the editor API; the change is undoable with Ctrl/Cmd+Z, and a notice confirms the insertion and reports how many constructs were neutralized.`
- 原文 ZH：
  `- **插入到光标处** 通过编辑器 API 写入，支持撤销，并给出成功提示。`
- 建议 ZH：
  `- **插入到光标处** 会先中性化不安全的 Markdown 构造，再将处理后的 Markdown 通过编辑器 API 写入；支持 Ctrl/Cmd+Z 撤销，成功提示会说明插入结果，并在发生中性化时报告处数。`

#### L199（Usage → History and drafts：历史回复命令）

- 原文 EN：
  `- The **搜索并插入历史回复到当前笔记** (*Search and insert a history reply*) command searches assistant replies in the current project, previews sanitized Markdown, and inserts at the captured cursor.`
- 建议 EN：
  `- The **搜索并插入历史回复到当前笔记** (*Search and insert a history reply*) command searches assistant replies in the current project, previews sanitized Markdown, and inserts the neutralized Markdown at the current cursor.`
- 原文 ZH：
  `- 命令面板「搜索并插入历史回复到当前笔记」：搜索当前项目的助手回复、预览安全渲染后的 Markdown，并插入到捕获的光标位置。`
- 建议 ZH：
  `- 命令面板「搜索并插入历史回复到当前笔记」：搜索当前项目的助手回复、预览安全渲染后的 Markdown，并将中性化后的 Markdown 插入到当前光标处。`
- 说明：原文 “captured cursor/捕获的光标位置” 与实现不符——`openHistoryReplyPicker` 打开时只捕获 `{ view, editor, path }`（`:1015`），`insertReplyFromPalette` 在插入瞬间读取 `target.editor.getCursor()`（`:1207`）。若 impl-view 决定改为打开时捕获光标（行为变化，需调整 `tests/sidebar-view.test.ts:2616-2624` 等），则保留 captured/捕获措辞并相应更新测试（报告 81 §1.5、§7.6）。

#### L234（Privacy & security：Default read-only / 默认只读）

- 原文 EN：
  `- **Default read-only; Agent writes need approval.** Notes are resolved through Obsidian's API and the vault file list. The plugin never edits a note on its own: agent writes go only through \`t3c-edit\` proposals you approve in the Diff review (see **Structured native edits** above). You can also insert a reply or a history reply yourself via the editor API; those edits are undoable with Ctrl/Cmd+Z.`
- 建议 EN：
  `- **Default read-only; Agent writes need approval.** Notes are resolved through Obsidian's API and the vault file list. The plugin never edits a note on its own: agent writes go only through \`t3c-edit\` proposals you approve in the Diff review (see **Structured native edits** above). You can also insert a reply or a history reply yourself via the editor API; unsafe Markdown constructs are neutralized before the write, and those edits are undoable with Ctrl/Cmd+Z.`
- 原文 ZH：
  `- **默认只读，Agent 写入必须获批。** 笔记通过 Obsidian API 与 Vault 文件列表读取；插件不会自行改写笔记：Agent 写入只会通过你在 Diff 审阅中批准的 \`t3c-edit\` 提案执行（见上文「结构化原生编辑」）。你也可以主动通过编辑器 API 插入回复或历史回复，这类写入可用 Ctrl/Cmd+Z 撤销。`
- 建议 ZH：
  `- **默认只读，Agent 写入必须获批。** 笔记通过 Obsidian API 与 Vault 文件列表读取；插件不会自行改写笔记：Agent 写入只会通过你在 Diff 审阅中批准的 \`t3c-edit\` 提案执行（见上文「结构化原生编辑」）。你也可以主动通过编辑器 API 插入回复或历史回复；写入前会先中性化不安全的 Markdown 构造，这类写入可用 Ctrl/Cmd+Z 撤销。`

#### L238（Privacy & security：Sanitized rendering / 渲染净化）

- 原文 EN：
  `- **Sanitized rendering.** Assistant Markdown is pre-sanitized and DOM-hardened; executable fences and unsafe embeds are blocked. Very large replies fall back to plain text.`
- 建议 EN：
  `- **Sanitized rendering.** Assistant Markdown is pre-sanitized and DOM-hardened; executable fences and unsafe embeds are blocked. Very large replies fall back to plain text. Replies and history replies are also neutralized before they are inserted into a note.`
- 原文 ZH：
  `- **渲染净化。** 助手 Markdown 会预净化并做 DOM 加固，阻止可执行代码块与不安全嵌入；超长回复降级为纯文本。`
- 建议 ZH：
  `- **渲染净化。** 助手 Markdown 会预净化并做 DOM 加固，阻止可执行代码块与不安全嵌入；超长回复降级为纯文本。回复与历史回复插入笔记前也会先中性化不安全的 Markdown 构造。`

### 4.3 对称性与事实锚点

| 要素 | EN | ZH | 事实依据 |
| --- | --- | --- | --- |
| 中性化对象 | embeds, images, executable or third-party code fences, raw HTML, unsafe links | 嵌入、图片、可执行或第三方代码围栏、原始 HTML、不安全链接 | plan AC#2；`markdown.ts:43-45,81-86,107-113,206-210`；`04-security-privacy-audit.md` R1 `[文档描述]`/`[源码确认]` |
| 插入即 Markdown 到光标 | editor cursor / `editor.replaceRange` / resulting Markdown / at the current cursor | 当前光标处 / `editor.replaceRange` / 处理后的 Markdown | `ObsidianT3CodeView.ts:1207,4884`（`:1207` 插入瞬间读取光标，`:1015` 仅捕获 view/editor/path）；`apply.ts:147` 仅编辑提案 `[源码确认]` |
| 可撤销 | Ctrl/Cmd+Z | Ctrl/Cmd+Z | `editor.replaceRange` 纳入撤销栈；README L48/L234 既有声明 `[文档描述]` |
| 提示/处数 | shows a notice / reports how many constructs were neutralized | 发生中性化时给出提示 / 报告处数 | 推荐 Notice 方案 §3.2（待 impl-view 最终落地）`[推测]` |
| 历史回复预览 | previews sanitized Markdown | 预览安全渲染后的 Markdown | `renderSafeMarkdown` 调用 `:1166-1171`；README L199 既有 `[源码确认]` |
| 隐私边界 | unsafe constructs neutralized before write | 写入前先中性化不安全的 Markdown 构造 | 用户主动写入仍受“用户控制写入”约束；不改变 `t3c-edit` 审批路径 `[源码确认]` |

- 说明：README 的 EN 版不嵌入中文 Notice 原文（现有 EN 版仅对命令名/设置标签加中文+英文注释）；中文版也不逐字引用 Notice，只描述行为，以降低与最终 UI 文案漂移的风险。

## 5. CHANGELOG 建议

### 5.1 主选：`[Unreleased]` → `### Fixed`

现状：`CHANGELOG.md:5` `## [Unreleased]`；`:20` `### Fixed`；`:21-23` 为现有 3 条 Fixed bullet；`:24` 空行；`:25` `## [0.3.2]`。在 `:23` 之后新增 1 行（新 `:24`），空行变 `:25`，`## [0.3.2]` 顺延 `:26`。`[源码确认]`

```markdown
- Inserting a full reply or a history reply into a note now neutralizes unsafe Markdown constructs before the write: embeds, images, executable or third-party code fences, raw HTML, and unsafe links are rewritten or escaped instead of written as raw Markdown, while ordinary Markdown is preserved and the insertion remains undoable with Ctrl/Cmd+Z. When neutralization occurs, the insertion notice reports how many constructs were neutralized.
```

- 选 `### Fixed` 的理由：这是对既有插入行为的漏洞修复/加固（04 R1/SEC-1），不是新功能；与 0.3.0 `### Fixed` 中“Hardened the native edit path…”风格一致。
- 事实核对：两条路径都在 `replaceRange` 前净化（plan AC#1）；构造类别与 `markdown.ts` 既有净化一致；`ordinary Markdown is preserved` 为 plan AC#3；`Ctrl/Cmd+Z` 与 README 一致；无 “verified/tested/实测” 字样；不提及桌面测试。若最终契约只返回布尔值，把末句改为 `When neutralization occurs, the insertion notice reports it.`；若超长分支为用户可见的纯文本插入，可追加 `Oversized replies are inserted as neutralized plain text instead of raw Markdown.`（需先确认最终实现）。`[推测]`

### 5.2 备选：若主循环归入 `### Added`

插在 `CHANGELOG.md:13`（当前最后一条 Added bullet）之后、`:14` 空行之前：

```markdown
- **Neutralized reply insertion**: inserting a full reply or a history reply into a note now neutralizes unsafe Markdown constructs (embeds, images, executable or third-party code fences, raw HTML, and unsafe links) before writing, preserves ordinary Markdown, and reports the neutralized count in the insertion notice; the write remains undoable with Ctrl/Cmd+Z.
```

- 测试兼容：`tests/onboarding-surface.test.ts:400-416` 只检查 `[Unreleased]` 仍含既有必含串（`-VaultPath`、部署/回滚脚本、Community Plugins、SECURITY.md、五门禁），新增 bullet 不影响；`CHANGELOG.md` 无行数/表格对称约束。`[源码确认]`

## 6. 结构与测试约束

### 6.1 `tests/onboarding-surface.test.ts`

- README 对称性（`:319-398`）：
  - 标题级别序列一致且总数 26：h1×1、h2×13、h3×12（`:323-331`）。
  - 围栏代码块逐字节一致（`:333-338`）——本稿不改任何代码块。
  - Configuration/配置表 10 数据行；Troubleshooting/常见问题表 8 数据行（`:340-345`）——本稿不改表格。
  - 必须包含 community URL、自检片段、`-VaultPath` 示例、`SECURITY.md` 链接、`lint:obsidian`、指定标题、`Account required`/`需要账号`（`:347-378`）——本稿不改这些。
  - 禁止串 `3425`、`3773`、`not listed`、`尚未上架`、`未上架`、`file:///`、真实 Vault 绝对路径前缀（字面量见 `tests/onboarding-surface.test.ts:392`）——本稿不引入。
  - 相对链接存在性（`:81-104`）——本稿不新增链接。
- CHANGELOG `[Unreleased]`（`:400-416`）：必须含 `-VaultPath`、`deploy-obsidian.ps1`、`rollback-obsidian.ps1`、`Community Plugins`（不区分大小写）、`SECURITY.md` 与五门禁；新增 bullet 不改这些。
- 基线实测：`npx vitest run tests/onboarding-surface.test.ts` → 1 file / 35 tests passed `[亲自验证]`。

### 6.2 UI 测试约束

- 不要改 `插入整条回复到当前光标处` 的 `aria-label`/`title`：`tests/sidebar-view.test.ts:979,3276` 以 `[aria-label="插入整条回复到当前光标处"]` 精确查询；`iconButton` 同源设置二者（`ObsidianT3CodeView.ts:1415`）。
- 保持 `已插入历史回复` 前缀：`tests/sidebar-view.test.ts:2624` 在点击 `.t3c-rp-insert` 后 `await flush()` 并断言最后 Notice `toContain('已插入历史回复')`；方案 A 的带处数文案保留此前缀。
- `目标笔记已切换`（`:2657,:2819`）与搜索框 placeholder/aria-label（`:3316-3317`）已断言，本稿不改。
- 命令名 `搜索并插入历史回复到当前笔记` 由 `tests/smoke.test.ts:208` 精确断言，不改。
- `confirmWithModal` 在 `tests/sidebar-view.test.ts:21-27` 被 mock 为 `async () => true`；若采用方案 B，需补 `confirmMocks.confirmWithModal` 调用/取消断言，并处理异步插入后的目标切换与焦点。
- 未断言项：选择器底部提示（`:1006`）、可见按钮 `插入当前光标处`（`:1002`）、`已插入当前光标处`（`:4886`）、`已复制 Markdown。`（`:4879`）、`请先打开要插入内容的 Markdown 笔记。` 完整串（仅 `toContain`）、`当前项目还没有可插入的历史回复。`、`无匹配回复，试试其他关键词。`、`未选择回复`。

### 6.3 建议新增测试（供 r10-impl-view / r10-impl-core）

1. 整条回复含危险 Markdown（如 `![[Secret]]`、`![x](https://evil/p.png)`、` ```dataviewjs `、`<script>`、`[x](javascript:alert(1))`）时：`replaceRange` 收到中性化文本而非原文；Notice 匹配 `已插入当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`（或按最终计数/文案）。
2. 历史回复含危险 Markdown 时：`replaceRange` 收到中性化文本；Notice 匹配 `已插入历史回复到当前光标处（已中性化 N 处不安全内容，Ctrl+Z 可撤销）。`
3. 普通 Markdown 回复：`replaceRange` 内容与原文一致；Notice 仍为既有原文 `已插入历史回复到当前光标处（Ctrl+Z 可撤销）。` / `已插入当前光标处（Ctrl+Z 可撤销）。`
4. 超长（>40,000 字符）回复：按最终契约断言安全结果与 Notice。
5. 目标笔记切换：仍取消插入、不调用 `replaceRange`、Notice 含 `目标笔记已切换`。
6. 可选文档契约测试：README 含 `neutralizes unsafe Markdown constructs` / `中性化不安全的 Markdown 构造`；CHANGELOG `[Unreleased]` 含 `neutralizes unsafe Markdown` 与 `insertion notice`（沿用既有文档契约测试模式，防漂移）。

## 7. 开放问题

1. **计数语义**：核心净化器返回“中性化处数”还是布尔值？处数按构造出现次数、类别数，还是仅 `changed`？HTML 转义按标签还是按行首 `<` 计数？围栏改写是否计 1 处？超长 fallback 是否计入或单独标志？在最终契约确定前，Notice 的 `N 处` 与 README/CHANGELOG 的 “how many constructs were neutralized” 需与核心对齐；若仅布尔，采用 §3.2 退化文案并改 README/CHANGELOG 相应措辞。
2. **超长（>40,000 字符）行为**：plan AC#2 只要求不得原样写入；最终是安全纯文本插入、转义 Markdown，还是拒绝插入？不同选择影响 Notice、README L238/CHANGELOG 是否需补一句，以及测试断言。
3. **内联 Dataview JS / 社区插件 postprocessor**：plan AC#2 提到 `` `$=` ``；当前 `markdown.ts:118-160` 原样保留行内代码 span。若最终插入净化器额外处理行内 Dataview JS/插件语法，README 的构造列表应补 “inline Dataview JS”/“行内 Dataview JS”；若未处理，文档不得声称覆盖。04 报告 §5 也把社区插件 postprocessor 列为未验证项。
4. **预览与插入一致性**：选择器预览走 `renderSafeMarkdown`（`:1166`），插入应走同一净化器，使预览看到的中性化形式与写入一致；若两条路径输出不同（例如预览仅 DOM 加固、插入额外转义），用户可能困惑。另：现有净化占位标记为英文（`(blocked embed: ...)`、`(blocked image)`、`(blocked link)`、`(blocked link reference)`），中文 UI 下插入文本也会包含这些英文标记；是否后续本地化需另立任务（会牵动 `markdown.ts` 渲染与测试）。
5. **`Ctrl+Z` vs `Ctrl/Cmd+Z`**：现有 UI Notice 固定写 `Ctrl+Z`（`:1208,:4886`），README 写 `Ctrl/Cmd+Z`（L48/L234）。本轮保持 UI 既有写法以免文案/测试漂移；可在后续统一为 `Ctrl/Cmd+Z`（macOS 正确性）。
6. **是否采用方案 B**：若主循环/产品要求写入前显式确认，需要定稿 §3.3 文案、扩展 `requestConfirmation` 或直接调用 `confirmWithModal`、把插入改异步并处理确认期间目标切换/焦点/重复触发；同时更新 `tests/sidebar-view.test.ts` 的即时断言与 `confirmMocks` 用例。
7. **文档范围**：plan L25 只允许 `r10-impl-docs` 改 `README.md`、`README.zh-CN.md`、`CHANGELOG.md`；`docs/ARCHITECTURE.md:126`（“点击‘插入当前光标处’：调用 `editor.replaceRange(content, cursor)`…”）与 `docs/PRD.md:66`（F-07）仍准确但未提中性化，可作为后续文档同步项；`docs/STATUS.md` 由主循环按铁律 15 更新。
8. **桌面实测缺口**：本轮未在隔离 Obsidian 测试库实测 Notice 在窄栏的换行/停留时长、选择器预览与插入文本的视觉一致性、以及真实危险回复的端到端插入；文档/CHANGELOG 不得声称“已验证/实测”。
9. **复制路径**：`复制整条回复 Markdown` 仍复制原始文本（`:4876-4880`），不经中性化；README 保留“复制为 Markdown / 插入时中性化”的区分，避免用户误以为剪贴板内容也被处理。
10. **EN README 是否引用中文 Notice**：建议只描述行为（现有 EN 版仅在命令名/设置标签处附中文），不逐字引用 `已插入…`，避免中文 UI 文案微调导致双语文档漂移；若主循环希望 EN 版展示确切 Notice，可在 L195 追加英文意译或中文引用+注释。
11. **光标语义（文档修正 vs 行为修正）**：README L199 原文 “captured cursor/捕获的光标位置” 与实现不符（`:1015` 仅捕获 view/editor/path，`:1207` 插入瞬间读取光标；报告 81 §1.5）。本稿 L199 建议改为 “current cursor/当前光标处”。若 impl-view 决定改为打开时捕获光标（行为变化，需调整 `tests/sidebar-view.test.ts:2616-2624` 等），则改用 captured/捕获措辞。`docs/STATUS.md:230` 历史条目同样写「写入捕获光标」，但属历史记录且不在 r10-impl-docs 范围。
12. **错误横幅残留（可选一致性）**：历史回复插入成功时不清除既有 `actionError`，整条回复插入会清除（`ObsidianT3CodeView.ts:4885` 对比 `:1197-1211`；报告 81 §4.5）；可作为顺手 UX 修复，但不属本轮文案必需项。
