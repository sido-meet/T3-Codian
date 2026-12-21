# 05 · 产品 UX 与可访问性审计（2026-12-20）

- 基线：`origin/main` @ `510c56c`（release `0.3.2`），分支 `feat/autonomous-dev`
- 证据等级：**[测]** 测试/单测已断言；**[源]** 源码/样式直接确认；**[假]** 需真实 Obsidian 渲染或读屏器验证

## 1 范围与方法

- 静态阅读：`src/ui/ObsidianT3CodeView.ts`（4982 行，语义分段）、`src/ui/{sidebar-model,markdown,edit-review-modal,confirm-modal,edit-audit-modal,note-attachments,history-replies,session-snapshot}.ts`、`styles.css`（1892 行）、`src/settings-tab.ts`、`src/main.ts`（命令/入口）。
- 测试阅读：`tests/sidebar-view.test.ts`（3464 行，40 个用例）、`tests/sidebar-model.test.ts`、`tests/edit-review-modal.test.ts`。
- 未启动 Obsidian、未读真实 Vault、未改源码/测试/配置。
- 评估维度：IA 与核心工作流步骤、键盘/焦点、ARIA、240/300/480/600px 宽度、深浅主题、弹层视口、空/错误态、草稿保护、历史搜索、多标签、审批/撤销、中英文文案、内联/静态样式。

## 2 发现（按严重度）

### F1【高】关闭标签页直接丢弃未发送草稿，无确认也无暂存
- 影响：用户在标签里写了长 prompt/挂了引用后点 `×` 或中键关闭，内容永久丢失；仅切换会话有 `stashedDrafts` 保护。
- 证据：`closeTab` 直接 `splice` 并 `abortTab/releaseTabThreadDetail`，不检查 `tab.draft` 也不写 `stashedDrafts`（`src/ui/ObsidianT3CodeView.ts:1509-1527`）；中键关闭同路径（`:4461-4466`）；切换会话的暂存逻辑在 `:2196-2230`，测试仅覆盖切换场景（`tests/sidebar-view.test.ts:2380-2448`）[源][测]。
- 建议：关闭含非空草稿/引用的标签时弹出 `confirmWithModal`（可加「暂存到其他标签并关闭」）；或在同项目其它标签的草稿提示条中保留可恢复副本。

### F2【高】配置类连接错误只给「重试」，没有「打开设置」下一步
- 影响：首次配置缺 `projectPath`/`projectId`/`cliPath` 时，首屏错误横幅只有「重试」与可能隐藏的外链，用户需自行翻到 Obsidian 设置空白位置，直接卡住核心工作流第 1 步。
- 证据：横幅动作仅 `重试` + `在 T3 Code 中打开 ↗`（`ObsidianT3CodeView.ts:754-756`）；`resolveStatusBanner` 对错误只设 `showRetry: true`、无 settings 动作（`sidebar-model.ts:400-420`）；配置错误来源：`resolveWorkspacePaths`（`:2750-2763`）、`validateCliProjectBinding`（`:2913-2920`）、`check`（`:2937-2944`）；对比用量/权限弹层已有「打开设置」（`:2565, :2733`）[源]。
- 建议：错误横幅增加「打开插件设置」按钮（`openPluginSettings()` 已实现于 `:1579-1586`），并对未配置项给出具体字段名。

### F3【中】240px 窄栏：上下文模式菜单按视口宽度计算，可能被侧栏裁切
- 影响：narrow 侧栏 240px 时，菜单宽 `min(250px, 78vw)`（桌面窗口 78vw 远大于 250），250px 菜单从按钮左侧展开并整体左对齐，右侧超出 `.t3c-chat-col { overflow: hidden }` 被裁切，选项描述不可读。
- 证据：`styles.css:1434-1448`（宽度）与 `:17-25`（裁剪容器）；模式切换按钮位于 `.t3c-context-mode-shell` 左端（`ObsidianT3CodeView.ts:3907-3927`）[源][假]。
- 建议：宽度改为相对容器（如 `min(250px, calc(100% - 8px))` 并按 `is-narrow` 收紧）或允许向右翻转；补充 240px 渲染测试。

