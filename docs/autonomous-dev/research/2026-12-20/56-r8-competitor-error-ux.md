# 56 · 错误横幅与可操作错误 UX（BL-004）— 竞品 / 规范综合（2026-12-20）

- 范围：为 BL-004（配置/连接错误横幅）提供动作、字段指引、高风险措辞、按钮顺序与可访问性依据；只读，不改源码/测试/配置。与报告 52（视图层机械接线）互补，不重复其 contract/测试清单。
- 证据：`[亲自验证]`＝本轮读取本仓源码/测试；`[文档描述]`＝公开规范或第 1 轮报告转述的竞品源码/文档（WebFetch 被网络策略拦截，公开页仅经 WebSearch 摘要核对，访问 2026-12-20）；`[推测]`＝需隔离库/读屏实测。
- 来源：WAI-ARIA APG Alert Pattern https://www.w3.org/WAI/ARIA/apg/patterns/alert/ ；GOV.UK Error message https://design-system.service.gov.uk/components/error-message/ ；NN/g Error-Message Guidelines https://www.nngroup.com/articles/error-message-guidelines/ ；本仓报告 05、10–14、26、52。

## 1 最佳实践综合

- **原因 + 修复动作，用用户语言并指向具体字段**：GOV.UK 要求说明“哪里错、怎么修”并把错误与字段关联；NN/g 要求平实语言、精确描述、不用晦涩码/实现细节、给出可立即执行的解法或捷径 `[文档描述]`。
- **逐状态恢复契约**：Copilot 4.2 对每种失败状态定义行为与恢复动作、失败不静默回退；“设置已改 → 重载”点名受影响 Agent（报告 10 §2–3）`[文档描述]`。
- **结构化分类 + 排障路径**：Claudian 将错误分为 config/auth/transport/process/provider 并标注可恢复性（报告 12 §2.1）；只有 Notice+console 被列为 Text Generator 的弱点（报告 12 §3）`[文档描述]`。
- **风险选项需知情**：Copilot “always allow” 悬停说明规则名/保存位置/有效期（报告 10 §2）；T3-Codian 不应提供 YOLO 式一键放宽（报告 12/13）`[文档描述]`。
- **实时区语义**：`role="alert"`＝assertive/atomic；alert 不得移动焦点、不得要求聚焦才能关闭（需焦点用 `alertdialog`）；避免自动消失；页面加载后动态注入才会播报（WAI-ARIA APG）`[文档描述]`。

## 2 本仓现状（`[亲自验证]`）

- 横幅容器 `role="status"`，内含文本 + `.t3c-banner-actions`（重试按钮 → 外链）（`ObsidianT3CodeView.ts:773-778`）；`.t3c-banner-actions` 无 `flex-wrap`（`styles.css:428`）。`resolveStatusBanner` 无设置动作字段（`sidebar-model.ts:380-461`）；`ready && error` 分支 `showRetry:false`（`:415-420`）；`fallback-cli` 保留重试（`:453-459`）。
- `openPluginSettings()` 已存在，仅 `open()` + `openTabById(id)`（`ObsidianT3CodeView.ts:1601-1608`）；保存设置 → `backendChanged()` → `check()`（`main.ts:71-101`、视图 `:1423-1428,:1502`），横幅自动重评，无需新机制。
- 配置错误来源：`resolveWorkspacePaths`（`:2775-2792`）、`validateCliProjectBinding`（`:2940-2948`）、`check`（`:2950-3013`）、`rpc-backend.ts:1024-1028`、`cli.ts:65`、远程 URL 校验（`settings-tab.ts:65-68`，仅 Notice `:82-85`）。文案未用设置页字段全名（「T3 服务地址（可选）」「T3 CLI 路径」「T3 项目目录」「T3 项目 ID」「后端连接模式」见 `settings-tab.ts:24-48`）；README 英中排障表逐字引用实际报错（报告 26）`[文档描述]`，测试亦断言原文（如 `tests/sidebar-view.test.ts:982`）。
- Vault 拦截：`blocksVaultMessage` 写“高风险开关”（视图 `:4624-4627`、`backend-manager.ts:351`），设置页全名为「允许在知识库目录使用非「需要审批」权限（高风险）」（`settings-tab.ts:50-51`）；视图 `:2741` 提示“或在设置中开启高风险开关”未说明后果。仅 CLI 模式经 `connectCliOnly()` 仍置 `fallback-cli`（`backend-manager.ts:203-210,228-236`），故 CLI-only 拦截也显示重试（`sidebar-model.ts:433`），但重试只会再次 CLI-only 连接，无助于解除拦截。
- 测试约束：`tests/sidebar-view.test.ts` 11 处把 `.t3c-banner-actions` 首个 `button` 当重试点击（1055,1263,1382,1386,1390,1858,1876,1889,2037,2325,2371）`[亲自验证]`；报告 52 已据此建议 DOM 顺序 `重试 → 打开设置 → 外链`。

## 3 对 BL-004 的建议

- **Must 1 — 动作分类：配置类同时给「打开设置」+「重试」，瞬态错误保留仅「重试」。** 与报告 52 的 `showSettings` 契约一致（`!ready`、`fallback-cli`、CLI-Vault 提示为 true；`reconnecting`/不确定发送/`threadError`/等待/失败为 false）。重试在配置类必须保留：项目未在 T3 Code 注册、服务未启动、协议版本过旧等修复发生在 T3 外部，保存设置后或外部修好后仍需（或自动）重连；仅 CLI 模式拦截时重试无效，应把「打开设置」作为主操作（重试可隐藏或降为次要）。`ready=true` 时的配置错误落通用 `error` 分支（报告 52 已知边界）建议交给类型化错误分类（R8-FU1/并入 BL-014），不在 view 里按文案猜。依据：GOV.UK/NN/g（错误要可修）、报告 10 逐状态恢复契约、报告 12 `classifyClaudeError` typed-first 思路 `[文档描述]`。
- **Must 2 — 字段指引用“附加 hint + 按钮可访问名”，不改写原报错句。** 映射：`请输入 T3 项目绝对路径。`/`无法访问 T3 项目目录。`/`请使用当前知识库目录，或选择与知识库分离的项目。` →「T3 项目目录」；`请在插件设置绑定…项目 ID。`/`当前目录解析到了其他项目…` →「T3 项目 ID」；`无法运行 T3 CLI，请检查插件设置中的 CLI 路径。` →「T3 CLI 路径」；服务未发现 / 降级原因含地址 →「T3 服务地址（可选）」；远程配对失败 → 配对码/服务地址。字段名与 `settings-tab.ts:35-48` 全名一致；按钮可见文字保留「打开设置」，`aria-label` 可带字段（如“打开设置：T3 项目 ID”，满足 label-in-name）。只加 hint 可避免改写报错导致 README 英中事实表与既有断言失配（报告 26）。内部名（如 `server-runtime.json`）留在排障文档，不进主句（NN/g）`[文档描述]`。
- **Must 3 — 高风险设置只作为“接受风险”的备选，且用设置页全名 + 后果。** 文案先给安全路径（恢复 RPC / 改为「RPC 优先 + CLI 降级」），随后才写：`若你接受 Agent 可能未经逐项确认直接修改知识库笔记的风险，可在插件设置开启「允许在知识库目录使用非「需要审批」权限（高风险）」`。横幅不提供“开启高风险/信任并继续”按钮，只给「打开设置」，让用户读完设置描述后手动切换（设置页简述见 `settings-tab.ts:50-51`）；禁止“即可解除/解锁/跳过审批”等句式；统一 `:2741`、`:4624-4627` 与 `backend-manager.ts:351` 的措辞。依据：报告 10（决策点披露规则名/位置/后果）、报告 12/13（避免一键放宽/YOLO 化）`[文档描述]`。
- **Must 4 — 固定按钮顺序 + 分离实时区。** DOM/视觉顺序固定 `重试 → 打开设置 → 在 T3 Code 中打开 ↗`；配置类以样式突出「打开设置」而不改位置（保 11 处测试与肌肉记忆；若 UX 评审改要设置置首，须同步改测试并定义按类别顺序）。横幅容器保持非 live，文本用 `role="alert"`（error）/`role="status"`（warning），动作按钮放实时区之外，不抢焦点、不自动消失；`.t3c-banner-actions` 建议补 `flex-wrap: wrap; min-width: 0` 防 240px 溢出（`styles.css:428`，`[推测]` 需实测）。依据：WAI-ARIA APG `[文档描述]`；现状整个容器 `role="status"` 会把 error 也按 polite 播报且按钮在 live 区内。
- **Should — 打开设置后定位到字段；Nice — 死胡同兜底不变量。** `openTabById` 只开页签（`:1601-1608`），可在 `settings-tab.ts` 给相关 `Setting` 行加类/id，打开后滚动并短暂高亮（需隔离库验证 `[推测]`）；不做时至少 hint 给出字段全名。失败/待处理分支在 `safeLink` 被抑制时无动作（`sidebar-model.ts:437-452`）：保留明确文字去向，并加断言“error 横幅必有重试/设置/外链或明确下一步文案”。