### F4【中】窄栏模型弹层忽略 JS 视口适配变量，短视口可能向上溢出
- 影响：`fitPopoverToViewport` 计算 `--t3c-popover-max-height` 防止弹层顶出侧栏；但 narrow 下 `.t3c-model-popover` 用更高特异性规则覆写 `max-height: min(420px, 72vh)` 且内部列还有 190/160/96px 上限，在高度 <600px 的侧栏/分屏中弹层可越过顶部边界。
- 证据：`styles.css:779-786` 覆写 vs `:588-594` 使用变量；`ObsidianT3CodeView.ts:1558-1571`；调用时机 `:1611` [源][假]。
- 建议：narrow 下改为 `max-height: min(420px, 72vh, var(--t3c-popover-max-height, 100%))`，内部列表用 `flex` 收缩而非固定 px；在短视口测试中验证。

### F5【中】标签徽标状态仅靠颜色、无 ARIA，且整体重建导致键盘焦点丢失
- 影响：色弱/读屏用户无法分辨 running/待审批/失败/未读标签；键盘用户聚焦标签按钮时一旦后台标签状态变化（流式输出很频繁）`tabBadgesEl.empty()` 重建 DOM，焦点掉到 body。
- 证据：`renderTabBadges` 每次签名变化整区清空重建（`ObsidianT3CodeView.ts:4411-4467`，签名含 status/unread）；徽标只设 `data-tab-status`、无 status 文本或 role（`:4424-4433`），容器无 `tablist`；样式仅边框颜色（`styles.css:288-291`）；对比会话行圆点有 `aria-label`（`:2049-2052`）[源]。
- 建议：选择按钮加 `role="tab"` + `aria-selected`、状态写入 `aria-label`/视觉文本或图标；重建后按 `activeElement` 位置恢复焦点；或做 diff 更新。

### F6【中】上下文模式菜单键盘不可用且关闭丢焦点
- 影响：键盘用户按 Enter/点击打开菜单后焦点仍在按钮，无方向键导航；Esc 关闭后 `renderContextInspector()` 重建按钮，焦点丢失。
- 证据：菜单渲染无 `tabindex`/按键处理（`ObsidianT3CodeView.ts:3926-3943`）；Esc 分支只置 `contextModeMenuOpen=false` 并重渲染（`:1240-1246`）；对比 `@` 提及（`:847-874`）、模型弹层（`:2474-2485`）、历史回复（`:1152-1166`）已有 roving 键盘模式[源]；
  `tests/sidebar-view.test.ts:801-803` 仅测 `aria-expanded`，无方向键/Esc 焦点断言[测]。
- 建议：打开后聚焦当前选中项，支持 ArrowUp/Down/Home/End、Tab 循环、Esc 关闭并 `modeBtn.focus()`；`role="menu"` 子项补 `aria-labelledby`。

### F7【中】流式回复与审批卡没有可访问播报
- 影响：读屏用户不知道新回复何时完成、是否需要审批；待审批卡片出现在输入框上方且无 live region、不抢焦点。
- 证据：`messagesEl` 为 `role="log" aria-live="off"`（`ObsidianT3CodeView.ts:669`）；`approvalAreaEl` 无 `aria-live`/`role="status"`（`:673, :4307`）；完成态无单独 polite 播报；回复渲染完成后无焦点/公告（`:4949-4981`）[源][假]。
- 建议：增加隐藏 polite 状态区，在 run 完成/失败、待审批新增时播报（如「回复完成」「有 1 项待审批，按 Alt+Shift+A 查看」），并保留会话可读摘要；需 NVDA/VoiceOver 实测。

### F8【中】弹层声明 `role="dialog"` 但无焦点约束与 `aria-modal`
- 影响：Tab 可从弹层穿到背景按钮，读屏器不会隔离背景；关闭后依赖 `restoreFocus` 正确调用。
- 证据：7 个 popover 均 `role='dialog' tabindex='-1'` 无 `aria-modal`/trap（`ObsidianT3CodeView.ts:689-721`）；仅 `replyPaletteEl` 声明 `aria-modal="true"` 但同样无 trap（`:942-945`）；Esc 焦点恢复已实现且测试覆盖（`:1655-1688`；`tests/sidebar-view.test.ts:956-961`）[源][测]。
- 建议：统一为轻量非模态语义（`role="dialog"` 保留 + 点击外/ Esc 关闭）或加焦点循环与背景 `inert`；至少为 reply palette 补 trap。