## 关键要点

- 配置类错误应「设置 + 重试」并存；瞬态错误（重连、不确定发送、订阅失败）只保留重试，不显示设置；动作分类以错误来源/类型为准，不靠 view 猜文案。
- 字段指引用附加 hint + 按钮 `aria-label`，保留原报错句，避免牵动 README 英中事实表与既有测试断言；设置项名称必须与 `settings-tab.ts:35-48,50-51` 逐字一致。
- 高风险开关只能作为“接受风险”的备选，写明后果与设置项全名，绝不提供横幅一键开启；仅 CLI 模式 Vault 拦截当前重试无效，应以「打开设置」为主操作。
- 按钮固定顺序为 `重试 → 打开设置 → 外链`（与报告 52 及 11 处测试选择器一致）；错误文本单独 assertive 实时播报、按钮在 live 区外且不抢焦点。
- 当前 `role="status"` 容器会把 error 当 polite 播报且动作按钮处于 live 区，是易被忽略的可访问性缺口；240px 换行与读屏行为尚需隔离库实测。

## 建议 Backlog（U/I/E/F/D/M/R，Priority = U×I×E×F/(D+M+R)）

| 项 | 内容 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-004（口径细化） | 配置类横幅「打开设置」+ 字段 hint + Vault 高风险措辞统一 + 固定顺序/回归测试（并入报告 52 方案） | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 首屏配置错误阻塞核心工作流；附加 hint 与措辞改动小且可测 |
| 候选 R8-NEW1 | 错误横幅分离实时区：error 文本 `role="alert"`、warning `role="status"`，动作按钮移出 live 区并做隔离库读屏实测 | 4 | 3 | 0.8 | 4 | 1 | 1 | 1 | **12.80** | 现状 error 按 polite 播报且按钮在 live 区，属实证可定位的 a11y 缺口；收益受实测验证限制 |
| 候选 R8-NEW2 | 设置页字段深链/高亮：`openPluginSettings(field)` 打开后滚动并短暂标记目标选项 | 3 | 3 | 0.8 | 4 | 2 | 1 | 1 | **7.20** | 降低长设置页查找成本；依赖 Obsidian 版本行为，先列可选优化 |

## 待验证问题

1. 240/300px 侧栏下 `[重试][打开设置]`（及可能的外链）在 `.t3c-banner` 的换行与点击目标大小，是否需 `flex-wrap` 或更短按钮文案（`styles.css:413-428` 推断）。
2. `openTabById(this.plugin.manifest.id)` 在 Obsidian 1.13+/1.15.x 的实际打开/聚焦行为，以及非声明式设置页下滚动/高亮字段的可行性与版本差异。
3. NVDA/VoiceOver 对动态切换 `role=alert`/`role=status` 文本与按钮显隐的实际播报（是否重复播报、是否打断输入），须在隔离测试库验证。
4. 是否允许改写横幅主报错句（会牵动 README 英中排障表与测试断言）；若只加 hint，240px 下主句 + hint 的总行数是否过长。
5. 远程配对/URL 校验错误目前走设置页 Notice（`settings-tab.ts:65-68,82-85`），是否需要统一为横幅可操作错误，或保持“设置页内就地反馈”。