### F9【中】残留一处内联 `style` 属性（宽度进度条）
- 影响：违反 Obsidian 目录「避免内联样式」精神与主题/审查一致性；`eslint:obsidian` 当前规则未拦截 `attr` 内 `style`。
- 证据：`attr: { style: \`width:${...}%\` }`（`ObsidianT3CodeView.ts:3980`）；全仓无其他 `.style.` 写入，仅 4 处 `setCssProps` 自定义属性（`:1305, :1559, :1569, :3417`），CSS 全量在 `styles.css` 静态定义[源]。
- 建议：改用 `setCssProps({ '--t3c-context-fill': ..., ... })` 或 CSS 类/属性选择器，并在 `eslint.obsidian.config.mjs` 增补对 `attr.style` 的检查。

### F10【低-中】历史回复选择器关闭后焦点回到聊天输入框而非发起笔记
- 影响：从命令面板在笔记中触发「搜索并插入历史回复」，Esc/取消后用户被带到侧栏 draft，原编辑器光标上下文丢失（需再点回笔记）。
- 证据：`closeReplyPalette(restoreFocus=true)` 固定 `this.draftEl.focus()`（`ObsidianT3CodeView.ts:1184-1202`）；入口为命令（`src/main.ts:168-172, 212-220`）；插入成功后正确回焦编辑器（`:1181`）[源]。
- 建议：打开前记录 `doc.activeElement`（或 `replyTarget.editor`），关闭时优先恢复；同时 reply 搜索框 `aria-expanded="true"` 在无结果时应为 `false`（`:958`）。

### F11【低-中】中英文与内部枚举值混用；10–11px + `--text-faint` 小字偏多
- 影响：界面读起来割裂、专业术语未本地化，小字低对比在深浅主题下均可读性差。
- 证据：`SESSIONS`（`:935`）；思考度 `Low/Medium/High/Max`（`sidebar-model.ts:69-77`）与「思考」同框；审批风险 `风险：high`（`:4312`）、编辑审查 `风险 high` 与 `proposal.kind` 原值（`edit-review-modal.ts:57-58`）；上下文 `kind · trust`（`:4010`）、会话 `session.status`（`:4080`）、provider `status`（`:1729`）；10–11px 文本与 `--text-faint` 大量用于说明（`styles.css:1471, 1613, 1651, 1702-1711, 1785-1793`）[源][假]。
- 建议：统一中文标签映射（复用 `RUNTIME_MODES`/`formatAgentLabel` 模式），`faint` 仅用于非关键装饰；关键说明至少 12px 并做亮/暗对比度抽检。

### F12【低-中】助手消息操作（含编辑审阅入口）仅悬停可见
- 影响：桌面用户不知道回复下可复制/插入/「审阅 N 个编辑提案」；键盘可达但视觉上不可见直至聚焦。
- 证据：`.t3c-msg-actions` 在 `@media (hover:hover)` 默认 `opacity: 0`，仅 hover/focus-within 显示（`styles.css:142-153`）；按钮在 `ensureRowActions` 创建（`ObsidianT3CodeView.ts:4754-4773`）[源][假]。
- 建议：编辑提案审阅按钮常显（含数量徽标），复制/插入可保留低透明度常显。

### F13【低】空态/分组/启动动作的反馈与下一步不完整
- 证据：历史无结果只显示「无匹配会话。」、无清除搜索/切回按钮（`:2036`）；宽栏搜索输入无 Esc 收起（`:923-927`）；已有草稿时点 starter chip 只 `focus` 不提示原因（`:4624-4627`）；分组切换按钮「时间」/「时间 ▾」无 `aria-label`/`aria-pressed` 且「时间/Inbox」中英混排（`:697-698, 936, 1968-1974`）；窄栏「新开标签页」与「当前标签新建会话」两个无文字图标相邻易混（`:735-736`）；宽栏 resizer 缺 Home/End 快捷（`:1335-1340`）[源]。
- 建议：空态补操作按钮、starter 冲突给 Notice、分组按钮加可访问名与状态、resizer 支持 Home/End。

### F14【正向/已确认】值得保留的实现
- Esc 关闭弹层并恢复触发按钮焦点（`tests/sidebar-view.test.ts:956-961`[测]）；`@` 提及键盘选择、`aria-expanded`/`aria-activedescendant`、重复引用去重（`:3103-3194`[测]）；历史回复 combobox/listbox 键盘与 `aria-activedescendant`（`:2578-2712`[测]）；turn pill `aria-expanded` 与重渲染后焦点保持（`:3196-3252`，实现 `:4271-4280`[测]）；`prefers-reduced-motion`（`styles.css:164-166`）；布局断点 300/600 单测（`tests/sidebar-model.test.ts:25-37`[测]）；权限芯片与当前笔记按钮可访问名（`:4671-4675, :4482-4490`，测试 `:2320-2355, :3005-3030`[测]）；草稿快照防抖+关闭 flush（`:2829-2897`）。

## 3 快速改进 vs 较大项

- 快速（1–3 h，低风险）：F2 横幅「打开设置」+ F9 去内联样式 + F3 菜单宽度 + F4 弹层 `max-height` 合并 + F13 小文案/aria + F11 枚举映射表。
- 中等（0.5–1 d）：F1 关标签草稿保护（含测试）+ F5 标签 ARIA/焦点保持 + F6 菜单键盘 + F10 焦点恢复 + F12 操作常显。
- 较大（需真机验证）：F7 live region/审批播报、F8 焦点陷阱/背景 inert、F11 对比度与字号体系梳理、整体窄栏 IA（消息区与 composer 高度占比）。

## 4 建议 BACKLOG 任务（1–5 分；Priority = 价值×范围×证据×契合 / (开发+维护+风险)）

| # | 任务 | 价值 | 范围 | 证据 | 契合 | 成本 | 维护 | 风险 | Priority |
|---|------|-----|-----|-----|-----|-----|-----|-----|----------|
| B1 | 错误横幅「打开设置」与配置引导（F2） | 5 | 4 | 5 | 4 | 1 | 1 | 1 | **133.3** |
| B2 | 关标签草稿保护：确认/暂存 + 回归测试（F1） | 5 | 3 | 5 | 4 | 2 | 1 | 2 | **60.0** |
| B3 | 可访问性补齐：标签 ARIA/焦点、菜单键盘、dialog 焦点（F5/F6/F8/F10） | 4 | 4 | 5 | 5 | 3 | 2 | 2 | **57.1** |
| B4 | 窄栏弹层视口适配：菜单宽度、模型弹层 max-height、240px 渲染测试（F3/F4） | 4 | 3 | 5 | 4 | 2 | 1 | 2 | **48.0** |
| B5 | 文案/枚举本地化与字号对比度治理（F11/F13） | 3 | 4 | 4 | 4 | 2 | 1 | 1 | **48.0** |
| B6 | 流式完成/审批卡可访问播报 + 快速跳转（F7） | 4 | 3 | 3 | 5 | 2 | 1 | 2 | **36.0** |
| B7 | 助手行操作与编辑审阅入口常显/提示（F12） | 3 | 2 | 4 | 3 | 1 | 1 | 1 | **24.0** |

建议第 1 轮优先 B1（最小改动、解除首运行阻塞），随后 B2/B4。

## 5 未验证问题（需真实 Obsidian + 隔离测试库）

1. 240/300px 侧栏下 composer 工具栏、上下文检查器、提示条堆叠后消息区实际可用高度（短侧栏/分屏）。
2. F3 菜单裁切量、F4 短视口模型弹层是否真溢出（均为 CSS 计算推断）。
3. 深浅主题下 `--text-faint` 10–11px 文本、`--color-orange` 警告、`--background-modifier-border` 的分隔线的 WCAG 对比度（Obsidian 主题差异大）。
4. 读屏器（NVDA/VoiceOver）对 `role=log aria-live=off`、审批卡出现、弹层 `role=dialog` 的实际播报与焦点顺序。
5. Windows 桌面触摸/无 hover 场景下消息操作显示规则与按钮点击目标（24px 图标按钮尺寸 vs 触摸目标建议 44px）。
6. 宽栏 600px 时的 3 列模型弹层列宽（models 列实际可用宽度）与长模型名截断可读性。
7. 中英文混排下窄栏文本溢出/换行（如「关系 1 跳（切换前预检成本）」按钮在 240px 内宽度）。
8. 真实 Obsidian Modal 内 `EditReviewModal` / `ConfirmModal` 焦点初始位置与 Tab 循环（依赖 Obsidian 运行时实现，测试为 fake DOM）。
