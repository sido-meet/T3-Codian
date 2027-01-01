# Obsidian T3 Code 项目状态

## 2027-01-01　PR #130 会话历史和审批复核

- [第二轮台账](ux-audit/obsidian-iteration-2.md) 的 R2-001 至 R2-100 各对应一个独立通过的 Vitest 用例。以下复核归入原有场景。
- 按每个请求的序号处理会话摘要和详情的乱序。显式空摘要撤销截至该序号的待处理请求，旧版 `resolved` 或 `cancelled` 摘要只撤销指定 ID。迟到快照和改名无法恢复已撤销的审批。同轮其他请求仍能提交。最后一个监听者离开即释放详情，重连后等待同步再允许提交。
- 调整历史列表的刷新和焦点恢复。实测右键和 Shift+F10 都能打开原生菜单，另一会话更新后两次 Esc 依次返回原行和历史入口。插入历史回复时列出 17 条候选，关闭后仅保留 4 个已绑定会话的详情。
- 根据本机 T3 Code 的 CodexAdapter 关联不同节点上的工具与审批。文件摘要缺少正文时，用户点击才调用 `orchestration.getTurnItem`，核对请求与文件版本后显示差异。单文件路径去重，保留行数、风险与额外授权范围。工具提示、可选正文和无障碍标题都经过脱敏。
- Obsidian 1.16.2 专用库中，同一条 DeepSeek 会话先后发起两次新增笔记审批。第二次在下述构建上实测，300 像素宽时路径只出现一次，可直接点击预览和拒绝。鼠标拖选差异正文成功。两次拒绝均收到回执，待审批归零，两份测试文件均未创建。测试标签已关闭，恢复原先的 5 个标签和草稿。
- DeepSeek 对撤销顺序与文件审批的独立复审均通过。全量 47 个测试文件、1,277 项通过，串行覆盖率 Statements 94.23%，Branches 88.11%。类型检查、常规 lint、生产构建和包体复核通过。`lint:obsidian` 有 1 条既有的设置搜索提示，位置为 `src/settings-tab.ts:9`。
- `main.js` 为 293,043 B，超过 95% 预警线，距离 294,912 B 上限还有 1,869 B。SHA-256 为 `4A5DE9F3EF68974BBA04DEC18CC985B35620CABE1EEB78F7E455945867815154`。专用测试库 `.autonomous-dev/test-vault-round2` 已逐文件校验并重载。
- 同一会话长期打开时，已撤销请求的 ID 集合会持续增长。线程移除或连接投影重置时回收。以后若缩短保留时间，需先验证迟到摘要无法恢复旧审批。

## 2026-12-31　第二轮日常场景迭代（100 项已闭环，交付前硬化）

- 从 `b6a960f` 开始，在 `feat/iteration-100-obsidian-ux` 上按[场景台账](ux-audit/obsidian-iteration-2.md)核对合成笔记的用户操作。首组复现 9 项，修复后侧栏与控制器 180 项通过。
- 第二组补齐采纳和历史回复的 16 项，合计 25 项。侧栏、编辑和样式测试 238 项通过。Obsidian 1.16.2 专用测试库已实测来源失效、历史列表、键盘焦点、正文插入撤销和受保护区域拦截。
- 基线仅余 22 B，首组首次构建 295,195 B 超出门禁。生产构建现复用静态成员名常量，原有私有名范围和门禁保持可验证。第二组构建由 295,873 B 降至 269,442 B，测试库安装哈希前缀 `D138D2EE3F7F188A`。
- 会议资料、关系预检和技能草稿增加 13 项，累计 38 项。定向 208 项通过。测试库生产包 270,039 B，SHA-256 前缀 `26EF33155CFB5433`。实测移除显式项目引用后，原先自动回流的 47 字正文被排除，重复点选技能保留了 273 个字符。DeepSeek 四轮结果见台账。
- 编辑与检索两组合计 25 项，累计 63 项。7 个套件共 356 项通过。实机第 5 轮 DeepSeek 的同一份回复，审阅卡片由 1 项恢复至 2 项。已验证中文和多词属性写入与 Setext 章节定位。实机另发现同篇笔记第二项审批失效、重开后重复插入的问题，继续复现。测试库生产包 276,742 B，SHA-256 前缀 `60D936BC761E1960`。
- 第二轮场景台账已完成 R2-001 至 R2-100。Markdown、历史回复、会话恢复、设置和长对话运行投影均按用户操作先红后绿。100 项计数不包含纯重构、测试数量或包体变化。额外硬化了同一笔记的并发审批、重复插入、迟到审阅、审计失败和暂存草稿离线恢复入口，避免把同一用户问题重复计数。
- 100 项闭环后又补了一项顺序审批硬化。若同一笔记有多张编辑卡，前一项成功写入后，后一项会在点击前要求刷新差异。创建新笔记并回链到刚被修改的来源时，也会先阻止过期写入。回归测试位于 `tests/edit-review-modal.test.ts`，先失败后通过。
- 隔离 Obsidian 1.16.2 真机复核发现，标签或会话失效后旧审阅弹窗只禁用了触发失效的卡片，其他卡片仍显示可操作。现在 `EditReviewModal` 维护弹窗级控件和状态集合，任何 stale 原因出现时统一禁用所有接受、拒绝、刷新和展开路径。新增两张卡片回归测试，覆盖所有 proposal controls 一起失效。

## 2026-12-30　控制器与 RPC 分层、插话和复制交互

- **当前分支**　`feat/thread-management-ux`，工作树仍未提交、未推送、未创建 PR。开发遵循单 Vault RPC-only Bridge 定位，真机只使用 `.autonomous-dev/test-vault-round2`，未读写用户正式 Vault。
- **已落地的边界**　`session-state` 管理标签、草稿、线程身份、快照与恢复。`context-controller` 管理当前文件、选区、Related、Context Pack revision 和失效原因。`thread-actions` 管理线程菜单、命令、回执确认和错误结果。`RpcBackend` 仍是兼容 facade，内部已拆为 `rpc-transport`、`rpc-subscriptions` 和 `rpc-thread-service`。
- **日常交互**　忙碌线程支持默认自动投递、插话到当前运行、排队发送和打断并发送。发送点击时捕获目标 run，异步准备期间切换运行会保留草稿并拒绝错发。停止操作串行化，失败或服务端投影迟到时保留原运行和草稿，并提供可恢复的同步路径。用户消息和安全渲染后的助手正文都支持复制，流式选区会保护到释放后再应用最新正文。
- **协议判断**　`steer_active`、`restart_active` 和 `queue_after_active` 只发送一次明确的 `dispatchMode`。`deliveryIntent: auto` 只用于默认策略，避免服务端把显式目标 run 覆盖为其他活动 run。停止命令按 capability 选择，`threadStop` 使用 `thread.stop`，`threadForceStop` 使用 `orchestration.forceStopThread`，没有明确停止能力时拒绝写入。带 run ID 的停止仍先校验同步 detail 与当前 run。
- **包体**　最新生产包 `main.js` 为 **294,890 B**，硬门禁为 294,912 B，余量 22 B。拆模块本身不会自动降低包体，当前通过复用 DOM 工厂、合并弹层状态、RPC 内部私有字段压缩和持续 metafile 观测保持在门禁内。构建会在 95% 阈值发出 warning，暂不提高上限。
- **自动验证**　全量 `npm test` 为 46 个文件、1,004 个测试通过。覆盖率为 Statements 92.75%、Branches 86.53%。`npm run typecheck`、通用 lint、生产构建、bundle 复核、secret scan 和 `git diff --check` 通过。`lint:obsidian` 无 error，仅保留 `src/settings-tab.ts:6` 的既有设置搜索 warning。
- **隔离真机**　最终构建已部署并加载，`main.js` 与测试 Vault 的 SHA-256 均为 `FDFF8D5EBA0EE33CB9535263ACFFF77AEB798B0D457CE25C9485E2FC1C2C3B17`。使用 `commandcode/deepseek/deepseek-v4.1-flash` High 实测 DeepSeek 回复、用户消息复制、助手纯文本复制、忙碌投递菜单三项入口，以及一次真实插话。插话后的助手输出以“插话成功”收尾，插件重载后线程和消息恢复。测试 Obsidian 和 agent-browser 会话已关闭，正式 Obsidian 未操作。
- **交付状态**　独立只读审查、覆盖率和最终门禁均已完成。当前仍未提交、未推送、未创建 PR。提交和推送可在用户已授权范围内继续，合并到 `main` 与正式发布仍由用户执行。

- **审查后硬化**　独立审查发现并修复了停止操作缺少 detail 时绕过 stale-run guard、`threadForceStop` 被错误当作 `run.interrupt`、模型/运行模式/交互模式/标签写入缺少统一 freshness guard、实施计划缺少 `verify-bundle` script，以及 mock-server Ack 断言的事件循环窗口。线程写入现在在派发前校验当前项目、shell/detail 投影、同步状态和 transport epoch/attempt。隔离 Vault 的历史部署目录已清理，当前工作树无法独立复核此前的部署文件，因此该事实只保留为运行记录，不再作为仓库内可复核证据。
- **包体硬化**　最后构建因停止命令的内部 reason 文本多出 8 B 未通过硬门禁。将同义原因压缩为 `Interrupted` 和 `Stopped` 后，构建降至 294,890 B 并通过校验，停止命令类型、能力分流和 freshness guard 均未改变。

## 2026-12-30　代码设计与包体审计

- **结论**　当前交付架构可运行，但 `ObsidianT3CodeView` 已成为 UI、线程编排、Context Pack、Obsidian 检索、快照恢复、审批和错误展示的职责聚合点。`RpcBackend` 也同时承担连接、鉴权、重连、订阅、归约和领域命令。
- **包体证据**　当前生产包为 294,633 B，硬门禁为 294,912 B，余量 279 B。`ObsidianT3CodeView.ts`、`rpc-backend.ts` 和 `protocol-v2.ts` 的产物贡献分别约为 127,782 B、26,522 B 和 21,912 B。关闭私有属性压缩时为 320,336 B，当前构建策略对自定义压缩依赖过重。
- **处理决定**　不提高硬门禁，不继续扩大压缩白名单，不删除 Context Inspector、写入审批或 freshness guard。下一阶段先增加 metafile 报告和软阈值，再按 `session-state`、`context-controller`、`thread-actions`、`rpc-transport`、`rpc-subscriptions` 和 `rpc-thread-service` 的顺序分阶段拆分。
- **文档**　详见 [代码设计与包体审计](autonomous-dev/research/2026-12-30/design-and-bundle-audit.md) 和 [路线图方向三](ROADMAP.md)。本次未改变插件运行时行为，构建与验证脚本新增了体积观测和预警。
- **治理实现**　`bundlePolicy` 新增 90%/95% 体积分类，构建输出前 10 个输入模块的 metafile 贡献，验证脚本在接近门禁时发出 warning。相关测试先失败后修复，bundle policy 14 项通过。
- **验证**　`npm run typecheck` 通过，生产构建通过并输出 `main.js 294633 bytes`，全量测试 42 个文件、939 项通过。当前工作树仍包含线程管理功能的未提交代码和本轮审计改动。

## 2026-12-30　T3 原生线程管理菜单实现

- **分支**　当前工作在 `feat/thread-management-ux`，未在 `main` 上开发。
- **协议核对**　从本机 T3 Code Nightly 安装包的 Orchestration v2 schema 确认 `thread.pin`、`thread.unpin`、`thread.snooze`、`thread.unsnooze`、`thread.settle`、`thread.unsettle`、`thread.mark-unread`、`thread.metadata.update` 和 `thread.tag.set` 的命令名称及 payload 字段。记录见 [线程动作协议核对](autonomous-dev/research/2026-12-30/t3-thread-command-compatibility.md)。
- **实现**　会话行已增加右键入口，历史弹层和宽屏列表复用同一菜单模型。当前 P0 动作包含置顶、稍后处理、结算和标记未读。重命名、复制会话引用和标签已完成协议层核对，但因生产包只剩 8 字节余量暂不进入本阶段 UI。菜单不包含项目切换、工作树、交接、弹窗窗口、归档或删除。
- **状态一致性**　所有线程状态变更先经过 RPC，再刷新服务端线程投影。发送中的会话行仍可打开管理菜单，动作失败时保留服务端投影并显示错误。
- **验证**　线程菜单模型、RPC backend 和 sidebar UI 定向测试共 211 项通过，`npm run typecheck` 和生产构建通过，`main.js` 为 294,904 B。完整测试、Lint、密钥扫描和隔离 Vault 部署仍待最终门禁。

## 2026-12-30　T3 原生线程管理交互调研与实施计划

- **用户反馈**　上一轮体验审计过度参考其他产品，忽略了 T3 Code 原生线程右键菜单。当前轮把 T3 Code 线程管理作为交互基线，结合 T3-Codian 固定当前 Vault 的产品边界重新判断。
- **调研**　核对了 T3 Code 官方线程侧栏文档、开源 Sidebar 实现和 orchestration RPC 命令，并在本机隔离 Obsidian 中走查当前 T3-Codian 的会话历史入口。当前插件能显示线程状态和标签，但线程行没有对象级右键管理菜单。
- **设计结论**　第一阶段吸收置顶、稍后处理、结算和标记未读。项目切换、工作树、交接、弹出窗口不进入插件核心路径。重命名、复制和标签作为 P1 组织增强能力，归档、删除和标题重新生成仍需恢复入口或兼容性设计后再评估。
- **计划**　ADR-0013 和线程管理交互实施计划已按包体门禁更新，当前进入全量门禁和隔离 Vault 真机回归。

## 2026-12-30　0.4.2 发布与核心原则沉淀

- **发布**　PR #127 已合并到 `main`，合并提交为 `e072d91`。`0.4.2` tag 已推送，GitHub Release 已生成。
- **资产核对**　Release 的 `main.js`、`manifest.json`、`styles.css` 均返回 HTTP 200，大小分别为 292,518 B、346 B、56,403 B，下载资产与本地构建产物 SHA-256 一致。插件 manifest 版本为 `0.4.2`。
- **CI**　PR #127 的 `validate (ubuntu-latest)`、`validate (windows-latest)` 和 `secret-scan` 均通过，无未解决审查线程。
- **核心原则**　新增 [CORE_PRINCIPLES.md](CORE_PRINCIPLES.md)，将上下文显式可检查、生命周期分层、异步新鲜度、不可信数据边界、写入审批、事实型诊断、生产路径评测、兼容性和发布证据链固化为工程判断标准。
- **路线图**　新增 [ROADMAP.md](ROADMAP.md)，下一阶段优先建设 Context Contract Matrix、freshness tracing、Obsidian 原生知识工作流、安全出口统一、协议兼容矩阵和 Release workflow 门禁。

## 2026-12-30　0.4.2 发布候选（发布前记录）：100 项问题闭环与真机评测

- **状态**　`0.4.2` 发布候选已在 feat/context-injection-eval-round-1 完成，待提交、推送、PR 检查、合并和 tag 发布。正式 Obsidian Vault 未访问，所有桌面操作均在 .autonomous-dev/test-vault-round2 隔离库中完成。
- **Issue 台账**　docs/ux-audit/context-injection-issue-ledger.md 已记录 **100** 个独立跟踪、可复现并完成修复的产品契约/入口问题。新增 36 项均对应独立红绿测试和源码证据。该数量是行级契约计数，不宣称 100 个互不共享底层 helper 的根因，入口和回归契约不同的共享 helper 变体会保留为独立条目。
- **审查后硬化**　按独立只读审查补齐了知识绑定恢复的 `contextBuildSeq` 失效、成功重试后的 `uncertainAnchoredRefs` 状态清理、创建笔记链接的 frontmatter/代码围栏/评论语义判断，以及 Windows ADS 和 DEL/C1 控制字符路径拒绝。对应回归测试均完成红测和绿测。
- **评测**　DeepSeek commandcode/deepseek/deepseek-v4.1-flash 8 轮 Context Pack 实验通过，8/8 回复、来源、无工具和清理校验通过。实验覆盖空包、选区、修订、路径、Related、移除和清空，报告为 .autonomous-dev/eval/deepseek-context-markers-1.json。
- **真机**　最新构建包体 `main.js` 为 292,518 B，低于 294,912 B 门禁。隔离 Vault `E:\Projects\T3-Codian\.autonomous-dev\test-vault-round2` 已重新部署并核对 SHA-256 为 `879DE74781E302758FBA5328C3DC470C183B0EC9C9D2D9138054501B60E989F7`。Obsidian 1.16.2 + agent-browser 已复测 input-only `@` 联想、Shift+Enter 换行、关系 1 跳正文注入、Inspector 清空和清空后无旧来源复用。
- **上下文契约**　线程级字段通过 thread.create 发送，每轮 prompt 和 Context Pack 通过 message.dispatch 发送。provider cachedInputTokens 只作为 prompt-cache 观测，不能直接代表内部 KV cache。
- **当前验证**　全量测试 41 个文件、905 条通过。覆盖率为 Statements 91.99%、Branches 85.12%。`npm run typecheck`、通用 lint、Obsidian lint、生产构建、bundle 复核、secret scan、评测定向测试 146/146 和 self-test 106/106 均通过。Obsidian lint 保留 1 个既有 `settings-tab.ts` settings search warning。独立只读审查无 blocker，工作树仍未提交、未推送、未创建 PR、未合并、未发布。

## 2026-12-30　上下文发送、输入与草稿恢复

- 台账增至 64 项。发送取消后恢复按钮，按真实来源变化判定失效，创建线程后再次核对选区及引用，补齐删除、重建事件。真实 Obsidian 的单字符输入与 Shift+Enter 各有可复现的回归用例。
- 路径校验覆盖选定来源、关系、恢复、知识关联及编辑目标。普通引用和锚点保留到文件恢复，路径按 500 个 Unicode 码点计量。保存时保留完整草稿，加载外部快照时执行已有上限。
- 全量 41 文件、893 条通过。类型检查和 ESLint 通过。Obsidian 专项检查只报告已有的设置搜索接入提醒。继续核对独立修复证据、DeepSeek 随机标记与隔离桌面。

# 2026-12-29 — 上下文注入评测第一轮：55 项问题已修复

- **状态**　上下文注入、快照、编辑写回、知识会话和 Context Inspector 的第一轮修复已在工作树完成。当前分支为 feat/context-injection-eval-round-1，未推送、未创建 PR、未合并。
- **Issue 计数**　已验证并修复 55 个独立问题。新增 CTX-051 约束 Context Pack 关系目标和关系路径必须是安全的 Vault 相对路径，新增 CTX-052 让 Related 笔记的 metadata-cache 变化及时失效当前 Context Pack，新增 CTX-053 在发送前复核 Context Pack revision，新增 CTX-054 保留已删除显式引用，新增 CTX-055 保留已删除 section/block 锚点并标记 unavailable，避免上下文静默丢失。
- **修复范围**　Related 排除跨会话恢复、Vault 修改/删除/重命名刷新、绝对路径移除、历史 envelope 严格解析、异步 Context Pack 竞态、当前笔记元数据刷新、编辑提案边界、知识会话路径与排序、窄栏弹层层叠、上下文 Inspector 刷新焦点、生产包体，以及 Obsidian 元数据检索和 Related 关系去重均已补充失败测试后修复。
- **上下文契约**　线程创建发送线程身份和运行配置，每轮 message.dispatch 发送 prompt 与 Context Pack。当前笔记默认只附带相对路径，有选区时附带选区正文和行号。显式笔记与 section/block 引用附带相对路径和定位，正文由 Agent 按需读取。T3 历史保存已发送消息，Obsidian 快照保存本地上下文选择。provider cachedInputTokens 只作为提示缓存观测，不直接代表内部 KV cache。
- **DeepSeek**　隔离 harness 使用 commandcode/deepseek/deepseek-v4.1-flash 完成 `kv-cache`、`tool-approval`，并在隔离 Obsidian 1.16.2 中完成四轮真实 Context Pack 变更矩阵。桌面四轮覆盖 2 个来源、同包后续轮次、移除 Related 来源和清空 Context Pack，provider prompt-cache 观测命中率为 34.48%、97.75%、98.85% 和 99.39%。这些字段仍不能直接代表模型内部 KV cache，精确 TTFT 尚未从 UI 观测中单独测量。记录见 `.autonomous-dev/eval/deepseek-obsidian-context-round1.json`。
- **运行时诊断**　当前本机 T3 Code runtime 为 `0.1.19-nightly.20261228.6952`，协议 v2 探测和 `127.0.0.1:3773` TCP 连通均正常。截图中的“重连次数已达上限”对应 RPC transport 连续失败终态，不等同于插件版本过旧。终态文案已改为明确说明连续 5 次未恢复，并提示确认 T3 Code 启动完成后点击重试。
- **隔离真机**　隔离 Obsidian 1.16.2 实际加载的 `main.js` 与工作树构建产物 SHA-256 一致。已验证当前笔记和 `@Related` 只发送路径引用，Related 正文移除后来源数量从 2 变为 1，清空上下文后 Inspector 显示本轮只发送 prompt，并用 DeepSeek 完成四轮真实发送。
- **标签关闭保护**　关闭含未发送草稿、显式笔记或 section/block 引用的标签时先请求确认。取消后标签、草稿和引用保持不变，确认后才执行原有清理与焦点恢复流程。已完成侧栏红绿回归和隔离 Obsidian 取消确认路径验证。
- **UX-010**　`@` 联想的 combobox 语义从非法的 textarea ARIA 属性迁移到 `.t3c-textarea-row` 容器。textarea 恢复原生编辑语义，容器承载展开状态、列表控制和活动项。定向测试先红后绿，隔离 Obsidian DOM 和 axe 4.12.1 复测通过。
- **包体**　生产 main.js 为 283,620 B，低于 294,912 B 硬门禁。构建阶段只压缩经静态 allowlist 确认的 ObsidianT3CodeView 私有成员。
- **Issue 计数**　当前 issue ledger 记录 55 个已验证并修复的问题，目标为 100。新增 OBS-010、OBS-011、CTX-051、CTX-052、CTX-053、CTX-054 和 CTX-055 分别覆盖 alias 重复计分、Unicode 正文预览偏移、关系路径泄露、Related metadata-cache 失效、发送前 stale wire、快照恢复时显式引用静默丢失和 section/block 锚点静默丢失。候选观察不计入数量，距离目标还差 45 项。
- **验证状态**　`npm test -- --maxWorkers=1 --minWorkers=1 --reporter=dot` 已实跑通过，完整测试为 41 个测试文件、867 个用例。类型检查、覆盖率、Lint、构建、密钥扫描和差异检查需要在本轮最终门禁阶段重新刷新。`lint:obsidian` 的既有 warning 和独立只读复审状态仍以最终门禁记录为准。
- [实施计划](superpowers/plans/2026-12-29-context-injection-evaluation-round-1.md) · [设计与评测契约](superpowers/specs/2026-12-29-context-injection-evaluation-design.md) · [研究报告](autonomous-dev/research/2026-12-29/context-injection-contract.md) · [运行时复核](autonomous-dev/research/2026-12-29/context-injection-runtime-recheck.md) · [Issue ledger](ux-audit/context-injection-issue-ledger.md)

# 2026-12-28 — fix/111-ci-timeout RPC-only 迁移

- **工作树与备份**　已从最新 `main`（`b8c05db`，对应 `origin/main`）创建 `fix/111-ci-timeout-rpc-port`，路径为 `E:\Projects\T3-Codian-pr111-port`。旧 worktree `E:\Projects\T3-Codian-pr111` 的全部未提交差异已备份到 `E:\Projects\T3-Codian-pr111-uncommitted-2026-12-28.patch`，SHA-256 为 `07A175215261A2F1DB5E2CEB107CD13FB59F2817338640F7AF740423112DE8AE`，原 worktree 未被覆盖或删除。
- **迁移内容**　按当前 RPC-only Bridge 重新实现旧 worktree 中仍有效的生命周期保护。关闭侧栏时先同步捕获最新草稿，再立即提升视图 revision 并并行释放 manager。历史线程刷新只在 RPC 处于 `connected-rpc` 阶段时执行，在 Vault 校验前后、RPC 返回后以及写入 Store 前检查视图当前性与连接 generation；过期结果不会写入 Store，也不会在连接建立期间触发二次 shell hydration。未确认写入重试在核查、重放和已提交刷新阶段检查当前标签与连接，关闭或切换后不会继续派发或清理新的 pending 记录。`retryFromBanner` 与 `send` 复用统一的当前性闭包。
- **回归测试**　新增 11 条测试：侧栏 10 条覆盖 Vault 校验中的刷新、已开始读取的旧结果、关闭时草稿保存、`committed`、`thread-only`、`missing` 三种重试状态、线程订阅期间关闭后的刷新抑制以及连接就绪前的历史加载态；`T3BackendManager` 1 条覆盖连接未就绪时不发起线程刷新。测试按 TDD 先在旧代码上失败，再在迁移实现后通过。
- **独立复审**　两轮独立只读复审结论均为 Go，未发现 blocker 或 major。首轮 minor（连接建立期间 `refreshThreads()` 可能经 `fetchShellSnapshot()` 直接写 Store）已通过仅在 `connected-rpc` 阶段刷新并在写入前复核连接阶段关闭；第二轮仅指出本状态记录未同步，已更新。
- **自动验证**　`npm test` 通过 40 个测试文件、681 条测试。`npm run test:coverage` 通过，语句覆盖率 90.2%，分支覆盖率 83.42%。`npm run typecheck`、`npm run lint -- --max-warnings=0`、`npm run build`、`npm run scan:secrets`、`npm audit --omit=dev --audit-level=high` 和 `git diff --check` 均通过。生产包 `main.js` 为 294,754 字节，上限 294,912 字节。`lint:obsidian` 仍只有 `src/settings-tab.ts:6` 的既有设置搜索 warning。
- **当前状态**　生产代码、回归测试、实施计划和本状态记录已完成并通过独立复审；待提交、推送和创建 PR（不合并）。
- [实施计划](superpowers/plans/2026-12-28-session-refresh-race-port.md)

# 2026-12-28 — UX-005 多标签键盘导航与当前标签定位

- **进展**　已在 `fix/ux-005-tab-keyboard-navigation` 完成修复和本地验证。已按两轮审查意见补齐后台刷新、原生键盘激活和 Escape 冲突场景。独立只读复审结论为 Go，未发现 blocker 或 major，待提交和远程检查。
- **交互**　左右方向键和 Home、End 切换会话。打开“全部标签”后先聚焦当前会话，上下方向键只移动焦点，Enter 选择，Escape 返回入口。后台刷新按标签 ID 恢复正在操作的按钮或列表行，保留输入框和其他面板的焦点。在当前标签按 Enter 或空格保留焦点及展开的工具详情，鼠标点击仍进入输入框。组合输入、修饰键和已处理的导航键由宿主继续处理。
- **实机验证**　agent-browser 连接独立 Obsidian 1.16.2 进程，仅使用离线 `test-vault`。三个标签时，240 和 300 像素侧栏的当前标题从 0 像素恢复到 46 像素。420 像素侧栏也能完整显示标题和关闭按钮。已验证后台未读更新、插件重载、重新选择滚出视野的标签，以及切换到 680 像素宽屏布局时的焦点去向。
- **自动验证**　新增 9 条侧栏回归测试。侧栏 84 条、全仓 40 个文件 665 条测试和覆盖率复跑全部通过。语句覆盖率 89.85%，分支覆盖率 83.01%。类型检查、严格 lint、构建、密钥扫描、生产依赖审计和差异检查均通过。生产包 290,944 字节，上限 294,912 字节。密钥扫描 0 违规，生产依赖 0 漏洞。Obsidian lint 仍有 `src/settings-tab.ts:6` 的既有设置搜索警告。
- [实施计划](superpowers/plans/2026-12-28-ux-005-tab-keyboard-navigation.md) · [复现步骤与验收结果](ux-audit/2026-12-27-experience-roadmap.md)

# 2026-12-28 — UX-006 Composer 发送与核对状态反馈

- **状态**　已完成红测、修复、隔离 Obsidian 1.16.2 实机复测、修复后独立复审和工程门禁，待提交 PR。
- **问题**　发送中、待确认、核对中、读取会话和运行中共用“发送”按钮文案。核对进行时横幅仍提示点击已禁用的“重试”，发送按钮没有 aria-busy 或当前阻断原因。
- **证据**　复现记录保存在未纳入仓库的临时隔离环境中，仅包含控件状态投影，不包含真实 Vault 内容或凭据。修复后已验证发送中、待确认、核对中、读取会话、运行中和恢复就绪状态。
- **计划**　先补红测，再统一按钮、输入框和横幅的状态表达，保持 RPC-only、幂等写入和重试流程不变。审查后的 `aria-label` 已与 tooltip 共享连接、项目和上下文阻断优先级。
- **验证**　40 个测试文件、667 个测试全部通过。语句覆盖率 89.88%，分支覆盖率 83.12%。类型检查、严格 lint、生产构建、密钥扫描、生产依赖审计和差异检查均通过。生产包 292,557 字节，上限 294,912 字节。`lint:obsidian` 仅保留 `src/settings-tab.ts:6` 的既有设置搜索 warning。修复后独立复审结论为 Go，未发现 blocker 或 major。
- [实施计划](superpowers/plans/2026-12-28-ux-006-composer-state-feedback.md) · [体验审计路线图](ux-audit/2026-12-27-experience-roadmap.md)

# 2026-12-28 — UX-007 Context Pack 超限清理

- **状态**　已完成实现、全量门禁和独立复审，待提交 PR。
- **问题**　Context Pack 超出预算时，发送被阻止，但恢复路径藏在“上下文与账号额度 → 管理本轮引用”中，只能逐项移除；Composer 上的上下文警告按钮缺少独立的 `aria-label` 和 tooltip。
- **验收标准**　提供只移除 `omitted` 条目的“移除超限引用”动作；保留已包含、已截断和无法读取条目的既有语义；为警告按钮补充可读名称和 tooltip；无超限条目时隐藏快速清理动作。
- **实施计划**　[2026-12-28-ux-007-context-cleanup.md](superpowers/plans/2026-12-28-ux-007-context-cleanup.md)
- **验证**　新增 2 条侧栏回归测试，覆盖快速移除、无障碍属性、usage 弹层打开、重复点击安全性、非 `omitted` 状态保留和无超限条目时隐藏动作。全量 40 个测试文件、669 个测试通过，语句覆盖率 90.02%，分支覆盖率 83.28%。类型检查、严格 lint、生产构建、Obsidian lint、密钥扫描、生产依赖审计和差异检查均通过。生产包 293,514 字节，上限 294,912 字节。独立复审发现的文档状态和测试边界问题已修复，结论为 Go，未发现 blocker 或 major。

# 2026-12-28 — UX-008 审批卡片风险与键盘安全

- **状态**　已完成红测、实现、完整工程门禁和独立只读复审，待提交 PR。
- **问题**　审批卡片把风险直接显示为英文枚举，缺少操作后果说明和键盘确认入口。卡片只有区域角色，用户在窄栏或键盘场景下难以判断风险，也无法快速完成安全默认动作。
- **实现**　风险显示为“低风险 / 中风险 / 高风险”，并按读取、写入、网络、执行和其他操作提供后果说明。卡片新增稳定的 `aria-label`、`aria-describedby`、`tabindex=0` 和 `aria-keyshortcuts`。普通 Enter 触发“允许一次”，Escape 触发拒绝，拒绝原因输入框中的 Enter 保留输入语义。按钮补充快捷键提示和无障碍名称，复用现有审批响应幂等锁。
- **测试**　新增 `explains approval risk and supports safe keyboard defaults` 回归用例，先验证生产代码缺少 `tabindex` 时失败，再验证风险文案、卡片焦点上的 Enter/Escape、按钮事件不覆盖原生语义、输入框 Enter 隔离和单次 RPC 响应。全量 40 个测试文件、670 个测试通过，覆盖率为 90.14% statements / 83.36% branches。类型检查、严格 lint、生产构建、密钥扫描、生产依赖审计和 `git diff --check` 均通过。生产包 294,559 字节，上限 294,912 字节。`lint:obsidian` 仅保留 `src/settings-tab.ts:6` 的既有设置搜索 warning。
- **独立复审**　只读复审结论为 Go，未发现 blocker 或 major。复审确认审批幂等锁、连接代数检查、失败回显、`supportsFeedback` 语义和键盘事件边界均保持不变。
- **计划**　[2026-12-28-ux-008-approval-card-safety.md](superpowers/plans/2026-12-28-ux-008-approval-card-safety.md)

# 2026-12-28 — UX-004 会话来源视觉区分

- **状态**：[PR #119](https://github.com/sido-meet/T3-Codian/pull/119) 的 `f687706` 已通过全部三项远程检查。
- **问题与证据**：恢复快照中的历史会话、新会话草稿和从历史列表切入的现有会话都使用同一组标签结构，用户只能依赖标题和 `aria-current` 判断来源，恢复状态在通知消失后没有持续的视觉标识。新增红测先在缺少 `data-tab-origin` 时失败，再在实现后通过。
- **实现**：为侧栏标签增加独立 `sessionOrigin` 状态，区分 `new`、`restored` 和 `existing`。恢复快照、历史切换、发送创建线程、后端重置和远程配对重置都会更新该状态。标签增加 `data-tab-origin`、来源文本和来源感知的无障碍名称，保留现有新会话标题和 `aria-current` 契约。
- **测试**：新增 `labels new, restored and existing session origins in tab badges` 回归测试，覆盖恢复标签、新会话标签、历史切换后的现有会话以及新会话发送后转为现有会话。
- **验证**：40 个测试文件、656 个测试全部通过，覆盖率为 89.75% statements / 82.72% branches。`npm run typecheck`、严格 lint、生产 build、secret scan（0 violations）、生产依赖审计（0 vulnerabilities）和 `git diff --check` 均通过。`lint:obsidian` 仅保留 `src/settings-tab.ts:6` 的既有设置搜索 warning。
- **独立复审**：只读复审结论为 Go，未发现 blocker、major 或实质性 minor。审查确认来源状态转场、无障碍名称、缓存签名失效和现有标签契约均保持正确。关闭按钮继续只包含会话标题，避免重复来源信息。
- **待办**：等待用户审核与合并。

# 2026-12-27 — 交互与使用体验审计启动

- **审计路线图**：新增 [交互与使用体验审计路线图](ux-audit/2026-12-27-experience-roadmap.md)，按连接、项目、会话、Composer、Context Pack、权限、审批、Obsidian 布局和稳定性等领域累计记录可复现 issue。
- **UX-001**：远程项目切换缺少进行中反馈。已增加选择器忙碌状态、`aria-busy`、重复操作保护和连接代数失效清理，并新增侧栏回归测试。
- **验证状态**：UX-001 已完成完整门禁和独立只读复审。40 个测试文件、652 个测试全部通过，覆盖率为 89.64% statements / 82.64% branches，生产包 `main.js` 为 286,098 bytes，secret scan 0 violations，生产依赖审计 0 vulnerabilities。`lint:obsidian` 仅保留 `src/settings-tab.ts:6` 的既有设置搜索 warning。复审未发现 blocker 或 major finding。[PR #115](https://github.com/sido-meet/T3-Codian/pull/115) 的 `a6cdf60` 已通过三项远程检查。
- **UX-002**：远程项目切换失败缺少项目级恢复动作。已增加选择器下方的错误区域、失败项目标识和同项目重试按钮，错误文本净化，新增回归测试，并修复切回本机连接时远程错误区域残留的问题。当前分支 `fix/ux-002-remote-project-recovery`，已完成红测复现、修复后定向测试、侧栏回归测试、完整工程门禁和独立只读复审，未发现 blocker 或 major finding。[PR #116](https://github.com/sido-meet/T3-Codian/pull/116) 的 `dd45887` 已通过三项远程检查。
- **UX-003**：断线时发送按钮和远程项目选择器错误地把“选择项目”显示为首要原因，掩盖了连接恢复状态。已让连接阶段优先于项目选择状态，发送按钮和项目选择器在连接中、重连中和断开时显示一致的恢复提示，并新增断线回归测试。当前分支 `fix/ux-003-connection-state-layering`，已完成红测复现、修复后定向测试、完整工程门禁和独立只读复审，未发现 blocker 或 major finding。[PR #118](https://github.com/sido-meet/T3-Codian/pull/118) 的 `3505430` 已通过三项远程检查。

# 2026-12-27 — RPC-only Bridge 一次性重构（当前工作）

- **状态**：生产代码与文档重构已完成，最终门禁和独立复审正在进行。当前分支为 `refactor/rpc-only-bridge`，工作区尚未提交。
- **产品定位**：T3-Codian 是 T3 Code 的 Obsidian Bridge。T3 Code 是唯一 Agent 后端，RPC 是唯一聊天、会话、审批、停止、模型和状态通道。插件不启动、安装、更新或管理独立 T3 Server。
- **代码收敛**：`BackendMode` 只保留 `rpc`；移除 CLI backend、CLI-only 设置、RPC 失败自动降级、`fallback-cli` 阶段，以及未被生产引用的 `src/t3/connection.ts`、`src/t3/session.ts` 和旧测试。CLI 仍仅用于本机发现和短期鉴权。
- **生命周期与安全**：RPC 失败保持 `disconnected`，清理 live providers/threads 投影并保留草稿与待确认写入。待确认写入只能在同一 RPC identity 下查询和幂等重放。远程凭据只在内存中，重载后需重新配对。
- **远程项目选择**：远程连接只展示服务 shell 返回的未删除、未归档项目，必须在侧栏显式选择项目后才能恢复历史或发送消息。切换项目会清理旧线程订阅、审批详情和历史游标，不把本机 Vault 路径或 cwd 发给远端。
- **文档同步**：新增并采用 [ADR-0012](adr/0012-t3-codian-rpc-only-bridge.md)，重写 [架构说明](ARCHITECTURE.md)，同步 [PRD](PRD.md)、双语 README、ADR 索引和本状态文档。旧 CLI fallback ADR 保留为历史记录并标记为 Superseded。
- **验收标准**：`typecheck`、`lint`、`lint:obsidian`、全量 Vitest、生产 build、secret scan、`git diff --check` 全部通过；独立只读 Code Review 无 blocker 或未处理的高风险发现；不修改真实 Obsidian Vault；不合并 PR。
- **说明**：下面较早条目记录历史分支和历史架构，不能作为当前 RPC-only 实现的能力声明。

# 2026-12-27 — 会话生命周期第一阶段第二轮复审（Issue #112）

- [PR #113](https://github.com/sido-meet/T3-Codian/pull/113) 沿用 `refactor/112-session-lifecycle` 分支。`28f3f86` 的三个远程检查已通过，本轮修复已通过独立复审，推送后需重新验证。
- 侧栏新会话省略项目 ID 时，管理器保存 RPC 解析出的实际项目。重试在核查前后确认服务、环境和项目，项目未知或发生切换时保留待确认记录。创建线程后若连接或项目改变，停止后续派发。
- 完整快照按项目与会话分别合并，较新的无关事件不会阻止项目重新匹配。解析期间继续显示上次确认的列表，本地 Skills 路径跟随已确认的本地项目。历史分页、计数和侧栏加载状态只跟随当前连接、项目与游标。
- 同序号完整快照会替换旧快照记录，保留实时编辑、删除和已加载的历史页。新版快照移除历史页后，分页会从新游标开始，避免因计数序号较新而跳过会话。
- 凭据签发仅在同一服务和环境内共用。旧 401 与迟到的 HTTP 正文不能覆盖新配对。清除凭据后停止后续配对校验。配对失败保留有效凭据和 CLI 轮询，初始化中断也计入最多五次自动重连。
- 显式切换 RPC 连接时清理旧订阅与会话详情，避免向新环境自动发送旧线程 ID。原连接内的自动重连仍按序号续传。旧的取消操作不能关闭新连接中同名线程的订阅。
- 本地 lint 与类型检查通过。完整测试和覆盖率复跑均为 44 个文件、670 个用例全部通过，语句覆盖率 89.57%，分支覆盖率 82.87%。另以种子 112 打乱执行鉴权、管理器、RPC 共 121 条用例，全部通过。生产包 `main.js` 为 293,599 字节，低于 294,912 字节上限。密钥扫描 0 违规，生产依赖审计 0 漏洞。Obsidian lint 仅报告 `src/settings-tab.ts:6` 已有的设置搜索警告。
- 最终独立复审确认同序号快照、项目目录与历史页恢复的修复有效，未发现阻塞或重大回归。审查者复跑 69 个 RPC 用例、类型检查和差异检查均通过。
- 待办为本轮提交的远程 Windows 和 Ubuntu 验证。用户负责合并。错误分类、审批恢复及草稿与上下文的控制器迁移留在 [#112](https://github.com/sido-meet/T3-Codian/issues/112) 后续阶段。

# 2026-12-26 — 连接与会话生命周期竞态复审（Issue #112）

- 第一轮复审修复已随 `28f3f86` 推送至 [PR #113](https://github.com/sido-meet/T3-Codian/pull/113)。
- **修复**：保留已确认 `thread.create` 的待确认线程 ID并绑定服务 origin、environment 和 project 身份；服务切换后拒绝旧消息核查或重放；为自动重连引入独立 transport attempt generation，旧 shell/provider/subscription 回调不能写入新连接；为鉴权续签引入 session operation generation，旧 HTTP 401 续签不能覆盖新配对凭据；历史分页按 shell sequence 维护实时更新和删除 tombstone，旧分页不能覆盖 `thread.updated` 或复活 `thread.removed`。
- **回归测试**：新增 `tests/auth.test.ts`、`tests/backend-manager.test.ts` 和 `tests/rpc-backend.test.ts` 的稳定竞态用例，覆盖同服务重试、服务身份不匹配、并发重连、鉴权续签和历史分页实时事件；`tests/lifecycle.test.ts` 继续验证请求终态幂等性。
- **本地验证**：`npm run typecheck`、`npm run lint`、`npm test`、`npm run test:coverage`、`npm run build`、`npm run scan:secrets` 和 `npm audit --omit=dev --audit-level=high` 均通过。当前全量测试为 44 个文件、610 条测试，语句覆盖率 89.26%，`main.js` 为 294,884 bytes，低于 294,912 bytes 体积门禁；`npm run lint:obsidian` 仅保留 `src/settings-tab.ts:6` 的既有 settings search warning。
- **独立复审**：独立只读审查已完成，未发现 blocker 或 major；审查者复跑 `npm run typecheck`、`npm test -- --run`（44 个文件、610 条测试）和 `git diff --check` 均通过。
- 该提交的 Windows、Ubuntu 和密钥扫描检查均通过。

# 2026-12-26 — 连接与会话生命周期第一阶段（Issue #112）

- **状态**：已完成第一阶段实现与本地测试，分支为 `refactor/112-session-lifecycle`，尚未创建 PR，合并由用户执行。
- **实现**：新增纯函数 lifecycle generation、request token 和请求状态转移模型；`T3BackendManager` 现在会拒绝过期连接完成结果并使 `dispose()` 失效所有未完成连接；`T3Store` 会忽略旧 token 对 pending dispatch 的覆盖和终态清理。
- **设计记录**：[ADR-0011](adr/0011-session-lifecycle-state-machine.md)、[设计文档](superpowers/specs/2026-12-26-session-lifecycle-design.md)、[实施计划](superpowers/plans/2026-12-26-session-lifecycle-state-machine.md)。
- **验证**：新增 lifecycle、并发连接、stale pairing、旧 dispatch 完成、刷新结果和未确认重试竞态回归测试。当前 `npm test` 已通过（44 个测试文件、579 条测试），`npm run test:coverage` 全局语句覆盖率 88.99%，`npm run build` 生成 `main.js` 290,152 bytes，`npm run scan:secrets` 0 violations。`npm run lint:obsidian` 仍只有 `src/settings-tab.ts:6` 的既有 settings search warning。
- **审查修复**：独立审查指出并已修复旧 RPC transport exhaustion 回调、刷新 providers/threads 的旧 backend 写入，以及 `retryPendingDispatch()` 在核查期间被同 command 替换的 TOCTOU 竞态。旧回调现在携带并校验 RPC transport epoch，pending 重试使用原 request token。
- **复审补充**：复审发现 RPC backend 的读取方法本身会同步 Store。`getProviders()`、`listThreads()` 与 shell snapshot 现在接受并校验 transport epoch，过期读取在内部提交前直接停止，避免旧 refresh 短暂污染 Store。
- **追加修复**：补充审查发现 CLI `openThread()` 的旧 poller 仍可能在重连后提交 `thread.detail`。Manager 现在为 thread 回调捕获 generation 和 backend 身份，过期回调会在写入 Store 或转发 UI 前丢弃，并新增回归测试。
- **待办**：完成完整门禁，独立审查后再决定是否推送和创建 PR。第二阶段再迁移错误分类、审批恢复和草稿/上下文切换。

# 2026-12-26 — 后续交互与可访问性优化（Issue #101–#110）

- **状态**：已完成实现、本地验证和独立只读代码审查，已推送分支并创建 [PR #111](https://github.com/sido-meet/T3-Codian/pull/111)，合并由用户执行。
- **Issue 与实现**：模型筛选空状态提供清除动作（#101）；历史回复显示结果计数、清除筛选并支持复制（#102、#110）；审批响应在请求期间幂等且禁用重复操作（#103）；Context Pack 生成前也可清空引用（#104）；上下文预算显示可读百分比、90% 预警和超限状态（#105）；`@` 正文搜索提示最近 120 篇笔记范围（#106）；空历史提供开始新会话入口（#107）；运行计时器补充 `status`、实时播报和完成状态（#108）；历史会话展示后端标签（#109）。
- **测试与门禁**：新增 8 个侧栏回归用例覆盖全部 10 个 Issue。`npm run typecheck` 通过，`npm run lint` 通过，`npm run lint:obsidian` 通过（保留 `src/settings-tab.ts:6` 的既有设置搜索 warning），`npm test` 通过（43 个测试文件、568 条测试），`npm run test:coverage` 通过（全局语句覆盖率 88.97%），`npm run build` 通过（`main.js` 287,735 B，bundle 校验通过），`npm run scan:secrets` 通过（0 violation）。
- **CI 修复**：修正 `realpath` 失败时的工作区回退，保留已验证的原始路径，避免 Linux runner 将 Windows 路径错误拼接到当前目录。

# 2026-12-25 — Windows 工作区访问修复

- 修复工作区检查将 `realpath` 失败误判为目录不可访问的问题。现在先用 `stat` 验证目录，再把 `realpath` 作为可选规范化步骤，Windows 驱动器或 junction 规范化失败时继续使用原路径。
- 新增回归测试覆盖 `E:\Projects\T3-Codian` 这类 Windows 路径，以及真实不存在路径和非目录路径。`npm run typecheck`、`npm run lint`、`npm test`（43 个测试文件、560 条测试）和 `npm run build` 均已通过。

**2026-11-26** · MVP v0.1 已实现，剩余首字时延目标和远端 CI 验收。

## 2026-12-23 — 侧栏搜索、会话状态与标签交互

- 通过 agent-browser 查看 [Claudian](https://github.com/YishenTu/claudian) 的双栏、单栏和提及设计，以及 [Copilot](https://github.com/logancyang/obsidian-copilot) 的多轮任务与权限说明。结合 test-vault 实测和代码检查创建 #90–99。
- 分支 `feat/90-sidebar-ux` 已实现搜索同步、Esc 退出、无结果恢复、分页范围说明、审批刷新、完整标题、置顶和稍后提醒标识、全部标签状态、宽度重测及提及原因翻译。待用户合并。
- 回归用例在修改前 5 个失败。独立审查指出按钮自身占宽导致误判，补测复现后修正并通过复审。lint、typecheck、43 个文件 558 条测试和生产构建通过，main.js 284,265 字节。Obsidian 1.16.2 隔离测试库实测 300 → 640px 查询同步、Esc 回焦、窄栏清空恢复。
- #60 已在 GitHub 记录新版复核，详见 [ADR-0006](adr/0006-native-tool-bridge-blocker.md)。会话级服务注册仍阻塞，未实现工具原型或执行模型与性能验收。

## 当前状态

- GitHub 仓库已更名为 [sido-meet/T3-Codian](https://github.com/sido-meet/T3-Codian)。本地 `origin` 已更新，并已验证可以读取远程 `main`。Obsidian 插件 ID 为 `t-three-codian`（原 `t3-codian`；社区目录插件 ID 只允许小写字母与连字符，见 2026-12-17 合规修复记录）。
- MVP 分支为 `feat/2-mvp-v0.1`，基于 Issue #1 脚手架分支。安装步骤见 [README](../README.md)，本次实施顺序见 [执行计划](superpowers/plans/2026-11-26-mvp-execution.md)，脚手架审查见 [Issue #1 审查记录](reviews/2026-11-18-issue-1-review.md)。

## 验证记录

| 验收项 | 证据 |
| --- | --- |
| 安装与配置 | Windows 的独立 Obsidian 1.12.7 配置和临时 Vault 成功加载插件，命令重复打开仍为同一个侧栏。连接地址和笔记开关由 PluginData 保存。 |
| 本地服务连接 | 隔离的 T3 Code `v0.1.12-nightly.20261121.5024` 中，服务发现、OAuth 配对、取得一次性票据和 WebSocket 握手成功。桌面侧栏从点击连接到可选项目实测 47 ms。 |
| Codex 对话 | 桌面测试从首轮和同线程追问收到了真实回复。隔离服务验证了重连恢复同一线程，以及停止当前运行。模拟帧测试覆盖增量输出、断线重连、会话切换和停止。 |
| 时延目标 | 桌面样本从点击发送到首条回复分别约为 15.5 秒和 19.8 秒，尚未达到 PRD 的 2 秒目标。 |
| 选区与采纳 | 在临时 Vault 选中测试文字，Codex 返回了该选区原文。点击插入后，回复准确写入光标位置。 |
| 工程门禁 | 47 个本地测试通过，协议帧解析、会话投影和笔记上下文模块的行、语句、函数及分支覆盖率均为 100%。构建体积约 157 KiB。 |
| 独立审查 | 审查发现并修复了重复侧栏、半开连接、快照竞态、重连次数继承、历史消息反复渲染和 Vault Markdown 处理器触发问题。 |
| GitHub Actions | 推送已获授权。Windows 与 Ubuntu 的 CI 结果以 [GitHub Actions](https://github.com/sido-meet/T3-Codian/actions) 为准。 |

历史会话目录、桌面端双向会话恢复和侧栏内审批按现有 P0 范围留待后续。MVP 内 Codex 需要用户处理审批时会引导至 T3 Code。

## CLI 迁移分支

`feat/6-sidebar-layout` 以本机 t3 CLI 取代侧栏的手动配对流程，同时更新消息区、底部输入框和状态顶栏布局。PR #13 对应原协议直连基线，CLI 分支的设计见 [ADR 0002](adr/0002-t3-cli-backend.md)。CLI 支持新建、追问及轮询刷新，运行权限由 T3 项目配置决定。原生流式订阅和停止仍依赖 CLI 新增接口。

Windows 隔离联调验证：真实 t3.cmd 新建线程、轮询读取回复、同线程追问均成功。隔离 Obsidian 使用浅色和深色主题，在 246 像素侧栏无横向溢出。类型检查、Lint、50 项测试和生产构建通过。

项目路径默认值已改为当前 Vault 根目录。此变更新增 1 项回归测试，本地 51 项测试通过。

## 原生侧栏分支验收

`feat/6-sidebar-layout` 以已通过远端检查的 PR #13 为父级。脚手架提交已经包含在 MVP 中，旧分支和现有 worktree 保留。新侧栏提供同项目会话历史与恢复、按会话保存草稿、Agent 和模型预设、首次发送时的推理选项、真实权限显示、额度不可用提示以及 Markdown 笔记引用。CLI-only 的实际额度、模型自动发现、停止、权限切换及审批回传仍待 CLI 提供相应接口。

独立审查记录：已处理 Windows 批处理子进程取消、切换项目时草稿隔离、异步读取期间附件锁定、旧会话轮询覆盖和项目绑定。公开 CLI 缺少根目录查验命令，因此设置绑定的项目 ID 用于派发，并用路径查询的会话列表交叉检查，已有会话缺少「需要审批」时限制 Vault 发送。新会话仍继承 T3 项目默认权限。

本地验收：类型检查、Lint、56 项测试、覆盖率门禁及生产构建通过。隔离 Obsidian 与真实 CLI 验证了模型推理选项、笔记附件、回复、历史恢复、草稿和实际权限。浅色与深色在 240、320、480 像素下均无横向溢出。


---

## 2026-11-27 — 侧栏 V2 重构（分支 `feat/sidebar-v2-redesign`）

- **状态**：已在独立 worktree（`feat/sidebar-v2-redesign`）完成实现、独立只读 Code Review 及全量验证（尚未推送或合并到 `main`）。
- **核心改动**：
  - 扩展 `src/t3/cli.ts` `CliThread` / `readThread()` 可选元数据解析（`settled`、`pinned`、`snoozed`、`archived`、`parentThreadId`、`relationshipToParent`、`pendingRequestCount`、`createdAt`、`updatedAt`）。
  - 新增纯逻辑模块 `src/ui/sidebar-model.ts` 及单元测试 `tests/sidebar-model.test.ts`。
  - 重构 `src/ui/ObsidianT3CodeView.ts` 与 `styles.css`，落地零顶栏、异常专用横幅、`>= 600px` 持久会话侧栏与可拖拽分割线、`< 300px` 紧凑布局、多标签独立状态隔离、固定高度三列 `Agent · 模型 · 思考度` 弹层、诚实 `—` 用量提示、只读权限说明与框外笔记注脚切换；新增 UI 集成测试 `tests/sidebar-view.test.ts`。
  - 修复 `.eslint`（`eslint.config.mjs` 忽略 `.research_repos/**`）并消除独立 Code Review 指出的无障碍嵌套按钮、`Escape` 焦点管理、断连与失活标签异步竞态、已连接报错可见性及符号链接 Vault 安全检查问题。
- **验证结果（worktree 内最后一次代码改动后实测）**：
  - `npm run typecheck`：通过（0 错误）
  - `npm run lint`：`eslint . --max-warnings=0` 通过（0 警告/错误）
  - `npm run test:coverage`：15 个测试文件 / 71 条测试全部通过（总覆盖率 `85.96%` Stmts / `81.33%` Branch / `89.5%` Funcs；`sidebar-model.ts`、`context.ts`、`rpc.ts`、`transcript.ts`、`workspace.ts`、`markdown.ts`、`note-attachments.ts` 均 100%；`ObsidianT3CodeView.ts` `85.55%` Stmts / `88.6%` Funcs）
  - `npm run build`：`main.js` `192,341` 字节（`< 204,800` 字节上限），bundle 校验通过
- **待办**：等待用户审阅分支改动并决定是否发起/合并 PR。


---

## 2026-11-28 — RPC First + CLI Fallback 第一至第三阶段调研与 ADR-0003 设计（待审阅）

- **状态**：已完成源码/生态调研、本机运行中 T3 Code 服务端最小可行性实验（MVE）及架构设计文档输出；**代码层暂未开始大规模重构，等待用户审阅实施计划**。
- **调研与实测关键结论**：
  - **本机环境**：`t3` CLI 与本地 Server 均为 `0.1.13-nightly.20261125.5258`，协议版本 `orchestrationProtocolVersion = 2`（`databaseMigration = 119`，`85` 项服务端能力标志）。
  - **协议与包复用评估**：`pingdotgg/t3code`（commit `70e4319d`）全部 `@t3tools/*` 内部包均为 `private: true` 且耦合 `effect@4.1.3`（`packages/shared` 含原生 `ffi-rs`）；结合当前 `main.js` 已达 `192,306 / 204,800` 字节（`markdown-it + highlight.js` 占 `136,501` 字节），确立采用**零 `effect` 轻量原生 TypeScript Effect-RPC JSON 客户端**。
  - **本机 MVE 实测通过项目**：回环发现（`server-runtime.json` + `/.well-known/t3/environment`）、短期 Scope Session 签发与吊销（`t3 auth session issue/revoke`，零残留）、`wsTicket` 升级 `/ws?orchestrationProtocol=2`、`Ack` 8-chunk 窗口控制、`server.getConfig`（实测返回 `10` 个 Provider，其中 `codex`/`claudeAgent`/`antigravity` 3 个就绪，且识别出 `codex`/`claudeAgent` 思考度无 `role` 字段与部分 Provider `usageLimits` 为 `unsupported`/`null`）、`shell`/`bounded`（数据在 `.projection` 内）与 `tokenUsage`/`contextUsage`、同 `commandId` 幂等重放、`thread.stop` 中断、`runtime-request.respond` 审批拒绝（确认 `feedback` 约束）及双客户端跨端同步与 `afterSequence` 增量重连恢复。
- **产出文档**：
  - 新增架构决策记录：[docs/adr/0003-rpc-first-cli-fallback.md](adr/0003-rpc-first-cli-fallback.md)（状态：`Proposed`）
  - 更新索引：[docs/adr/README.md](adr/README.md)
  - 新增分阶段实施计划：[docs/superpowers/plans/2026-11-28-rpc-first-cli-fallback-plan.md](superpowers/plans/2026-11-28-rpc-first-cli-fallback-plan.md)
- **待用户确认**：M0 两项前置决策（`main.js` 体积余量方案 & 默认鉴权接入优先级）及各阶段改造范围确认后进入实施。


---

## 2026-11-28 — M0 完成：采纳 ADR-0003 并迁移原生 `MarkdownRenderer.render()`

- **状态**：已完成 M0（ADR-0003 正式转为 **Accepted**，移除内置 `markdown-it` 与 `highlight.js`，迁移至 Obsidian 原生 `MarkdownRenderer.render()`）。
- **核心改动**：
  - [package.json](../package.json) / [package-lock.json](../package-lock.json)：卸载 `markdown-it`、`highlight.js`、`@types/markdown-it`（移除 11 个包）。
  - [src/ui/markdown.ts](../src/ui/markdown.ts)：实现非可信 AI 输出前置清洗（拦截第三方可执行代码块 `dataviewjs`/`templater` 等重写为 `text`、阻断 `![[...]]` 嵌入与远程图片、过滤 `<script>` 等原始 HTML 与非 `http(s):`/`mailto:` 链接、超过 40,000 字符降级惰性纯文本）及离屏渲染后 DOM 二次加固（移除 `on*` 事件属性与高危元素）。
  - [src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)：引入行级 `Component` 生命周期绑定、异步 `renderSeq` 竞态丢弃保护、`120ms` 流式节流与不破坏阅读回溯的底部滚动锁定。
  - [styles.css](../styles.css)、[tests/__mocks__/obsidian.ts](../tests/__mocks__/obsidian.ts)、[tests/markdown.test.ts](../tests/markdown.test.ts)、[tests/sidebar-view.test.ts](../tests/sidebar-view.test.ts)。
- **验证结果**：`typecheck` 0 错误、`lint` (`--max-warnings=0`) 0 警告、`test:coverage` 15 个测试文件 / 75 条测试全过（总覆盖率 `86.46%` Stmts / `82.63%` Branch / `89.65%` Funcs，`markdown.ts` 100% Stmts & Funcs），`main.js` 体积由 **`192,306` 字节降至 `60,192` 字节**（释放 `132,114` 字节，`144,608` 字节余量低于 `204,800` 上限）。


---

## 2026-11-28 — M1 完成：`T3Backend` 抽象、`T3Store` 与 `CliBackend` 降级适配层

- **状态**：已完成 M1（UI 解耦基础设施与 CLI 降级后端适配器落地）。
- **新增文件**：
  - [src/t3/backend.ts](../src/t3/backend.ts)：定义统一 `T3Backend` 接口、能力矩阵契约 `BackendCapabilities`、Provider/Model/Quota/ContextUsage/RuntimeRequest 领域模型与写命令幂等入参。
  - [src/t3/store.ts](../src/t3/store.ts)：实现仅按需缓存当前打开会话详情的不可变客户端状态容器 `T3Store`。
  - [src/t3/cli-backend.ts](../src/t3/cli-backend.ts)：封装 `CliChat` 实现 `T3Backend`，支持预配置模型转换、轮询订阅，并对不支持的能力（中断/切模型/改权限/审批）明确报错而非静默伪装。
  - 单元测试：[tests/store.test.ts](../tests/store.test.ts)、[tests/cli-backend.test.ts](../tests/cli-backend.test.ts)。
- **验证结果**：`typecheck` 0 错误、`lint` (`--max-warnings=0`) 0 警告、`test:coverage` **17 个测试文件 / 79 条测试全过**（`cli-backend.ts` 100% Stmts/Funcs、`store.ts` 97.26% Stmts）、`main.js` 为 `60,192` 字节（`< 204,800`）。


---

## 2026-11-28 — M2 完成：协议 v2 服务发现、纯内存鉴权与流式 Effect-RPC 传输层

- **状态**：已完成 M2（本地 Server 发现、严格 `.cmd` 鉴权、流式 RPC + `Ack` 流控与 v2 线协议规范化层落地并通过验证）。
- **核心改动**：
  - [src/t3/discovery.ts](../src/t3/discovery.ts)：`validateLoopbackOrigin` 严格限制本机回环地址、`isProcessAlive` PID 存活检测、`discoverCliPath` 多路径/PATH 自动发现（排除桌面 GUI 误启动）、严格 14 行 `t3.cmd` Launcher 解析与 `discoverLocalServer`（`server-runtime.json` + `/.well-known/t3/environment` 协议 v2 强校验与版本比对）。
  - [src/t3/auth.ts](../src/t3/auth.ts)：纯内存短期会话管理器 `T3AuthManager`（`t3 auth session issue/revoke`、`shell: false` Fail-Closed `.cmd` 解析、单飞并发合并、到期前自动续期、HTTP `/api/auth/session` 权限核验与失败即吊销、`/oauth/token` 配对兑换与敏感凭据文本脱敏 `redactSensitiveText`）。
  - [src/t3/rpc.ts](../src/t3/rpc.ts)：补齐 `subscribe()`/`unsubscribe()`、8-chunk 窗口逐帧 `Ack`、`Interrupt` 退订、`Ping`/`Pong` 心跳与 Effect `Cause` 报错脱敏提取。
  - [src/t3/protocol-v2.ts](../src/t3/protocol-v2.ts)：Provider/Model 目录与动态 `optionDescriptors` 解析、`usageLimits` 五态诚实建模、三级 `contextUsage` 提取（turn -> transfer -> thread -> compaction）、全局递增游标归约（含 `unknown-event` 前移与 `snapshot-required` 回退信号）。
  - 单元测试：[tests/rpc.test.ts](../tests/rpc.test.ts)、[tests/discovery.test.ts](../tests/discovery.test.ts)、[tests/auth.test.ts](../tests/auth.test.ts)、[tests/protocol-v2.test.ts](../tests/protocol-v2.test.ts)。
- **验证结果**：`typecheck` 0 错误、`lint` (`--max-warnings=0`) 0 警告、`test:coverage` **20 个测试文件 / 94 条测试全过**（`rpc.ts` **100%** Stmts/Branch/Funcs/Lines、`protocol-v2.ts` **96.36%** Stmts / **100%** Funcs、`discovery.ts` **91.94%** Stmts），`main.js` 为 `60,192` 字节（`< 204,800`）。


---

## 2026-11-28 — M3 & M4 完成：`RpcBackend`、`T3BackendManager` 降级路由、幂等防重与 Vault 安全门卫

- **状态**：已完成 M3 与 M4（WebSocket RPC 主后端、断线增量追平/HTTP bounded 回落、确定性 `commandId`/`messageId` 幂等写操作、`UncertainWriteError` 防误降级重发、自动 `CliBackend` 降级与 `realpath` Vault 安全护栏落地）。
- **核心改动**：
  - [src/t3/vault-guard.ts](../src/t3/vault-guard.ts)：基于 `realpath` 解析真实路径并叠加 `workspacesOverlap`，统一在 `T3BackendManager` 层前置拦截 Vault 重叠下的非 `approval-required` 发送及权限提权切换。
  - [src/t3/rpc-backend.ts](../src/t3/rpc-backend.ts)：实现 `T3Backend` (`mode: 'rpc'`)，覆盖 `/api/auth/websocket-ticket/rpc`（含 `404` 降级）与 `401` 自动续期、`/api/orchestration/shell` 与 `orchestration.subscribeShell` / `subscribeServerConfig`、`openThread` 流式订阅及 `snapshot-required` HTTP 回落、指数退避+抖动重连与 `afterSequence` 追平；写路径实现 `thread.create` + `message.dispatch`（同 `commandId` 复用确定 `threadId`/`messageId` 并在断网抛出 `UncertainWriteError`）、`thread.stop`/`run.interrupt`、会话内切模型/权限/模式与受 `supportsFeedback` 约束的 `runtime-request.respond`。
  - [src/t3/backend-manager.ts](../src/t3/backend-manager.ts)：实现 RPC 优先 + 连接/协议失败自动切换 `CliBackend` 降级路由器、`pairWithCode` 内存配对连接、`retryPendingDispatch` 先查后重放及禁止通过 CLI 重放未确认 RPC 写入硬不变量。
  - 单元测试：[tests/vault-guard.test.ts](../tests/vault-guard.test.ts)（含临时目录 `junction`/`symlink` 穿透验证）、[tests/rpc-backend.test.ts](../tests/rpc-backend.test.ts)、[tests/backend-manager.test.ts](../tests/backend-manager.test.ts)。
- **验证结果**：`typecheck` 0 错误、`lint` (`--max-warnings=0`) 0 警告、`test:coverage` **23 个测试文件 / 107 条测试全过**（`vault-guard.ts` **100%** Stmts/Funcs/Lines、`store.ts` **100%**、`rpc.ts` **100%**），`main.js` 为 `60,192` 字节（`< 204,800`）。


---

## 2026-11-28 — M5 完成：设置扩展、动态能力模型与 V2 侧栏全能力接入

- **状态**：已完成 M5（插件设置与内存配对码入口、`sidebar-model` 实时目录/用量/额度格式化、V2 侧栏全量解耦迁移至 `T3BackendManager` + `T3Store` 驱动）。
- **核心改动**：
  - [src/settings.ts](../src/settings.ts) & [src/settings-tab.ts](../src/settings-tab.ts) & [src/main.ts](../src/main.ts)：新增 `backendPreference`（`auto`/`cli`）与可选回环 `serverUrl` 设置项，新增仅内存有效的手动一次性配对码提交入口（提交后立即清空输入且绝不写入 `data.json`/Vault）；扩展设置变更侦测触发后端重载。
  - [src/ui/sidebar-model.ts](../src/ui/sidebar-model.ts)：新增 `buildModelCatalogFromProviders`（兼容多 Agent、思考度信号条与布尔/扩展选项）、`formatContextUsage`、`formatQuotaSummary`（五态诚实渲染）及支持 `fallback-cli`/内联审批/未确认消息重试的 `resolveStatusBanner`。
  - [src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts) & [styles.css](../styles.css)：全面移除对 `CliChat`/`cliRunner` 的直接耦合，改为通过 `T3BackendManager` + `T3Store` 驱动；在保留零顶栏、`>= 600px` 双栏布局、多标签隔离、安全外部链接与框外笔记注脚基础上，接入实时多 Agent/模型发现与刷新、会话内模型切换、240° SVG 用量进度圆弧与真实 token 明细、交互式权限切换（Vault 重叠锁定 `approval-required`）、流式输出与 Stop 中断按钮、Tool Call 紧凑胶囊及受 `supportsFeedback` 约束的内联安全审批卡片。
  - 单元测试：[tests/__mocks__/obsidian.ts](../tests/__mocks__/obsidian.ts)、[tests/input.test.ts](../tests/input.test.ts)、[tests/smoke.test.ts](../tests/smoke.test.ts)、[tests/sidebar-model.test.ts](../tests/sidebar-model.test.ts)、[tests/sidebar-view.test.ts](../tests/sidebar-view.test.ts)。
- **验证结果**：`typecheck` 0 错误、`lint` (`--max-warnings=0`) 0 警告、`test:coverage` **23 个测试文件 / 107 条测试全过**（`sidebar-model.ts` **100%** Stmts/Branch/Funcs/Lines、`rpc.ts` **100%**、`store.ts` **100%**、`ObsidianT3CodeView.ts` **86.58%** Stmts），`main.js` 为 **`135,542` 字节**（`< 204,800` 字节上限，仍低于 M0 前基线 `192,306` 字节）。


---

## 2026-11-28 — M6 完成：独立 Code Review、实时 tokenUsage 保真修复、全链路 E2E 与打包门禁收官

- **状态**：已完成 M6（独立子 Agent Code Review 问题全量闭环、live `tokenUsage` 保真修复、全量自动化门禁与本机真实 Server 端到端实测通过；工作区保持在独立特性分支 `feat/sidebar-v2-redesign`，正式 Vault 未动）。
- **独立 Review 与关键加固**：
  - 依据独立 Code Review 发现（7 项 High、6 项 Medium、1 项 Low），完成安全、并发与竞态加固：
    - [src/ui/markdown.ts](../src/ui/markdown.ts)：封堵反斜杠转义图片链接（`\\![...]`）、跨行/引用式图片与危险引用定义、`> \`\`\`dataviewjs` 等容器嵌套代码块、大写畸形 HTML 标签（`.toUpperCase()`）检查，以及异步离屏渲染与 `shouldCommit` 竞态防覆写。
    - [src/t3/vault-guard.ts](../src/t3/vault-guard.ts)：新增向上回溯最近存在祖先目录的 `realpath` 解析，防止未创建子路径通过符号链接/联接点穿透 Vault 护栏。
    - [src/t3/rpc.ts](../src/t3/rpc.ts) & [src/t3/rpc-backend.ts](../src/t3/rpc-backend.ts)：补齐 `code=` 与 JSON 字段凭据脱敏，提供 `getResolvedProjectWorkspaceRoot()` 与四态写入对账 `inspectPendingWrite()`。
    - [src/t3/store.ts](../src/t3/store.ts) & [src/t3/backend-manager.ts](../src/t3/backend-manager.ts)：消除 `retryPendingDispatch` 状态切换 TOCTOU 竞态，防止表单 `runtimeMode` 误覆盖既有会话权限模式，校验服务端 `projectId.workspaceRoot` 是否与 Vault 重叠，并统一保留重试模式字段。
    - [src/t3/protocol-v2.ts](../src/t3/protocol-v2.ts)：增量 `thread.*` 事件与本地 `rawProjection.thread` 合并（防止丢失 `title`/`status`/`runtimeMode`/`activeProviderThreadId`）；同时对齐官方 `orchestrationV2Projection.ts`，修复后继无 `tokenUsage` 的 `provider-turn.updated` 覆写清空前置实时用量的缺陷，并在非占位 `provider-thread.updated` 时同步更新 `activeProviderThreadId`。
    - [src/ui/sidebar-model.ts](../src/ui/sidebar-model.ts) & [src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)：修复未确认重放横幅死锁、`fallback-cli` 状态下 RPC 重连按钮路由、多标签异步切换 `isStaleTab` 守卫、流式刷新保留 `.t3c-approval-feedback` 焦点与输入，以及页签切换/关闭时释放 `subscribeThread` 订阅。
  - 扩展回归测试：[tests/markdown.test.ts](../tests/markdown.test.ts)、[tests/vault-guard.test.ts](../tests/vault-guard.test.ts)、[tests/protocol-v2.test.ts](../tests/protocol-v2.test.ts)、[tests/discovery.test.ts](../tests/discovery.test.ts)、[tests/auth.test.ts](../tests/auth.test.ts)、[tests/backend-manager.test.ts](../tests/backend-manager.test.ts)、[tests/rpc-backend.test.ts](../tests/rpc-backend.test.ts)、[tests/sidebar-view.test.ts](../tests/sidebar-view.test.ts)。
- **最终门禁验证结果**（全部基于最终代码编辑后实跑）：
  - `npm run typecheck`：退出码 0（0 错误）
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 0（0 警告）
  - `npm run test:coverage`：**23 个测试文件 / 112 条测试全过**（`All files` **89.25% Stmts / 81.77% Branch / 91.2% Funcs / 89.25% Lines**；`rpc.ts` / `store.ts` / `vault-guard.ts` / `sidebar-model.ts` / `backend.ts` / `cli-backend.ts` 均 **100% Stmts**，`protocol-v2.ts` **97.1%**、`markdown.ts` **98.79%**、`discovery.ts` **95.33%**、`backend-manager.ts` **90.22%**、`ObsidianT3CodeView.ts` **87.7%**、`auth.ts` **87.59%**、`rpc-backend.ts` **87.37%**）
  - `npm run build` + `verify-bundle.mjs`：`main.js` 为 **`141,443` 字节**（`< 204,800` 字节上限，剩余余量 `63,357` 字节；M0 前基线 `192,306` 字节 -> M0 后 `60,192` 字节 -> M6 终版 `141,443` 字节）
- **本机真实 T3 Code Server 端到端实测**：
  - 实测目标：`http://127.0.0.1:3773`（`serverVersion: 0.1.13-nightly.20261125.5258`，`orchestrationProtocolVersion: 2`），测试目录限缩于 `~/.t3/scratch/6c3585ae-d666-4dec-be92-325ecb779be1`。
  - 验证项全绿：服务端发现、`.cmd` `shell: false` 短期 Session 签发、`connected-rpc` 全 11 项能力位就绪、真实多 Agent 目录（`codex` 13 模型 `reasoningEffort`、`claudeAgent` 161 模型 `effort`、`antigravity` 11 模型 `thought_level`）、首轮真实问答及 Turn 1 实时 `contextUsage`（`usedTokens: 25823, maxTokens: 950000, source: 'providerTurn'`）、双客户端跨端状态同步（`plan` <-> `default`）、断线重连 `afterSequence` 追平、长回复 `stopThread` 中断（`interrupted`）、真实 `approval-required` 权限请求内联拒绝（`supportsFeedback: false`）、`401` 自动续期（`renewOnUnauthorized`）、不可达端口自动降级至 `CliBackend`（`phase: 'fallback-cli'`），以及退出后经 `t3 auth session list --json` 核验 **`0` 条未吊销残留 `t3-codian` 会话**。
- **已知边界与使用限制**：
  - `usageLimits` 诚实反映各 Provider 上行支持情况（本机实测 `codex`/`claudeAgent` 返回 `unsupported`，`antigravity` 返回 `unknown`）。
  - 仅支持 Obsidian 桌面端（依赖本机回环发现与 CLI 进程通信），不支持移动端。
  - 尚未自动覆盖用户正式知识库 `E:\Documents\Obsidian-Vault`，待用户审阅分支并按部署说明手动拷贝测试。


---

## 2026-11-28 — M7 & M8 完成：真实 Obsidian 桌面端验收、独立 Review 闭环与上线部署准备

- **状态**：已完成 **M7（真实 Obsidian 1.15.1 桌面端自动化验收 + 定向缺陷修复 + 独立 Code Review 全闭环）** 与 **M8（发布说明、部署/回滚脚本及用户正式 Vault 生产部署）**。代码与文档保持在独立特性分支 `feat/sidebar-v2-redesign`（worktree），`main` 分支保持未修改；经用户明确批准，已通过 `scripts/deploy-obsidian.ps1` 将本次产物正式部署至 `E:\Documents\Obsidian-Vault\.obsidian\plugins\t3-codian`。
- **阶段关键修复与工程产出**：
  - **协议实时增量流式落地**（[src/t3/protocol-v2.ts](../src/t3/protocol-v2.ts)）：对齐本机 T3 Server v2 实测帧契约，解析并归约 `turn-item.updated`（`type: 'assistant_message'`）与快照中 `turnItems` 的增量文本流；补充缺失 `streaming` 时的状态推断、`textOmitted` 过滤、终态锁防覆写与 `run.updated` 终态清理，以及 `provider-turn.updated` / `provider-thread.updated` 遇到 `null` 时保留既有实时用量。
  - **首轮预订阅竞态、连接生命周期与安全加固**（[src/t3/rpc-backend.ts](../src/t3/rpc-backend.ts)、[src/t3/backend-manager.ts](../src/t3/backend-manager.ts)、[src/t3/cli-backend.ts](../src/t3/cli-backend.ts)、[src/t3/rpc.ts](../src/t3/rpc.ts)、[src/t3/auth.ts](../src/t3/auth.ts)）：新增 `onThreadReady`（`thread.create` 与 `message.dispatch` 间同步订阅）、`VaultSecurityError` 根目录冲突 fail-closed 拒降级、CLI `verifyWorkspaceProjectBinding()`、全局集中管理 `pollerCancels` 与 Turn 2 有界宽限唤醒、`explicitDisconnect` 会话吊销隔离及全场景凭据脱敏。
  - **UI 交互、滚动保真与 Obsidian CSS 作用域收敛**（[src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)、[styles.css](../styles.css)）：修复流式结束重建 DOM 行导致的闪烁、`wasNearBottom` 捕获时机、`.t3c-mp-filter` 焦点/光标保留、待确认横幅按标签页隔离与关闭清理，以及 `.obsidian-t3-code` 前缀覆盖 Obsidian 原生按钮/输入框/权限弹层溢出与高亮样式。
  - **部署与回滚自动化 + 发布文档**：新增 [scripts/deploy-obsidian.ps1](../scripts/deploy-obsidian.ps1)、[scripts/rollback-obsidian.ps1](../scripts/rollback-obsidian.ps1)（含 SHA-256 双重核验、`data.json` 无损保留、失败自动恢复及 Windows PowerShell 5.1 单备份兼容修复）、[CHANGELOG.md](../CHANGELOG.md) 与 [M7/M8 验收报告](releases/2026-11-28-m7-m8-acceptance-report.md)。
- **最终代码门禁与实机验收结果（均在最终一次编辑后实跑通过）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run test:coverage`：**`23` 个测试文件 / `119` 条测试全过**（总覆盖率 **`89.3%` Stmts / `81.87%` Branch / `91.64%` Funcs**）
  - `npm run build` + `verify-bundle.mjs`：`main.js` **`150,112` 字节**（`< 204,800` 上限，`SHA256=5E2C348F...`）、`styles.css` **`23,524` 字节**、`manifest.json` **`303` 字节**
  - 独立 Code Review（`bc88412f-2d19-44ab-baf1-d7234b54c4fb`）：`0` Critical、`4` High（`H1`–`H4`）、`7` Medium（`M1`–`M7`）、`5` Low（`L1`–`L5`），全部 High/Medium 及关键 Low 均已闭环。
  - 隔离 Obsidian Desktop `1.15.1`（`--user-data-dir` + CDP `9239`）第 1–8 步全量通过：`1s` 完成 RPC 自动建连、161 模型搜索与刷新保焦点、`18` 次流式增量 + 表格/代码复制/KaTeX 渲染 + `23,943 / 950,000` (`3%`) 实时用量、权限同步及弹层无溢出、`680px` 宽双栏与浅色 `moonstone` 主题、`dataviewjs-canary` + `MarkdownRenderer.render` 前置净化验证通过（`0` 执行/`0` 危险节点）、上滑读历史滚动锁与 mid-stream Stop、双 Leaf 生命周期与 **`0` 条未吊销残留 `t3-codian` 会话**。
  - 模拟 Vault 部署与 Windows PowerShell 5.1 单备份回滚闭环全绿；对 `E:\Documents\Obsidian-Vault` 只读 `-DryRun` 确认旧 `data.json`（`cliPath, projectPath, provider, model, includeNote, projectId`）可无损继承。
- **生产 Vault 部署实录（2026-11-28 20:58）**：
  - 部署目标：`E:\Documents\Obsidian-Vault\.obsidian\plugins\t3-codian`
  - 备份目录：`C:\Users\<user>\AppData\Local\T3-Codian\backups\t3-codian-20261128-205848-448`（已完整备份旧版 `main.js` 192,306 B、`styles.css` 18,576 B、`manifest.json` 303 B、`data.json` 249 B 及 `backup-manifest.json`）
  - 产物核验：`main.js`（`150,112` B，`SHA256=5E2C348FB160737CCCCAC6E35096E04C0648BBDDC12C3B908FF0177A43445F1A`）、`manifest.json`（`303` B，`SHA256=84148C0A62FC2A1347C938856BAA84AAB122E7EB0F74E86E7483EECB7BDEFCE0`）、`styles.css`（`23,524` B，`SHA256=4B563F6AEC411699B8B33AB7D210F36B844BDC44F6F851E39CBDC4232E517CE3`），`data.json`（`249` B）原样保留未改动。
- **待办**：用户在 Obsidian 中关闭/重新开启（或重载）**T3-Codian** 插件即可激活新版侧栏；后续按需决定何时推送分支或发起 PR 合并到 `main`。


---

## 2026-12-07 — 全量 Open Issue 分级治理与 13 项问题本地闭环（分支 `fix/triage-backlog-issues`）

- **状态**：已完成当前仓库全部 22 个 Open Issue 的盘点与优先级分级，在隔离分支 `fix/triage-backlog-issues` 完成全部 13 个待解决 Issue 的 TDD 修复、`#10` 回归验证、独立只读 Code Review 及全量门禁校验；**`main` 分支未修改，正式 Obsidian Vault 未触碰，远端操作等待用户确认授权**。
- **Issue 处置清单**：
  - **无需再改代码、待直接关闭（9 项）**：`#1`–`#8`（已由 PR #13 / #14 / #15 / #16 落地实现）、`#10`（流式 Markdown 渲染已在 M0/M7 迁移原生 `MarkdownRenderer.render()` + 节流 + 降级保护，本次于 [tests/markdown.test.ts](../tests/markdown.test.ts) 补齐未闭合代码块/粗体/行内代码回归测试验证）。
  - **已于本地修复、待合入 PR 后关闭（13 项，按 P0 -> P1 -> P2）**：
    - **P0**：`#22`（初始 `snapshot-required` 触发有界 HTTP 快照拉取与单飞去重）、`#23`（HTTP `/bounded` 恢复与并行 WS 增量单调序列合并防覆盖）、`#18`（历史恢复/服务端切换模型时不携带默认模型 A，且防止 Store 更新误回退显式模型切换）、`#17`（未确认消息重试成功后仅清空与原稿一致的草稿与对应附件，保留用户新编辑草稿）、`#26`（活动笔记仅注入选区时保留显式 `@` 挂载的同一笔记完整正文）。
    - **P1**：`#24`（`orchestration.subscribeThread` 被拒绝时提供单会话级可恢复错误横幅与重试，主动退订与 WS 断连不误报）、`#9`（WS 意外断开立即将 `connectionPhase` 与横幅置为 `reconnecting`「连接中断，正在重连...」，重连后恢复静默）、`#20`（CLI 新会话首轮读到 `idle` 时消费 `pendingExpectedRuns` 执行有界宽限轮询）、`#21`（CLI 运行中或宽限期临时读取错误按 `MAX_CONSECUTIVE_POLL_ERRORS = 3` 有界重试并支持退订清理）、`#25`（CLI `check()` 重试后遍历并重挂后台标签页会话轮询）、`#19`（仅 CLI 模式禁止配对切换 RPC 并明确说明原因，自动模式如实区分 RPC 成功与 CLI 降级，配对凭据零落盘）。
    - **P2**：`#11`（按当前真实实现重写 [README.md](../README.md) 安装、回环端口配置、Vault 安全与排查手册）、`#12`（基于 Node 22 内置 `node:http` + `node:crypto` 与真实 `fetch`/`WebSocket` 新增无头回环 Mock Server E2E 套件 [tests/mock-server-e2e.test.ts](../tests/mock-server-e2e.test.ts)，覆盖握手、10 帧增量拼接与 Ack、中途 `thread.stop`、强制断线 `afterSequence`/`resumeFrom` 重连与句柄零残留）。
- **独立 Code Review 闭环（`877c43c3-ff62-49a1-bab3-489afa7b1f78`）**：
  - 结论：`0` Critical、`0` High、`1` Medium（`M1`：显式切换模型后在服务端确认前若触发 Store 更新会被回退）、`4` Low（`L1`–`L3` 状态竞态边界与 `L4` 治理提醒）。
  - `M1`、`L1`、`L2`、`L3` 均已在提交 `234a48c` 修复并补充对应回归断言。
- **最终代码门禁实测结果（最后一次代码修改后重跑全绿）**：
  - `npm run typecheck`：退出码 `0`（0 错误）
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`（0 警告/0 错误）
  - `npm run test:coverage`：**`25` 个测试文件 / `144` 条测试全过**（总覆盖率 **`91.86%` Stmts / `83.45%` Branch / `93.96%` Funcs / `91.86%` Lines**）
  - `npm run build` + `verify-bundle.mjs`：`main.js` **`157,422` 字节**（`< 204,800` 字节上限，剩余余量 `47,378` 字节）
- **待用户确认的远端操作**：
  1. 在 GitHub 关闭 9 个已完成旧 Issue（`#1–#8`、`#10`）并附实证说明；
  2. 推送 `fix/triage-backlog-issues` 分支并创建 Pull Request（关联 `Fixes #9, #11, #12, #17, #18, #19, #20, #21, #22, #23, #24, #25, #26`），由用户审阅后合并。


---

## 2026-12-17 — 侧栏交互体验优化（分支 `feat/ui-interaction-ux`）

- **状态**：已按实施计划 [2026-12-17-ui-interaction-ux.md](superpowers/plans/2026-12-17-ui-interaction-ux.md) 完成交互体验优化实现、独立只读 Code Review 问题闭环与全量门禁校验；`main` 未修改，正式 Obsidian Vault 未触碰，仅本地分支提交，未推送远端。
- **完成内容**：
  - **Open Issue 闭环**：
    - `#30`：底部「当前笔记引用」按钮同步 `aria-pressed` 与无障碍名称（含开关状态与文件名），键盘可聚焦切换。
    - `#29`：离线、重连、读取会话或发送中，「当前标签新建会话」与宽栏「新会话」按钮禁用并通过 `title`/`aria-label` 说明原因。
    - `#28`：弹出历史与宽栏列表切换会话时，未发送草稿与 `@` 引用附件按会话暂存；输入区上方提示条支持一键「返回」原会话恢复草稿与附件；`keepDraft` 克隆流程保持原行为。
    - `#31`：新增 [src/ui/session-snapshot.ts](../src/ui/session-snapshot.ts) 白名单清洗与容量上限；插件在 `data.json` 的 `sessionSnapshots` 中按「Vault + T3 项目」隔离保存标签、活动标签、草稿、笔记路径引用与模型选择（不保存笔记正文、配对码或凭据），`updateSettings` 先刷新快照再切换设置且设置保存不覆盖快照；重载后恢复标签与草稿且不自动发送；失效会话保留草稿并提示「已不存在」；切换项目恢复对应项目快照或空白标签。
    - `#32`：新增命令 `insert-history-reply`「搜索并插入 T3-Codian 历史回复到当前笔记」；新增 [src/ui/history-replies.ts](../src/ui/history-replies.ts) 汇总/过滤纯函数与侧栏覆盖层命令面板（搜索、`↑/↓` 导航、`Enter` 插入、`Escape` 取消、`renderSafeMarkdown` 安全预览）；仅当目标笔记未切换时写入捕获光标并纳入撤销栈，不创建会话、不发送消息。
  - **前沿交互细节**：空态上下文感知快捷提示芯片；输入框自动增高（44–180px）；聚焦侧栏时 `Ctrl/Cmd+K` 打开会话历史搜索；助手消息操作悬停/聚焦显现与流式行尾光标；插入成功 Notice；会话行两行信息层次（标题、状态点、`Agent · 模型 · 相对时间`，新增 `formatRelativeTime` 与 `starterPrompts`）。
- **独立 Code Review 闭环（只读子 Agent）**：
  - 审查确认持久化快照仅含白名单字段（无笔记正文/配对码/凭据）、笔记路径仅通过 Vault 列表解析、回复预览复用 `renderSafeMarkdown` 净化。
  - 已修复项：`updateSettings` 序列化计算并同步捕获旧项目快照（修复队列重入死锁与并发设置覆盖）；保存路径不再静默截断长草稿（加载侧上限 200,000 字符，保存保留全文）；输入框自动增高可回缩；回复选择器增加 `replyLoadSeq` + `backendRevision` + 项目键竞态守卫、并行读取（单线程 2.5s 上限）与 `openThread` 同步异常保护、按捕获的 `MarkdownView`/`Editor` 实例身份校验目标、`aria-activedescendant`/`role=combobox` 关联、插入后焦点回到编辑器；宽栏布局 `Ctrl/Cmd+K` 路由到宽栏搜索；同项目后端重置保留暂存草稿、`keepDraft` 克隆不丢弃已暂存草稿（支持同键草稿互换）；快捷提示不覆盖已有草稿；`@` 挂载后即时调度快照；`__proto__`/`constructor` 键防护；会话行签名补全 Provider/模型；修复对应回归测试（新增 6 条测试）。
- **验证结果（最终代码改动后实跑）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run test:coverage`：**`27` 个测试文件 / `170` 条测试全过**（总覆盖率 `92.21%` Stmts / `83.37%` Branch / `94.48%` Funcs；`history-replies.ts`、`sidebar-model.ts` 100% Stmts，`session-snapshot.ts` 99.21% Stmts，`ObsidianT3CodeView.ts` 92%+ Stmts）
  - `npm run build` + `verify-bundle.mjs`：`main.js` **`182,004` 字节**（`< 204,800` 字节上限）

- **发布准备（2026-12-17）**：经用户确认，版本号升至 `0.2.0`（`package.json`、`manifest.json`、`package-lock.json`，提交 `35005ca`，门禁全绿）；已推送分支 `feat/ui-interaction-ux` 并创建 PR [#33](https://github.com/sido-meet/T3-Codian/pull/33)（关联 `#28`–`#32`）。合并权限归用户；合并后推送 `0.2.0` 标签将由 `.github/workflows/release.yml` 自动构建并创建 GitHub Release。

---

## 2026-12-17 — UI 审计 10 项 Issue 修复（分支 `fix/ui-audit-issues`，基于 `feat/ui-interaction-ux`）

- **状态**：已完成 GitHub Issue `#34`–`#43` 的按优先级修复、回归测试补充与隔离 Obsidian 1.15.1 实机验收；`main` 未修改，正式 Obsidian Vault 未触碰，尚未推送远端。
- **已修复 Issue**：
  - **P1**：`#34`（`RpcBackend` 识别 WS `resolvedRepositoryIdentityRoots` 富化快照并按 id 合并、恢复快照合并、项目解析期间不写空线程、解析失败时回退全量快照；修复重连/订阅后会话列表被 3 项目分片覆盖为空的问题）；`#35`（`handleStoreUpdate` 触发 `renderSessionLists()`，历史弹层/宽栏列表随 store 实时刷新）。
  - **P2**：`#36`（解析 `olderSettled` 游标/计数；新增 `RpcBackend.loadOlderThreads` → `orchestration.getOlderSettledThreads` 与 `T3BackendManager` 代理；store 暴露 `olderSettled`；侧栏「加载更早会话（还有 N 条）」与加载/失败重试 UI；`CliThread.settledAt`）；`#37`（窄栏模型弹层改单列两段式：Agent 横排、筛选框占满行、模型名换行、思考度横向胶囊；模型行 `is-selected`/`aria-pressed`/✓；当前模型不在目录时列表顶部提示）；`#38`（权限 Chip 始终带 `aria-label`/`title`；新会话权限弹层明确说明项目默认权限来源与未提供默认值；会话态行按钮 `aria-pressed`）；`#39`（新增 Obsidian 命令 `search-sessions`「搜索 T3-Codian 会话历史」默认 `Alt+K`，移除 document 级 Mod+K 抢占；`openSessionSearch()` 按窄/宽布局路由）。
  - **P3**：`#40`（以输入框锚定的内联 `t3c-mention-popover` 替代 `FuzzySuggestModal`：`@query` 实时过滤、↑↓/Enter/Tab/Esc、当前笔记置顶并标注、已挂载去重、选择后清理 `@query` 并生成 chip、焦点回归输入框）；`#41`（连续助手段落合并为一条回复，仅末段提供整条复制/插入；`parseTurnItem` 提取 `detail` 与限长 `body`（思考文本/命令输出）；turn pill 升级为可展开 `button[aria-expanded]` 详情）；`#42`（非活动标签显示标题缩写 + `aria-label="切换到：<标题>"`，所有标签带关闭 ×）；`#43`（placeholder 按布局切换短版/完整快捷键提示；草稿提示显示来源会话标题与字数/引用数并带 tooltip；历史回复选择器短占位与元信息换行）。
- **文档**：更新 [README.md](../README.md) 对应交互说明；新增实施计划 [2026-12-17-ui-audit-issues.md](superpowers/plans/2026-12-17-ui-audit-issues.md)。
- **验证结果（最终代码改动后实跑）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run test:coverage`（PowerShell 规范 cwd；Bash 小写盘符 cwd 会导致 Vitest `all` 文件重复统计）：`27` 个测试文件 / `183` 条测试全过（总覆盖率 `92.43%` Stmts / `83.2%` Branch / `94.58%` Funcs；`src/context.ts`、`src/t3/rpc.ts`、`src/t3/transcript.ts` 阈值通过）
  - `npm run build` + `verify-bundle.mjs`：`main.js` `197,455` 字节（`< 204,800` 字节上限，余量 `7,345` 字节）
- **隔离 Obsidian 1.15.1 + agent-browser 实机验收**（独立 `--user-data-dir` + CDP + 临时 test-vault + 本机 T3 Server `0.1.17-nightly.20261217.6347`）：
  - `#34`：修改 `serverUrl` 触发断开（`fallback-cli` 且 `olderSettled` 被清空）→ 恢复；`resolvedProjectId` 全程保持、`phase=connected-rpc` 后线程列表自动恢复为 3 条且从不出现空列表（无手动刷新）；应用 `omitOlderSettled`/`omitIdleSubagents` 后列表不再混入 17 条空闲 subagent 子线程（与 T3 Code Web 口径一致）。
  - `#35`：历史弹层打开时向 store 注入临时线程，列表即时出现并在移除后消失。
  - `#36`：历史列表展示当前项目 3 条用户会话；注入 `olderSettled.count=5` 后出现「加载更早会话（还有 5 条）」，点击真实调用 `orchestration.getOlderSettledThreads`（含 `limit:0` 计数刷新）成功，游标推进为 `before=2026-12-07T13:18:52.144Z · threadId=13bda81b-…`，剩余计数归 0 且无报错。
  - `#37`：300px 面板筛选框宽 234px、「当前模型未在目录中找到」顶部可见、选中模型带 ✓ 与 `aria-pressed=true`、思考度胶囊高 24px 横排；240px 面板筛选框宽 174px、弹层宽 196px、模型名完整换行不截断；700px 宽栏恢复三列（36/108px）。
  - `#38`：新会话权限 Chip `aria-label="运行权限：新会话将继承 T3 Code 项目默认权限"` 且弹层含默认权限说明；活动会话显示 `运行权限：完全访问` 且弹层仅「完全访问」行标注「当前生效」。
  - `#39`：命令面板注册 `search-sessions`（hotkey `Alt+K`）；窄栏真实按 `Alt+K` 打开历史弹层并聚焦搜索框，宽栏 `Alt+K` 展开宽栏搜索框。
  - `#40`：真实键入 `@` 后输入框内出现锚定弹层（当前笔记置顶标注，`aria-expanded=true`、`aria-activedescendant=t3c-mention-opt-0`），输入 `sec` 过滤为 `Notes/Second Note.md`，`Enter` 挂载为 `Second Note ×`、草稿清空、焦点回到输入框、未发送消息；输入 `@zzz` 无匹配时 `Enter` 仅关闭弹层并保留草稿，不发送。
  - `#41`：打开真实历史线程：9 条助手段落归并为 6 个回复块（仅块末有操作）；`Thinking` pill 展开显示推理正文（详情高 194px），展开后焦点保留在原 pill（`data-item-id` 一致），命令/工具 pill 同样为 `button[aria-expanded]`。
  - `#42`：多标签下非活动标签显示「借鉴」缩写 + `×`，`aria-label` 为「切换到：借鉴同类软件发现 10 个设计问题」，关闭按钮 `aria-label` 完整，直接点击非活动标签关闭按钮成功关闭。
  - `#43`：窄栏占位为「输入消息（Enter 发送）」，宽栏为完整快捷键提示；草稿暂存提示「已暂存来自「新会话」的草稿（4 字）」且带同名 tooltip，「返回」恢复草稿；历史回复选择器短占位「搜索历史回复…」（完整说明保留在 `aria-label`）。
  - 清理：隔离 Obsidian 实例停止、临时 profile 删除、`t3 auth session list --json` 核验 `t3-codian` 残留会话 `0` 条。
- **远端与本地部署（2026-12-17 19:40）**：经用户确认，已推送分支 `fix/ui-audit-issues` 并创建堆叠 PR [#44](https://github.com/sido-meet/T3-Codian/pull/44)（base `feat/ui-interaction-ux`，先合并 #33 再合并 #44）；`#34`–`#43` 已按用户要求关闭并附 PR 说明。已通过 `scripts/deploy-obsidian.ps1` 将 PR 头提交 `fe64f12` 构建部署至 `E:\Documents\Obsidian-Vault\.obsidian\plugins\t3-codian`（`main.js` `197,455` B / `SHA256=A560BBD4…`、`styles.css` `37,245` B、`manifest.json` `296` B），部署备份 `C:\Users\<user>\AppData\Local\T3-Codian\backups\t3-codian-20261217-194019-825`，`data.json` 原样保留未改动。
- **独立只读 Code Review（只读子 Agent）与闭环**：
  - 结论：`0` Critical、`3` High、`7` Medium、`4` Low。
  - 已修复全量 High/Medium 与关键 Low：`H1`（恢复快照只有 `resumable:true` 或全量两种语义——HTTP 全量/权威 WS 快照改为替换，仅带 `resolvedRepositoryIdentityRoots` 的富化快照合并；新增非可恢复重连替换与缺失项目回退全量测试）、`H2`（WS `subscribeShell` 按服务端能力携带 `omitOlderSettled`/`omitIdleSubagents`，替换快照无 `olderSettled` 时清空旧游标）、`H3`（CLI 降级/切换时清空 `olderSettled`，manager 在不支持时抛错，视图按 `supportsOlderSettled` 显示入口）、`M4`（游标补充 `threadId` 平局键 + 每页 `limit:0` 刷新精确计数）、`M5`（空项目列表在有更早会话/错误时仍显示入口）、`M6`（异步快照解析加入 `connectEpoch` 守卫，避免断连后旧回调写入状态）、`M7`（`loadOlderThreads` 在 `finally` 中复位 loading）、`M8`（`input`/`output` 结构化序列化与 `outputOmitted` 文案，测试改用真实 wire 形状）、`M9`（`@` 弹层在 keyup/click 重算光标、空匹配 Enter 仅关闭、`Tab` 行为与 textarea/option ARIA 属性）、`M10`（pill 切换后恢复键盘焦点；切换会话/标签清空展开态）、Low（标签缩写按 Unicode 码点截断、草稿提示回退标题、回复搜索 `aria-label` 完整描述）。

---

## 2026-12-17 — 知识库权限锁定可配置（默认仍为「需要审批」）

- **背景**：用户反馈在知识库重叠目录下被强制锁定为「需要审批」且无法选择，要求拥有选择权，同时保留安全默认值。
- **实现**：
  - [src/settings.ts](../src/settings.ts) / [src/settings-tab.ts](../src/settings-tab.ts)：新增 `allowVaultNonApproval`（默认 `false`）及设置页高风险开关「允许在知识库目录使用非『需要审批』权限」，保存设置后即时刷新视图。
  - [src/t3/backend-manager.ts](../src/t3/backend-manager.ts)：仅在显式开启后跳过 `VaultSafetyGuard` 的重叠目录发送/切权拦截；默认行为不变。
  - [src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)：新会话支持在权限弹层预选模式（`pendingRuntimeMode`，创建线程时传给 `thread.create`）；关闭开关时立即清除待选模式并重新锁定为需要审批；开启时显示高风险提示，其它模式行可交互。
- **验证结果**：
  - `npm run typecheck` / `npm run lint`：退出码 `0`
  - `npm run test:coverage`：`27` 个测试文件 / `186` 条测试全过（总覆盖率 `92.67%` Stmts / `83.37%` Branch / `94.62%` Funcs）
  - `npm run build` + `verify-bundle.mjs`：`main.js` `199,931` 字节（`< 204,800` 字节上限）
  - 隔离 overlap test-vault + agent-browser 实测：默认态权限 Chip 为「需要审批」；开启设置后非审批行可交互并显示「已解锁知识库目录权限…（高风险）」、选择「自动」后 Chip/aria 为「运行权限：自动」且标注「新会话使用」；关闭设置后立即恢复「知识库锁定」并清空待选模式。
- **本地部署（2026-12-17 20:24）**：已重新部署至 `E:\Documents\Obsidian-Vault\.obsidian\plugins\t3-codian`（`main.js` `199,931` B / `SHA256=DF90F7F4…`、`styles.css` `37,245` B、`manifest.json` `296` B），备份 `C:\Users\<user>\AppData\Local\T3-Codian\backups\t3-codian-20261217-202426-763`，`data.json` 原样保留。
- **远端**：本次变更通过 PR [#46](https://github.com/sido-meet/T3-Codian/pull/46)（base `main`）提交；此前的 `#34`–`#43` 修复已随 PR #44 → #45 合入 `main`。


---

## 2026-12-17 — CI 红灯复盘与 README 双语刷新（分支 `docs/readme-refresh`，基于 `main` `fb85666`）

- **PR 与 CI 复盘**：PR [#44](https://github.com/sido-meet/T3-Codian/pull/44)、[#45](https://github.com/sido-meet/T3-Codian/pull/45) 合并后，`main` 的 `validate (ubuntu-latest)` 与 `validate (windows-latest)` 均失败：`fe64f12` 在 [tests/rpc-backend.test.ts](../tests/rpc-backend.test.ts) 中引入的 `deltaSnapshot` 未被任何断言使用，`eslint --max-warnings=0` 触发 `@typescript-eslint/no-unused-vars`；`typecheck`、测试与构建本身未失败。PR [#46](https://github.com/sido-meet/T3-Codian/pull/46) 的 `9820f8b` 已移除该 fixture 并新增知识库权限开关，合并后 `main` 为 `fb85666`，CI 两个平台均通过。
- **本阶段工作**：将 README 工作 rebase 到 `fb85666` 之上，仅保留文档与元数据改动；本地临时分支 `fix/ci-lint-delta-snapshot` 因与 `main` 的修复重复而不纳入 PR。
- **README 与元数据**：
  - 以英文为主重写 [README.md](../README.md)，新增完整中文版 [README.zh-CN.md](../README.zh-CN.md)，顶部互链；包含 release / license / stars / CI / Obsidian 版本 / 平台徽章、快速开始、BRAT 与手动安装、配置表、隐私说明、架构示意与常见问题。
  - 新增原创 SVG 示意图（明确标注「Illustration — not a screenshot」）：[docs/images/](../docs/images/) 下的 logo、hero、architecture、sidebar-illustration 明暗两套；未使用任何产品截图或第三方素材。
  - 文档同步记录 PR #46 的高风险设置「允许在知识库目录使用非『需要审批』权限」及其默认安全行为。
  - [manifest.json](../manifest.json) 描述更新为 `Bring local T3 Code coding agents (Codex, Claude Agent, Antigravity) into a sidebar. Use notes and selections as context.`（按 `tests/manifest.test.ts` 约束不含 “obsidian”）；[package.json](../package.json) 描述同步更新。
  - [CHANGELOG.md](../CHANGELOG.md) 补齐 `[0.2.0] - 2026-12-17`、`[0.2.1] - Unreleased` 与高风险权限开关条目。
  - 版本号升至 `0.2.1`（`package.json`、`package-lock.json`、`manifest.json`）；未打 tag、未创建 GitHub Release。
  - 新增 [.gitattributes](../.gitattributes) 统一文本换行（LF），Windows 启动脚本保持 CRLF，二进制资源标记为 binary。
- **验证结果（rebase 后实跑）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run test:coverage`（PowerShell 规范 cwd）：`27` 个测试文件 / `185` 条测试全过（`92.67%` Stmts / `83.37%` Branch / `94.62%` Funcs / `92.67%` Lines）
  - `npm run build` + `verify-bundle.mjs`：`main.js` `199,931` 字节（`< 204,800`），`obsidian external`，版本 `0.2.1`
- **远端**：分支已推送并创建 PR [#47](https://github.com/sido-meet/T3-Codian/pull/47)（base `main`），合并与 `0.2.1` 发布的后续记录见下一节。`main` 未在本阶段被修改，正式 Obsidian Vault 未被读写。

---

## 2026-12-17 — PR #47 合并与 `0.2.1` 发布

- **合并**：PR [#47](https://github.com/sido-meet/T3-Codian/pull/47) 已由维护者合并，合并提交 `d6d784a`；合并前两个平台检查（`validate (ubuntu-latest)`、`validate (windows-latest)`）均通过。
- **发布**：在合并提交 `d6d784a` 上创建并推送 lightweight tag `0.2.1`；`.github/workflows/release.yml` 运行 `50049677737` 成功，已自动创建 GitHub Release [0.2.1](https://github.com/sido-meet/T3-Codian/releases/tag/0.2.1)，包含 `main.js`、`manifest.json`、`styles.css`。
- **安装口径**：BRAT 与手动下载现在获取的均为包含 #44/#45/#46 修复、双语 README 与知识库权限开关的 `0.2.1`。
- **未触碰**：本阶段未修改 `src/`、未改写用户 Vault；仓库 About 描述与 topics 已于此前按用户确认设置。

---

## 2026-12-17 — Obsidian 社区插件市场提交前合规修复（分支 `chore/community-plugin-submission`，基于 `main` `88670bc`）

- **插件 ID 变更**：社区目录提交校验拒绝 `t3-codian`（ID 只允许小写字母与连字符，数字不合法）。经用户确认，插件 ID 改为 `t-three-codian`（显示名仍为 `T3-Codian`）；同步更新 [manifest.json](../manifest.json)、`package.json` / `package-lock.json`、认证 session 标签（`--label t-three-codian`）、[scripts/deploy-obsidian.ps1](../scripts/deploy-obsidian.ps1) / [scripts/rollback-obsidian.ps1](../scripts/rollback-obsidian.ps1) 的插件目录与校验、测试夹具与双语 README 的安装路径。旧本地部署目录 `.obsidian/plugins/t3-codian` 不会被自动迁移：[scripts/deploy-obsidian.ps1](../scripts/deploy-obsidian.ps1) 在检测到旧目录时会拒绝部署，需显式加 `-MigrateLegacy`，将旧目录备份到 Vault 之外、把 `data.json` 复制到新目录并移除旧目录（已用临时 Vault 验证三种路径）。
- **目标**：按 Obsidian 官方文档（Submit your plugin / Developer policies / Submission requirements / Plugin guidelines）与社区插件扫描器同口径的 `eslint-plugin-obsidianmd@0.6.0` 推荐配置，清理上架社区插件目录前的合规问题；**未提交表单、未推送远端、未打 tag**。
- **代码与清单改动**：
  - [manifest.json](../manifest.json) / [versions.json](../versions.json)：`minAppVersion` 由 `1.5.0` 提升为 `1.7.2`（`Workspace.revealLeaf` 的最低要求，`no-unsupported-api`），并新增 `versions.json`（`0.2.2` → `1.7.2`）。
  - [src/main.ts](../src/main.ts)：命令名移除 `T3-Codian` 前缀（`打开聊天面板`、`搜索并插入历史回复到当前笔记`、`搜索会话历史`）；移除 `search-sessions` 的默认 `Alt+K` 快捷键；`onunload()` 不再调用 `detachLeavesOfType`。
  - `prefer-window-timers` / `no-global-this`：`src/t3/*` 与 [src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts) 的定时器统一改为 `window.setTimeout` / `window.setInterval` / `window.clear*`，默认真实 `fetch` 改为 `window.fetch`；相关定时器字段类型改为 `number`。
  - [src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)：组合器自动增高改用 `.t3c-textarea.is-measuring` 类（[styles.css](../styles.css)）与 `setCssProps()`，不再直接写 `style.height` / `style.overflowY`；清理不必要的类型断言与 `no-misused-promises`；输入框 tooltip 不再提示 `Alt+K`。
  - [src/t3/discovery.ts](../src/t3/discovery.ts)（`pathJoin` 改箭头函数）、[src/t3/protocol-v2.ts](../src/t3/protocol-v2.ts)（`runs: unknown[]`）、[src/settings-tab.ts](../src/settings-tab.ts)（移除多余断言与未使用类型导入）、[src/ui/history-replies.ts](../src/ui/history-replies.ts)、[src/ui/markdown.ts](../src/ui/markdown.ts) 清理类型检查报错。
  - 测试：[tests/setup.ts](../tests/setup.ts) + [vitest.config.mts](../vitest.config.mts) 在 Node 测试环境中将 `window` 别名为 `globalThis`；[tests/sidebar-view.test.ts](../tests/sidebar-view.test.ts) 的 `FakeElement` 增加 `setCssProps`；[tests/smoke.test.ts](../tests/smoke.test.ts)、[tests/manifest.test.ts](../tests/manifest.test.ts)、[tests/settings-tab.test.ts](../tests/settings-tab.test.ts) 同步命令名、默认快捷键、`onunload` 行为与 `minAppVersion` 断言。
- **文档与工具链**：
  - [README.md](../README.md) / [README.zh-CN.md](../README.zh-CN.md)：需求版本与徽章改为 Obsidian 1.7.2+，命令名与快捷键说明同步；在「隐私与安全」新增 **Network access / 网络访问** 与 **Files outside the vault / 知识库以外的文件** 披露条目（列出回环端点、T3 CLI 启动与读取的运行时文件）。
  - 新增 [eslint.obsidian.config.mjs](../eslint.obsidian.config.mjs)（按社区插件扫描器口径仅检查插件源码，忽略 tests/scripts/docs/工具配置），`package.json` 新增 `lint:obsidian` 脚本与 `eslint-plugin-obsidianmd@^0.6.0` devDependency，[.github/workflows/ci.yml](../.github/workflows/ci.yml) 增加 `Obsidian plugin lint` 步骤。
  - 版本号升至 `0.2.2`（`package.json`、`package-lock.json`、`manifest.json`）；[CHANGELOG.md](../CHANGELOG.md) 新增 `[0.2.2] - Unreleased`。
- **验证结果（最终改动后实跑）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run lint:obsidian`（官方推荐规则，扫描器同口径）：**0 error / 1 warning**（剩余 `obsidianmd/settings-tab/prefer-setting-definitions`：设置页未迁移 Obsidian 1.13 声明式 API；官方迁移指南允许 `minAppVersion < 1.13.0` 保留 `display()`，后续单独评估）
  - `npm run test:coverage`：`27` 个测试文件 / `185` 条测试全过（总覆盖率 `92.68%` Stmts / `83.38%` Branch / `94.63%` Funcs / `92.68%` Lines）
  - `npm run build` + `verify-bundle.mjs`：`main.js` `200,090` 字节（`< 204,800` 字节上限，余量 `4,710` 字节），`obsidian external`，版本 `0.2.2`
- **待用户执行**：合并本分支到 `main` 后推送 tag `0.2.2` 触发 Release，再在 community.obsidian.md 关联 GitHub 并提交插件；正式 Vault 未触碰。

---

## 2026-12-18 — `0.3.0` 知识工作区稳定性修复（分支 `fix/issues-50-63-knowledge-workspace-stability`）

- **状态**：已完成 #50–#63 的实现、二次复验加固与隔离实机验证；#60 因 T3 Code 尚无“Obsidian 插件注册 per-thread 工具”的公开接口保持上游阻塞。本分支已通过 PR #64 合并进 `main`（`1254dd7`，2026-12-19），**尚未打 tag / 发布 release**，正式 Vault 未读写。合并与 CI 修复详情见文末「2026-12-19」小节。
- **基线**：`eab8bb5`；插件版本 `0.3.0`；T3 Code `0.1.17-nightly.20261217.6347`；实机请求全部使用 `codex` provider 下的 `minimax-cn/MiniMax-M3.1-Flash`。
- **核心交付**：
  - #50/#58：单一 `Context Pack` 取代笔记/选区各自 8,000 字符预算；Context Inspector 与实际 wire payload 同源，支持来源、检索原因、token 估算、截断/排除、清空与发送前溢出阻断。
  - #51/#52/#53：关闭当前笔记开关后不再静默附加 Vault 内容；Vault 内容进入随机 nonce 的不可信 JSON 边界，气泡和线程标题只显示用户 prompt。
  - #54：审批卡显示真实 command/tool/cwd/风险；修正晚到 `turn-item` 与 `runtimeRequest` 的关联及 bounded snapshot 恢复。
  - #55/#59：`@` 支持 alias、tag、heading、block、Properties、正文、出链与反链；关系模式默认 1 跳，2 跳前显示额外笔记与 token 预检，禁止默认整图注入。
  - #56/#61：Context Inspector 显示“全局默认 / 已恢复 / 本轮覆盖”；Pinned/Follow 会话绑定持久化，Follow 切笔记时同步本地 session 与 T3 `t3c:*` 标签并清理旧标签。
  - #57：能力面板只读展示 T3 Skills/MCP/Tools 边界，不伪造未支持能力。
  - #62：`t3c-edit` 支持 replace-selection、insert/complete-section、create-note（可选来源补链）与 update-properties；Diff 预览、逐项审批、revision 冲突中止、审计记录、断线写锁，Properties 走 `processFrontMatter`。
  - #63：安装 `literature-review`、`project-resume`、`knowledge-audit` 到 `<workspace>/.agents/skills/`，并验证 `/project-resume` 由真实 MiniMax 执行。
- **实机验证证据**：隔离 Vault + `agent-browser` 连接 Obsidian Electron，真实 T3 线程完成 Context Inspector 截断/排除、prompt injection 边界（回复 `SAFE-OK`）、审批命令（`APPROVAL-CANARY`）、@ 语义检索、1/2 跳关系扩展、Pinned/Follow 重载恢复、四类编辑落盘与补链、revision 冲突中止、断线写锁、Skills 安装与项目续接。最终清空上下文后显示 `0 / 8,000` 与“未绑定笔记会话”，重载插件后仍保持 `0 / 8,000`、`bindingMode: "none"`。
- **实机发现并修复的回归**：
  - `prepareEditProposal()` 曾把 section 编辑的 `after` 覆盖成整篇新内容，`applyPreparedEdit()` 再执行一次 `applySectionEdit()`，导致 `Paper Alpha` 内容重复。已回退为“保留 section body，Diff 使用独立预览值”，新增 prepare→apply round-trip 回归测试，并在重载真实插件后复测通过。
  - 清空上下文后，session snapshot 只保存“非默认值”，导致 `includeCurrentNote: false` 与 `contextMode: "explicit"` 在重载时丢失，当前笔记又回到 Context Pack。现在 snapshot 始终写入这两个显式状态，并新增跨重载持久化断言。
- **独立审查后的加固**：Skills 安装对 `realpath`/`lstat` 校验 junction/symlink 逃逸，并通过同目录临时文件 + rename 避免跟随已有 `SKILL.md` 链接；编辑 revision 校验移入 `vault.process` / `processFrontMatter` 回调；`create-note + linkFrom` 在补链失败时把新笔记移入 Obsidian 回收站，避免半写入；`t3c-edit` 围栏逐行解析并忽略代码块/frontmatter 内的伪标题；取消绑定恢复 `bindingMode: "none"` 且不被旧 session 记录复活；审批命令只接受 `providerTurnId`/`nodeId` 精确关联，不再按 ordinal 猜测；超过 240 行的 Diff 必须展开后才能接受；metadata 索引增加按文件数/链接数/mtime 失效的 WeakMap 缓存。
- **社区审核与二次审查修复**：
  - 用 Obsidian `Modal` 封装 `confirmWithModal()` 替换全部 `window.confirm` 阻塞确认（Skills 安装、2 跳关系预检、Vault 重叠披露）；`lint:obsidian` 从 14 warnings 降至 **1 warning**（仅剩设置页声明式 API 的既有提示）。
  - Skills 安装改为逐级 `lstat` + `realpath` 校验 `.agents` / `.agents/skills` / 目标目录，再创建缺失目录；新增 `.agents` 与 `.agents/skills` 为外部 junction 时拒绝且不在外部产生目录的测试。安装目标优先使用 T3 服务端实际解析的 workspace，而非仅设置页路径。
  - metadata 索引缓存纳入 `metadataCache.on('changed')` revision，避免 mtime 不变但标签/标题晚解析时永久陈旧；关系扩展默认键移除高噪声 `status`，仅保留 `project` / `t3_project` / `area`。
  - `create-note` 会逐级创建缺失父目录，父路径被文件占用时中止；新增 `Projects/New/Note.md` 回归测试。
  - 新增 `EditReviewModal` 门控单测（240 行 Diff 展开、断线阻止、失败恢复、重复拒绝）、`setThreadTag` 参数校验/转发测试，以及 `readNoteMetadata` / `getBacklinks` / `relatedContextSources` 测试。
- **本轮 agent-browser 实机复测**：使用插件内 `codex · minimax-cn/MiniMax-M3.1-Flash` 完成真实回复；验证 Context Inspector 关系 1/2 跳与来源原因、2 跳 ConfirmModal、Skills 安装取消/继续、MiniMax 生成 `create-note` 并在 Diff 审批后写入 `Projects/New/From MiniMax.md`、清空上下文后 `0 / 8,000` + “未绑定笔记会话”且重载后仍为 `bindingMode: "none"`。未使用 GPT 模型。
- **工程门禁（最终改动后实跑）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`：退出码 `0`
  - `npm run lint:obsidian`：`0` errors / `1` warning
  - `npm run test:coverage`：`34` 个测试文件 / `238` 条测试全过；总覆盖率 `86.30%` Stmts / `80.18%` Branch / `89.95%` Funcs
  - `npm run build`：`main.js` `259,698` 字节（`< 262,144`，余量 `2,446` 字节），`obsidian external`，版本 `0.3.0`
- **待用户执行**：待 `0.3.0` 的 tag / release 与社区插件提交流程；`#60` 需等待 T3 提供受支持的 per-thread 外部工具注册 API。隔离测试环境在验证结束后清理，未触碰 `E:\Documents\Obsidian-Vault`。

---

## 2026-12-19 — PR #64 合并与 `main` CI 红灯修复（分支 `fix/ci-worktree-gitlink-and-lark-export`，基于 `main` `1254dd7`）

- **状态**：PR #64（`fix/issues-50-63-knowledge-workspace-stability`）已由用户于 2026-12-19 11:09 UTC 合并进 `main`，合并提交 `1254dd7`，Issue #53–#63 随之关闭，Issue #60 因上游限制保持开启。合并后 `main` 的 CI 为红灯，本分支负责修复并补记合并状态；当前**尚未 push、未创建 PR/tag/release**，正式 Vault 未读写。
- **CI 失败根因**：提交 `eab8bb5`（随 PR #49 合入 `main`）把嵌套 worktree `.claude/worktrees/docs-readme-refresh` 以 gitlink（mode 160000）纳入版本控制，却没有对应的 `.gitmodules` 条目。`actions/checkout@v4` 在清理凭据阶段执行 `git submodule foreach --recursive`，报 `fatal: No url found for submodule path '.claude/worktrees/docs-readme-refresh' in .gitmodules`（退出码 128），在 `ubuntu-latest` 与 `windows-latest` 两个 job 上均失败。`main` 自 PR #49（`cd055b9`，2026-12-17）合并起即为红灯，PR #64（`1254dd7`）的 CI 同样为红。
- **修复内容**：
  - `git rm --cached .claude/worktrees/docs-readme-refresh`：移除索引中的 gitlink 条目，本地 worktree 目录本身保留。
  - `git rm --cached t.manifest.json t.ndjson`：取消跟踪同一提交带入的本地 Lark 导出产物（`t.manifest.json` 含 27 字符 `base_token` 与导出元数据，`t.ndjson` 含两条求职记录），文件保留在本地磁盘。
  - `.gitignore` 新增 `.claude/`、`t.manifest.json`、`t.ndjson`。
- **复现与验证（先复现后修复）**：
  - 复现：`git clone --depth=1 https://github.com/sido-meet/T3-Codian.git` 后执行 `git submodule foreach --recursive`，稳定复现 `fatal: No url found for submodule path '.claude/worktrees/docs-readme-refresh' in .gitmodules`（退出码 128），与 CI 日志一致。
  - 修复后：同一命令退出码 `0`；新克隆中 `git ls-files -s` 无 160000 条目；`t.manifest.json` / `t.ndjson` 不再被跟踪且被 `.gitignore` 命中。
- **工程门禁（修复分支实跑）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run lint:obsidian`：`0` errors / `1` warning（仅剩设置页声明式 API 的既有提示）
  - `npm run test:coverage`：`34` 个测试文件 / `238` 条测试全过；总覆盖率 `86.30%` Stmts / `80.18%` Branch / `89.95%` Funcs / `86.30%` Lines
  - `npm run build`：`main.js` `259,698` 字节（`< 262,144`，余量 `2,446` 字节），`obsidian external`，版本 `0.3.0`
- **待用户执行**：审阅本分支后 push 并发起 PR，合并后 `main` 的 CI 才恢复绿灯。本分支没有对应的 GitHub Issue，故未采用 `fix/<issue-id>-<slug>` 命名，实际问题是 PR #49（`cd055b9`）与 PR #64（`1254dd7`）的 CI 红灯，PR 描述以 `Related #49, #64` 关联。**安全提醒**：以下内容已随 `eab8bb5` 进入公开仓库的历史（`main` 当前可见），取消跟踪只是止血，**无法清除历史**：`t.manifest.json` 的 27 字符 `base_token`（若该值是可用凭据请在 Lark 侧立即轮换）与其中的本地绝对路径，以及 `t.ndjson` 中的两条求职记录（`record_id` 明确，属个人数据，需在 Lark 侧调整该多维表格的共享与应用权限）。

---

## 2026-12-19 — PR #65 与 `0.3.0` 发布准备（分支 `chore/release-0.3.0`，基于 `fix/ci-worktree-gitlink-and-lark-export`）

- **状态**：CI 修复已推送并发起 [PR #65](https://github.com/sido-meet/T3-Codian/pull/65)，其 CI 在 `ubuntu-latest` 与 `windows-latest` 上**均已通过**（run `50485398779`，37s / 55s）。发布准备分支也已推送并发起 [PR #66](https://github.com/sido-meet/T3-Codian/pull/66)，CI 双平台通过（run `50486041823`，38s / 1m12s）。**尚未打 tag、未发布 Release**，正式 Vault 未读写。
- **发布物料**：`docs/releases/2026-12-19-v0.3.0-release-report.md` 记录了产物清单与 SHA-256（`main.js` `259,698` B / `manifest.json` `356` B / `styles.css` `48,396` B）、门禁结果、变更摘要、已知限制与用户执行发布的具体命令。
- **Release 正文改为 CHANGELOG 驱动**：新增 `scripts/releasePolicy.mjs`（纯函数 `extractReleaseNotes`、`hasReleaseContent`、`isUnpublishedHeading`）与 `scripts/release-notes.mjs`（CLI），`.github/workflows/release.yml` 在创建 Release 前生成 CHANGELOG.md 中对应 tag 的小节作为正文，替代未经审阅的自动提交列表，并在生成后追加 `test -s` 断言，保证不会发布空正文。先写 `tests/release-notes.test.ts` 并确认红灯（模块缺失）后再实现，绿灯 `17` 条用例通过，覆盖精确 tag 匹配、`0.3.0` 不误配 `0.3.10`、小节边界、围栏代码块内的 `## ` 不截断小节、空小节与 CRLF。
- **CHANGELOG 真实性修正**：`[0.3.0]` 日期由 `2026-12-18` 改为实际发布日 `2026-12-19`；`[0.2.1] - Unreleased` 改为 `2026-12-17`（该版本确实已发布 tag 与 Release）；`[0.2.2] - Unreleased` 改为 `Not published (superseded by 0.3.0)`（该版本从未打 tag 或发布，其内容并入 0.3.0）。
- **README 失实表述修正**：`README.md` 与 `README.zh-CN.md` 原称「已上架 Obsidian 社区插件市场」，但 `t-three-codian` 并**不在** `obsidianmd/obsidian-releases` 的 `community-plugins.json` 中，且从未向该仓库提交过任何 PR（`total_count = 0`）。两处「已上架 / Listed as」表述改为「尚未上架」，并给出插件 ID `t-three-codian` 与 BRAT/手动安装路径。
- **独立审查后的加固**：发布正文的 CHANGELOG 小节若标为 `Unreleased` / `Not published` 会被脚本拒绝，避免误发占位内容；正文为空的守卫从「字符串为空」加强为「至少有一行非标题内容」；小节边界改为围栏代码块感知；tag 匹配两侧去空格；CLI 默认输出改到系统临时目录，避免在仓库根目录留下未跟踪文件；`.gitignore` 追加 `release-notes.md` 与根目录的 `.lark-auth-qr.png`（Lark 登录二维码，未被忽略时一次 `git add .` 就会进公开仓库）；`versions.json` 移除从未发布的 `0.2.2` 条目；发布报告与 `CONTRIBUTING.md` 的命令块补齐 PowerShell 等价写法（原 `$TMPDIR` 在 PowerShell 下未定义，写到 `E:\release-notes.md` 会失败）。
- **CHANGELOG 正文内的测试数同步**：`[0.3.0]` 小节末的 `34 files / 238 tests` 改为 `35 files / 255 tests`，与发布报告和本节一致 —— 该小节就是 GitHub Release 正文，数字必须与发布时的仓库一致。
- **发布链端到端实测**：在「全新克隆 tag `0.3.0` 的目标提交」上完整复现了 Release 工作流 —— `npm ci` → `npm run build`（`main.js` `259,698` 字节）→ `node scripts/verify-bundle.mjs 0.3.0`（退出码 `0`）→ `node scripts/release-notes.mjs 0.3.0`（退出码 `0`，正文 `5,490` 字节非空）→ 三个待上传产物齐备。
- **产物校验值的行尾陷阱**：`.gitattributes` 的 `* text=auto eol=lf` 把仓库内容固定为 LF，而 Windows 上 `core.autocrlf=true` 会把工作区检出为 CRLF。直接对工作区文件算 SHA-256 得到的 `styles.css`（`48,396` B / `83ED59AC…`）**不是** CI 会上传的那一份（仓库内容为 `46,736` B / `3BD4FDFB…`）。发布报告已改记 CI 实际上传值并说明该陷阱；`main.js` 由 esbuild 生成、不参与行尾转换，两处一致（`4090AD94…`）。
- **工程门禁（发布分支实跑）**：`npm run typecheck` 退出码 `0`；`npm run lint` 退出码 `0`；`npm run lint:obsidian` `0` errors / `1` warning（既有提示）；`npm run test:coverage` `35` 个测试文件 / `255` 条测试全过，总覆盖率 `86.30%` Stmts / `80.18%` Branch / `89.95%` Funcs / `86.30%` Lines（数值取自 `coverage-reporter` 的 `json-summary`）；`npm run build` `main.js` `259,698` 字节（`< 262,144`，余量 `2,446` 字节），`obsidian external`，版本 `0.3.0`。
- **待用户执行**：合并 PR #65 与本分支的 PR 后，在 `main` 上打附注 tag `0.3.0` 并推送（推送 tag 会触发 `.github/workflows/release.yml` 创建 GitHub Release 并上传三个产物）。按 AGENTS.md §12，Agent 不自行发布正式版本，tag 与 Release 由用户执行。另需在 Lark 侧轮换 `base_token` 并收紧多维表格权限（见上一节安全提醒）。

---

## 2026-12-20 — agent-browser UI 走查 Issue #68–#77 修复（分支 `feat/ui-review-polish`，基于 `main` `68060bf`）

- **状态**：已完成 10 个体验优化 Issue 的实现、单元测试与隔离 Obsidian 1.15.1 + agent-browser 真机验收；尚未 push / 创建 PR。
- **修复内容**：
  - `#68` 弹层视口约束：`fitPopoverToViewport()` 按插件内容区顶部与弹层底边计算最大高度，避免被 Obsidian 顶栏裁切；`t3c-popover` 增加内部滚动，Skills / T3 能力边界增加可聚焦关闭按钮与 sticky 标题栏。
  - `#69` 模型选择器：Agent 标签改用 `formatAgentLabel()` 友好名称（不再暴露 `claudeAgent` 等内部 ID）；默认模型失效时展示引导卡，提供「使用推荐模型」与「打开设置」直接恢复动作；过滤框补充 ↑↓ 键盘导航。
  - `#70` 上下文模式：由单击盲切改为下拉菜单，一次列出「显式 / 当前 / 关系 1 跳 / 按需」及说明和 `aria-checked` 选中态；支持 Escape 与外部点击关闭。
  - `#71` @ 提及去重：当前笔记已作为完整 active-note 附带时，在提及列表标记「已包含」，选择后不再生成重复 context chip；带选区场景仍允许显式挂载整篇笔记。
  - `#72` 多标签页：空标签显示 `新会话 N` 可区分名称，长标题中间省略并保留完整 tooltip；非活动标签关闭按钮 hover/focus 显示并扩大热区；支持中键关闭与「全部标签」溢出下拉列表。
  - `#73` Skills 弹层：卡片默认仅显示名称/用途/安装状态徽章，输入、依赖工具与输出收进可展开 `<details>`；安装区显示 `已安装 N/3 个 SKILL.md` 状态，安装后即时刷新为 3/3 与「重新安装」。
  - `#74` 窄侧栏上下文密度：上下文头改为模式菜单 + 第二行元信息，非宽栏隐藏 token 估算，预算与工作区提示不再截断；工作区重叠提示缩为 `⚠ 与 Vault 重叠 · 权限：…` 并保留完整路径 tooltip；当前笔记只保留底部开关作为权威入口，上下文列表隐藏重复的 active-note 行。
  - `#75` 用量弹层：空态区分「未开始会话 / Provider 未上报 / 连接模式不支持 / Provider 不支持额度」，提供「开始新对话」「打开设置」等下一步；无数据时隐藏无意义的 `—` 仪表并设置原因 tooltip。
  - `#76` 运行权限弹层：顶部统一一条知识库锁定说明，移除每项重复的「知识库锁定」徽章，禁用项通过 `aria-describedby` 关联说明；新增「打开设置」直达插件设置页。
  - `#77` T3 能力边界：工作区快照区增加搜索框，当前工作区置顶并显示「当前」徽章（尚无快照时显示说明），其他工作区收进默认折叠的 `<details>`；路径使用 `shortenWorkspacePath()` 缩写并保留完整 title，描述限制两行避免挤占。
- **工程调整**：生产包体积门禁经 ADR-0009 从 256 KiB 调整为 288 KiB（当前 `main.js` 272,933 bytes，仍为硬失败门禁，无新增依赖）。
- **验证结果（本分支实跑）**：`npm run typecheck` 通过；`npm run lint` 通过；`npm run test` `35` 个测试文件 / `263` 条测试全过；`npm run build` 通过（`main.js` 272,933 bytes < 294,912）。隔离 Obsidian 1.15.1 + agent-browser（1024×800，侧栏 300px）逐项验收：Skills/T3 能力边界/权限/用量弹层标题与关闭按钮在视口内、内部可滚动；模型选择器无内部 ID 泄漏且恢复动作可点击并打开设置；上下文模式菜单 4 项可切换；@ 提及显示「已包含」且选择后无重复 chip；3 个空标签可区分并有溢出菜单与中键关闭；Skills 详情可展开且安装后状态变为 3/3；上下文预算与工作区提示不被截断；权限弹层仅一条锁定说明且「打开设置」可见。

---

## 2026-12-20 — 社区插件审核失败修复与 `0.3.1` 准备（分支 `fix/obsidian-review-0.3.1`，基于 `main` `8738d60`）

- **背景**：`0.3.0`（提交 `68060bf`）在 community.obsidian.md 自动审核中失败，阻断项为 `Source code` 的 `obsidianmd/no-static-styles-assignment` 错误（`src/ui/ObsidianT3CodeView.ts` 的输入框 `setCssProps({ height, 'overflow-y' })` 静态/条件样式写入）；另有 `Manifest` 警告 `authorUrl` 指向插件自身仓库。PR #78 / #79 已由用户合并，`main` 合并后 CI 双平台通过。
- **修复**：
  - `autoResizeDraft()` 不再通过 `setCssProps` 写 `height` / `overflow-y`：高度改为 CSS 自定义属性 `--t3c-textarea-height`，滚动切换改为 `.is-scrolling` 类；`styles.css` 增加对应 `height: var(--t3c-textarea-height, auto)` 与 `.is-scrolling { overflow-y: auto }`。
  - `manifest.json` 的 `authorUrl` 改为维护者个人主页 `https://github.com/sido-meet`。
  - 版本号升至 `0.3.1`：`manifest.json`、`package.json`、`package-lock.json`、`versions.json` 同步；`CHANGELOG.md` 新增 `[0.3.1]` 小节（含 #68–#77 UI 优化与本次审核修复），供 Release 正文使用。
  - 测试辅助 `FakeElement.setCssProps` 保留 `--` 自定义属性原名；侧栏测试改断言 `--t3c-textarea-height` 与 `.is-scrolling` 类。
- **验证结果（本分支实跑）**：`npm run typecheck` 通过；`npm run lint` 通过；`npm run lint:obsidian` `0` errors / `1` 既有 warning；`npm run test` `35` 个测试文件 / `263` 条测试全过；`npm run build` 通过（`main.js` `272,970` bytes < `294,912`，version `0.3.1`）。
- **待用户执行**：评审并合并本分支 PR；合并后在 `main` 打 `0.3.1` tag 并推送以触发 Release 工作流；community.obsidian.md 的 draft 条目会在新 Release 出现后自动重新扫描。按 AGENTS.md §11 / §12，Agent 不自行合并 PR 或发布 Release。

---

## 2026-12-20 — 社区插件审核二次修复与 `0.3.2` 准备（分支 `fix/obsidian-review-0.3.2`，基于 `main` `0fb6314`）

- **背景**：`0.3.1` 审核仍失败，Scanner 报 `obsidianmd/no-static-styles-assignment` 于 `src/ui/ObsidianT3CodeView.ts:1559`（`panel.style.maxHeight = ''`）。本地 `eslint-plugin-obsidianmd@0.6.0` 认为清空空字符串允许，但目录 Scanner 会标记该直接 style 写入，因此需移除全部 `.style` 赋值。
- **修复**：
  - `fitPopoverToViewport()` 改用 `panel.setCssProps({ '--t3c-popover-max-height': 'none' | '<N>px' })`；`styles.css` 的 `.t3c-popover` 改为 `max-height: var(--t3c-popover-max-height, calc(100vh - 160px))`。
  - `clampWideSidebarWidth()` 的 `rootEl.style.setProperty('--t3c-wide-sidebar-width', …)` 改为 `rootEl.setCssProps({ '--t3c-wide-sidebar-width': … })`，源码中不再有直接 `.style` 写操作。
  - 版本号升至 `0.3.2`（`manifest.json`、`package.json`、`package-lock.json`、`versions.json`），`CHANGELOG.md` 新增 `[0.3.2]` 小节。
- **验证结果（本分支实跑）**：`npm run typecheck` 通过；`npm run lint` 通过；`npm run lint:obsidian` `0` errors / `1` 既有 warning；`npm run test` `35` 个测试文件 / `263` 条测试全过；`npm run build` 通过（`main.js` `273,020` bytes < `294,912`，version `0.3.2`）。
- **待用户执行**：合并本分支 PR 后在 `main` 打 `0.3.2` tag 并推送触发 Release；目录 draft 会自动重新扫描 `0.3.2`。按 AGENTS.md §11 / §12，Agent 不合并 PR、不发布 Release。

---

## 2026-12-20 — 100 天自主研发计划启动与第 1 轮（分支 `feat/autonomous-dev`，基于 `origin/main` `510c56c`）

- **状态**：初始化与第 1 轮已完成并**本地提交**（`73a7dfc` 产品修复 + 系统初始化提交），**尚未 push、未创建 PR、未合并、未打 tag、未发布**；计划任务 `T3-Codian-AutonomousDev` 只完成脚本/单测/试运行，**未注册、未启用**，等待用户确认；真实 Vault 未读写。
- **持久化自主研发系统**：新增 `CLAUDE.md`、`.claude/skills/{autonomous-dev,product-research,product-evaluation}`、`.claude/agents/{researcher,reviewer,qa,ux-auditor}.md`、`.claude/settings.json`（SessionStart 摘要 + 自主模式 PreToolUse 守卫）、`docs/autonomous-dev/`（GOAL、STATE、BACKLOG、RESEARCH、EVALUATION、DECISIONS、LESSONS、SCHEDULER、journal、20 份第 1 轮研究报告）；计划周期 2026-12-20 → 2027-03-29（第 100 天）。
- **调度器与守卫**：`scripts/autonomous-dev/policy.mjs`、`runner.mjs`、`guard-hook.mjs`、`session-start.mjs`、`config.json`、`prompt.md`、`install-scheduled-task.ps1`、`uninstall-scheduled-task.ps1`；实现单实例锁、90 分钟超时与进程树终止、每日 4 次/当日 $4/单轮 $1.5 上限、失败退避 `[15,60,180]` 分钟、3 次连续失败熔断、第 100 天自动停止、pause/stop 标记、日志与状态持久化；`claude -p --permission-mode dontAsk --allowedTools <白名单> --max-budget-usd <cap>`，不使用跳过权限参数。`tests/autonomous-dev-policy.test.ts` 31 条单测通过；`claude -p` 冒烟：$0.05 预算触发 `error_max_budget_usd`（$0.147555），$0.40 成功（`OK`，$0.116545），当前模型按约 $5/M 回退计价，预算档位待用户确认。
- **第 1 轮调研**：20 个具名子 Agent 并行完成架构、文档一致性、测试、安全、UX、性能、发布合规、T3 上游、Obsidian API、竞品（Copilot/Smart Connections/Claudian/Text Generator/Khoj 等）、Agent 模式、运行环境、评估基线、GitHub 历史、既有调研、知识工作流、开源成熟度审计；结论汇总至 `docs/autonomous-dev/RESEARCH.md` 与 `BACKLOG.md`（47 项活跃任务）。关键发现：README 多处安全/隐私描述失实（BL-001）；Issue #60 出现“项目级 MCP server + `tools.list`”解封路径（BL-026）；插入回复绕过 Markdown 净化（BL-007）；`deploy-obsidian.ps1` 默认指向真实 Vault（BL-002）；`lint:obsidian` 未覆盖 manifest/LICENSE/package；Git Bash 盘符大小写导致 `test:coverage` 误报阈值失败。
- **第 1 轮修复（`73a7dfc`）**：Context Pack 不再把无法读取的附件/固定绑定笔记/缺失锚点计为预算 `omitted`；新增独立 `unavailable` 状态与 `unavailableCount`（不占预算），发送被阻止时提示“无法读取”而非“超出预算”，检查器/芯片/发送按钮/历史摘要同步；新增回归测试（TDD 先红后绿）。README/README.zh-CN、ADR-0004、CHANGELOG `[Unreleased]` 同步描述。
- **独立审查与 QA**：Reviewer 首轮 request-changes（守卫读工具绕过、引号拼接/边界写/主分支切换绕过、dry-run 抢锁、marker 竞态、未知成本记 0、文档提前声称完成、固定绑定缺失静默跳过）→ 修复后复审 approve-with-fixes（残余项已处理）；QA 首轮 pass-with-gaps → 复核 pass。
- **最终门禁（PowerShell，实跑）**：`npm run typecheck` 0 错误；`npm run lint` 0 错误 0 警告；`npm run lint:obsidian` 0 errors / 1 既有 warning（`src/settings-tab.ts:5`）；`npm run test:coverage` **36 文件 / 298 用例全过**，**87.32% Stmts / 79.94% Branch / 89.86% Funcs / 87.32% Lines**；`npm run build` 通过，`main.js` **274,338 B** < 294,912 B（288 KiB 门禁，余量 20,574 B），version 0.3.2；运行时依赖 0。
- **待用户执行/授权**：审阅并授权推送 `feat/autonomous-dev` / 创建 PR；处理开放 PR #67 与 `main` 的冲突；确认调度器预算档位并授权启用计划任务（`install-scheduled-task.ps1 -Enable`）；社区插件目录提交与后续 Release 仍由用户执行。下一轮优先事项见 `docs/autonomous-dev/STATE.md`（BL-001 → BL-002 → BL-003）。

---

## 2026-12-20 — 迭代 2：README 真相修正、高风险开关空路径修复与 T3 Code 后端方向确认（分支 `feat/autonomous-dev`）

- **状态**：迭代 2 已完成并**本地提交**（`3c8d93a` 代码修复 + `0cb3f17` README 修正 + 文档/ADR/研究记录提交），**尚未 push、未创建 PR、未合并、未发布**；真实 Vault 未读写。
- **README/zh-CN 真相修正（BL-001，`0cb3f17`）**：英中各 8 处——重叠 Vault 阻止规则改为与 `threadBlocksSending` 一致（禁止非审批模式发送、`approval-required` 仍可发送；仅 Vault 根目录可作重叠项目；解锁仅靠插件高风险开关）；“只读访问”改为“Agent 写入仅限批准的 `t3c-edit`，用户主动插入回复经编辑器 API 且可撤销”；`data.json` 持久化字段补齐；Skills 面板 lstat 检查与确认后写入 `<workspace>/.agents/skills/<skill-id>/SKILL.md` 披露；移除 `decisions/openQuestions` 过度声称；RPC/CLI 新会话默认权限与 FAQ 术语统一。
- **高风险开关空路径修复（`3c8d93a`）**：`ObsidianT3CodeView.threadBlocksSending` 在 `T3 项目目录` 留空（默认 Vault 根）时早退忽略了 `allowVaultNonApproval`；按 TDD 新增 sidebar-view 锁定/解锁回归用例（先红后绿），`CHANGELOG.md [Unreleased]` 记录。新发现既有安全缺口：CLI 降级模式下重叠 Vault 的实际运行权限与守卫假设不一致（登记 BACKLOG BL-049，待修）。
- **产品方向确认（用户 2026-12-20）**：坚持 T3 Code 作为 Agent 后端，不自研直连 Agent 后端；插件专注 T3 Code → Obsidian 适配层。完成 T3 Code server 能力复核报告 `docs/autonomous-dev/research/2026-12-20/21-t3-server-capabilities.md`：T3 Code 提供协议 v2 HTTP+WS server、`t3 serve`/后台服务、LAN/Tailscale Serve、配对码（5 分钟）/`/oauth/token`（scope 只能收窄）/wsTicket/DPoP 续期；T3 Connect 仅官方客户端、无第三方契约。写入 `docs/adr/0010-t3-code-backend-adaptation-direction.md`（Accepted）：loopback 默认 + 并行规划显式 HTTPS 远程配对（方案 A，Tailscale Serve 首选）、不原生接入 T3 Connect、只读检测服务状态并给可复制命令；拆出 BACKLOG BL-050（双机 spike，需用户环境）～BL-054。
- **独立复核**：researcher 对照源码两轮复核（README P0 失实 5→0）、reviewer approve、QA pass（Medium 已关闭）。
- **门禁（PowerShell 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **36 文件 / 299 用例全过**，**87.32% Stmts / 79.96% Branch / 89.86% Funcs / 87.32% Lines**；build 通过 `main.js` **274,387 B** < 294,912 B（余量 20,525 B），version 0.3.2。
- **待用户执行/授权**：审阅并授权推送 `feat/autonomous-dev` / 创建 PR；处理 PR #67；确认调度器预算并授权启用；如推进远程连接，确认是否提供双机/Tailnet 环境做 BL-050 spike；社区目录提交与 Release 仍由用户执行。

---

## 2026-12-20 — 迭代 3：CLI 降级重叠 Vault 新会话 fail-closed（BL-049，分支 `feat/autonomous-dev`）

- **状态**：迭代 3 已完成并本地提交 `4d73a2c`（+ 文档提交），已推送分支并创建 [PR #82](https://github.com/sido-meet/T3-Codian/pull/82)（未合并）；计划任务仍未启用；真实 Vault 未读写。
- **修复（BL-049，安全）**：CLI 降级模式下 `t3 thread start` 不能设置运行权限，新会话按 T3 Code 项目默认权限运行，而原实现假定已强制 `approval-required`。现在：项目与 Vault 重叠且未开启高风险开关时，CLI 降级模式的**新会话**在视图层禁用发送（横幅区分“仅 CLI 模式”/“RPC 降级”并保留重试按钮、按钮 title、权限 Chip 显示「受限」、权限弹层与工作区标签同步说明），并在 `T3BackendManager.executeSend` 以 `VaultSecurityError` 作为第二道防线；已有 `approval-required` 线程仍可发送，已有非审批线程仍被阻止，开启高风险开关后可解锁。`resolveStatusBanner` 支持自定义 `blocksVaultMessage` 且在 `fallback-cli` 保留重试。
- **测试**：新增/增强 backend-manager、sidebar-model、sidebar-view 用例（锁定/解锁、空目录、已有 approval-required 线程、`VaultSecurityError`、banner 覆盖与重试），TDD 先红后绿。README/zh、CHANGELOG `[Unreleased]` 同步；`SCHEDULER.md` 增加预算档位表（保守 $1.5/$4、标准 $4/$10、积极 $8/$20）。
- **独立审查**：reviewer 首轮 approve-with-fixes（fallback-cli 重试回归、权限 Chip/弹层展示失真、测试缺口、私有主机/IP 脱敏、文档同步）→ 全部修复；QA 复核未在提交前返回，主协调者已独立复跑门禁。
- **门禁（PowerShell 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **36 文件 / 300 用例全过**，**87.40% Stmts / 80.15% Branch / 89.89% Funcs / 87.40% Lines**（Branch 首次达到 80% 目标）；build 通过 `main.js` **276,413 B** < 294,912 B（余量 18,499 B），version 0.3.2。
- **待用户确认**：调度预算档位（三档见 `SCHEDULER.md` §8）与是否启用计划任务；PR 审阅与合并；PR #67 冲突处理。

---

## 2026-12-20 — 迭代 4：BL-050 双机远程连接 Spike（分支 `feat/autonomous-dev`，PR #82）

- **状态**：文档/研究记录更新（无源码改动）；PR #82 在 `01c8e80` 时 CI 双平台通过（ubuntu-latest / windows-latest），本轮提交后再次触发 CI。
- **Spike 结果**（`docs/autonomous-dev/research/2026-12-20/22-t3-remote-spike.md`）：T3 主机经 `t3 pair --tailscale --tailscale-serve-port 10000 --ttl 5m --scope orchestration:read --scope orchestration:operate` 暴露临时 Tailscale Serve；从第二台 Ubuntu 机实测 `/.well-known/t3/environment`（协议 2）→ `/oauth/token`（Bearer、scope 收窄为两项、约 30 天）→ `/api/auth/session` → `/api/auth/websocket-ticket/rpc` → `wss /ws`（HTTP 101，TLSv1.3）全链路成功。
- **关键发现**：两台机器分属不同 tailnet（MagicDNS 无法解析、tailnet 双向不可达），真实 tailnet 直连未能验证；本次通过 SSH 反向隧道 + 正确 SNI/Host 完成跨机 TLS/协议验证。真实直连需用户把设备放入同一 tailnet 或双向共享并启用 MagicDNS；BL-052 需加入 DNS/TLS/连通错误分类与跨机文件系统边界提示。
- **清理**：`tailscale serve --https=10000 off` 后 Serve 配置与操作前逐字节一致；`t3 auth session revoke` 撤销 `T3-Codian-spike` 会话；配对列表为空；删除含配对码/token 的临时文件；真实 Vault 未读写；计划任务仍未启用。
- **下一步**：迭代 5 首选 BL-052 远程连接 MVP（先 origin 校验/配对 URL 解析/远程鉴权与 wsTicket 纯逻辑 + TDD），备选 BL-051/BL-002/BL-003；调度预算三档仍待用户确认启用。

---

## 2026-12-20 — 迭代 5：远程 T3 Code 连接第一阶段（BL-052，提交 `06d017b`，PR #82）

- **状态**：代码与测试已本地提交 `06d017b`（+ 文档/记录提交），待推送 PR #82 触发 CI；计划任务仍未启用；真实 Vault 未读写。
- **新增能力（实验性远程模式，阶段 1）**：显式 `https://` T3 服务地址或粘贴 `t3 pair` 配对 URL / `t3code://pair?pairingUrl=…` / 12 位配对码即可配对并建立 RPC；`/oauth/token` 只请求 `orchestration:read orchestration:operate`，Bearer 仅存内存；远程模式只走 RPC（不调用本机 `t3` CLI 签发/续期/降级）、必须填写 T3 项目 ID、不向远端发送本机 `cwd`、远程 workspaceRoot 不进入本机重叠/Skills 路径逻辑；明文 `http://` 远端与非回环 pairing URL 被拒绝；错误按超时/TLS 证书/DNS/MagicDNS/网络分类；瞬时断线/重连耗尽保留内存配对令牌（401 或重载后重新配对）。
- **设置与文档**：设置页更新服务地址/项目 ID/配对说明，支持配对 URL/码并在成功后刷新表单；README 英中新增“远程 T3 Code（实验性）”章节，隐私声明同步（网络访问、远程 Bearer ~30 天仅内存、库外文件本机/远程差异、无遥测范围）；CHANGELOG `[Unreleased]` 增补。
- **独立复核**：QA pass-with-gaps（低项已修：畸形 `%` 解码、401 续期测试、远程文案）；Reviewer approve-with-fixes（F1–F8 全部修复）→ 复核 **approve**（残余低风险不阻断：远端重连耗尽 401 提示、view 远端配对专门测试、Electron 错误分类兜底）。
- **门禁（PowerShell 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **37 文件 / 316 用例全过**，**87.39% Stmts / 80.50% Branch / 90.07% Funcs / 87.39% Lines**；build 通过 `main.js` **282,801 B** < 294,912 B（余量 12,111 B，4.1%），version 0.3.2。
- **验证缺口与待办**：真实同 tailnet/双向共享 + 隔离 Obsidian 下 HTTPS/WSS 与 CORS/证书行为未实测（BL-055）；调度预算三档仍待用户确认并启用；PR #82 合并权归用户。

---

## 2026-12-20 — 迭代 6：部署脚本护栏、上手与贡献表面修复（BL-002 / BL-003 / BL-005，提交 `9b85c9e`，PR #82）

- **状态**：已完成并本地提交 `9b85c9e`（+ 记录提交），已推送 `origin/feat/autonomous-dev`（PR #82 更新，未合并）；`src/**` 与 `main.js` 未改动；计划任务仍未启用（用户 2026-12-20 决定不启用外部调度器、不设预算，继续 `/loop`）；真实 Vault 未读写。
- **重大事实修正（社区目录）**：官方 `obsidianmd/obsidian-releases` 的 `community-plugins.json:82483-82489` 已于 2026-12-20T04:21:38Z（镜像提交 `6262d93b10`）列入 `t-three-codian`；目录页 <https://community.obsidian.md/plugins/t-three-codian> HTTP 200，显示 0.3.2、MIT、Desktop only、Obsidian 1.7.2+、Health Excellent / Review Satisfactory；条目注明 “has not been manually reviewed by Obsidian staff”。README 英中同步把“尚未上架”改为已列入目录（Option A Community plugins 推荐 + B BRAT / C Manual / D From source），不声称人工审核或官方认可。应用内 Browse 安装未实测；合并 PR #82 前目录页仍渲染 `main` 旧 README。
- **BL-002 部署/回滚脚本安全护栏**：`scripts/deploy-obsidian.ps1`、`scripts/rollback-obsidian.ps1` 移除默认 Vault 路径，`[string]$VaultPath = ''` + `IsNullOrWhiteSpace` 守卫（在首个 Vault `Join-Path` 之前）；纯 ASCII 注释帮助；`-DryRun` 新增 `WARNING` 与 `Target vault`；rollback `-BackupDir` 空白显式走 `-Latest`/报错；备份/SHA-256/`data.json`/`-MigrateLegacy`/`-Latest` 行为保留。PS 5.1 与 7 各 23/23 隔离临时库校验通过。
- **BL-003 上手文档**：README 英中（各 289 行、26 标题、10 配置行 / 8 排障行、4 个代码块逐字节一致）新增 T3 Code 安装渠道与 Agent 登录、`### Before you start: T3 Code self-check`（5 项 + 10 行带 try/catch PowerShell 片段，PS 5.1/7 实测）、`### First-run checklist`、远程模式只需主机装 T3 与配对先开侧栏说明、`t3 project add <path>`、配置表 `T3 项目 ID`/`T3 服务地址`/`T3 CLI 路径` 准确说明、排障表实际中文报错与新增行、移除 `3425` 示例、账号/Provider 费用披露、插件不安装/更新 T3 Code/Agent/Node.js、独立项目声明、开发命令补 `lint:obsidian`。
- **BL-005 贡献表面**：英文 `CONTRIBUTING.md`（五门禁、准确 CI 附加步骤、分支/提交/TDD/发布规则、欢迎中文提交）；新增 `SECURITY.md`（如实写明本仓库 GitHub 私密漏洞报告未启用、仅联系 `@sido-meet`、上游 `pingdotgg/t3code` 已启用、无邮箱/SLA/赏金）；英文 issue 表单（真实占位符 `1.15.1` / `0.1.18-nightly.20261219.6491` / `0.3.2`、`t3 --version` 提示、`prd-reference` 可选、无 `MVP v0.1`）与 PR 模板（五门禁）；修复 `docs/TESTING.md:11`、`docs/WORKFLOW.md:92` 断链；`CHANGELOG.md [Unreleased]` 同步。
- **测试**：新增 `tests/deploy-script.test.ts`（11 静态 + 7 动态，动态仅 Windows+pwsh，临时 fixture 仓库 + 合成 `main.js`，显式 90s 超时，省略 `-VaultPath` 测试前静态安全前置）与 `tests/onboarding-surface.test.ts`（35 条），共 53 条。
- **独立复核**：20 子 Agent 波次（Wave A 8 审计/研究、Wave B 7 实现/测试、Wave C 5 独立审查/QA/事实核查/链接/UX）。Reviewer 首轮 request-changes（3 阻断：动态测试 5s 超时、CI 缺 `main.js`、ubuntu pwsh 反斜杠路径）→ 修复后 **approve**；QA 首轮 FAIL（同一超时）→ 修复后 **pass-with-gaps**；事实核查 P1–P5 修复后确认；链接/对称复检 PASS；UX must-fix M1–M5 全部修复。
- **门禁（PowerShell 7.6.11 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning（`src/settings-tab.ts:6`）；test:coverage **39 文件 / 369 用例全过**，**87.39% Stmts / 80.48% Branch / 90.07% Funcs / 87.39% Lines**；build + verify-bundle 通过 `main.js` **282,801 B** < 294,912 B（余量 12,111 B / 4.11%），version 0.3.2，0 运行时依赖。
- **下一步**：按用户 2026-12-20 指示，迭代 7 用 `minimax-m3.1-flash` 做实机验证、搭建评测、验证 KV cache 与工具调用（BL-061）；之后 BL-004/BL-006/BL-012/BL-014/BL-051 等。调度预算档位问题关闭（用户选择不启用外部调度器、不设预算）；PR #82 合并权归用户。
---

## 2026-12-20 — 迭代 7：minimax-m3.1-flash 实机评测（BL-061，PR #82）

- **状态**：已完成并本地提交 `d8e0826`（+ 记录提交），推送 `origin/feat/autonomous-dev`（PR #82 更新，未合并）；`src/**`、README、package、manifest 未改动；真实 Vault 未读写；未启用后台调度（用户决定不启用、不设预算）。
- **新增评测脚手架**：零依赖 Node 22 ESM `scripts/eval/t3-eval.mjs`（不进插件包体；`--provider codex --model minimax-cn/MiniMax-M3.1-Flash --scenarios kv-cache,tool-approval --out <json> --timeout-ms --dry-run --self-test --help`）：回环 origin + 协议 2 校验；`t3 auth session issue` 仅 `orchestration:read`+`orchestration:operate`（15m，finally revoke）+ `/api/auth/session` 预检；WS Effect-RPC v2 客户端；`os.tmpdir()` 临时项目 `t3 project add` → 两场景 → `finally` 清理（project remove --force → `/api/projects` 核验 → session revoke → session list 核验 → 临时目录删除；SIGINT/SIGTERM 幂等清理）；`tool-approval` 精确 allowlist（仅规范 `pwsh(.exe) -Command 'echo T3-CODIAN-TOOL-OK'`，CR/LF/复合命令拒绝）+ `approval_request.nativeItemRef` 唯一关联 `command_execution.input`（fail-closed）；脱敏 + 报告 `t3-codian-eval/v1`；离线模式零副作用。
- **真实实跑（3 次，均 `ok=true`、清理 5/5、零残留）**：
  - run-1（`.autonomous-dev/eval/minimax-run-1.json`，主表）：`durationMs=22417`；kv Turn1 `EVAL-TURN-1`（ttft 6111 / total 6213 ms，input 15119 / cached 189 = 1.25%，output 8）→ Turn2 `KV-MARKER-7421`（ttft 2302 / total 2375 ms，input 18411 / cached 18391 = 99.89%，output 9）；tool-approval：审批 observed command/accept 19 ms，命令 `"C:\Program Files\PowerShell\7\pwsh.exe" -Command 'echo T3-CODIAN-TOOL-OK'` completed，reply `T3-CODIAN-TOOL-OK`，ttft 7515 / total 7608 ms，providerTurn input 16870 / cached 16640 = 98.64% / output 11 / used 16881 / max 950000 / tokenUsageEvents 4，turnTokenUsage 聚合 input 33645 / cached 20992 = 62.39% / output 48 / reasoning 0。
  - QA 独立复跑（`minimax-run-qa.json`）：20493 ms；kv Turn1 15052/128=0.85% → Turn2 18344/18324=99.89%；tool accept 23 ms，providerTurn 16872/16775=99.43%，聚合 33647/16903=50.24%。
  - 安全修复后 run-2（`minimax-run-2.json`）：23938 ms；`commandSource=turn-item:nativeItemRef`；accept 18 ms；kv Turn1 15054/128=0.85% → Turn2 18423/15104=81.98%；tool providerTurn 16939/16843=99.43%，聚合 33783/17033=50.42%；清理 5/5。
  - 口径：`ttftSource=stream` 但全部 `streamed=false` → `ttftMs` 为 dispatch→首个非空 `assistant_message` 事件（≈响应到达延迟，非 token 级 TTFT）；`cachedInputTokens` 为提示缓存命中 token（计入 inputTokens），非内部 KV cache 直接测量；`providerTurn.tokenUsage`（最后响应）与 `turnTokenUsage`（整轮累计）分开记录。
- **测试与文档**：新增 `tests/t3-eval.test.ts` 112 条（白名单/关联 fail-closed/脱敏/比率/参数/CLI 离线模式，私有临时目录断言零副作用）；`EVALUATION.md` 第 7 轮章节（含复跑一致性）；研究报告 34–44、46–50；plan `2026-12-20-r7-minimax-eval.md`；BACKLOG 新增 BL-063～BL-069；DECISIONS D-010；LESSONS L-024～L-026。
- **独立复核**：20 子 Agent（Wave A 9 研究/审计 → Wave B 4 实现/文档 → Wave C 7 Reviewer/QA/事实/清理/指标/UX/发布）。Reviewer 首轮 approve-with-fixes（高危：校验前剥离 `cwd` 可绕过；中危：approval 无关联时启发式回退）→ 修复（nativeItemRef 强关联 fail-closed、sessionVerified 计入 ok、waitCode 保留、project UUID 提前记录、动态配额、摘要图例/streamed、help 扩充等）→ 复核 approve-with-fixes（仅文档，已修）；QA 首轮 pass-with-gaps（H1：48 报告含 session UUID）→ 脱敏/重建报告 38/47 → 复核 **pass-with-gaps**（无提交阻断，最终扫描干净）；事实核查/指标复算/清理/UX/发布卫生均关闭阻断。
- **门禁（PowerShell 7.6.11 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 481 用例全过**，**87.39% Stmts / 80.48% Branch / 90.07% Funcs / 87.39% Lines**；build + verify-bundle `main.js` **282,801 B**（< 294,912 B，余量 12,111 B / 4.11%），version 0.3.2，0 运行时依赖；`--self-test` 106 passed。
- **下一步**：BL-066 用量 UI（提示缓存命中率 + 整轮聚合，承接本轮评测）或 BL-004 配置错误横幅「打开设置」（25.33）/ BL-006 Plan 入口（20.00）/ BL-012 标题祖先链（19.00）；BL-056 稳定版协议实测；PR #82 合并权归用户；应用内 Browse 安装与隔离 Obsidian 实测留待后续。

---

## 2026-12-20 — 迭代 8：配置类错误横幅「打开设置」（BL-004，PR #82）

- **状态**：已完成并本地提交（`06c24ab` + 记录提交），推送 `origin/feat/autonomous-dev`（PR #82 更新，未合并）；未启用后台调度；真实 Vault 未读写；版本仍 0.3.2。
- **实现**：`src/ui/sidebar-model.ts` 新增 `StatusBanner.showSettings?` 与导出纯函数 `isConfigurationErrorMessage(message?)`（7 组锚定正则覆盖项目 ID/目录、T3 服务地址/后端模式、远程配对/CLI 缺席、CLI 路径/.cmd 启动器；负向优先排除 `不支持 Orchestrator 协议 v2|版本与运行时文件不匹配`；排除回环运行态与安全/高风险提示）；`resolveStatusBanner` 在 `!ready` 错误、`input.error`、`threadError` 按消息分类、`fallback-cli` 按原始原因分类，`blocksVaultSend` 经显式 `blocksVaultNeedsSettings/blocksVaultRetry` 支持 CLI 重叠 Vault 新会话横幅（显示设置、隐藏无效重试；自动 CLI 降级保留重试+设置）。`src/ui/ObsidianT3CodeView.ts` 在「重试」后创建 `t3c-banner-settings`「打开设置」按钮（`mod-cta`、`aria-label="打开设置：T3-Codian 插件设置"`、`title`、默认隐藏、永不禁用、点击 `openPluginSettings()`、随横幅 `hidden=!banner?.showSettings` 复位；`cliVaultBlock` 传入上述标志）。`styles.css` `.t3c-banner-actions` 换行防护；移除警告/错误色调文字色（仅边框），`.t3c-banner-text` 使用 `--text-normal` 提升浅色对比度。README 英中（L206/L254）与 CHANGELOG `[Unreleased]` 措辞精准化。
- **测试**：`tests/sidebar-model.test.ts` 15→22（分类器真实源码字面量正/负例、拼接错误负向优先、分支语义、reconnecting/显式 CLI flags）；`tests/sidebar-view.test.ts` 47→51（配置错误显示设置主按钮并依次 `app.setting.open()`→`openTabById('t-three-codian')`、非配置隐藏、CLI-only 重叠 Vault 隐藏重试显示设置、通用 RPC Vault 阻断隐藏设置、fallback-CLI 配置原因显示重试+设置；夹具补 `manifest.id`、逐用例注入 `app.setting`）。
- **独立复核**：20 子 Agent（8 审计 51–58 → 3 实现/文档 → 9 复核 60–65 及 Reviewer/UX/无障碍）。Reviewer 首轮 approve-with-fixes（分类器测试缺分支/负例/拼接、README 措辞过宽、组合错误负向优先）→ 全部修复 → 复核 **approve**；QA 首轮 pass-with-gaps → 复核 **pass-with-gaps**（无阻断，214/214 探针）；UX must-fix（主按钮突出、文档收紧、对比度）已处理；无障碍/包体/文档/事实/发布/回归均通过或仅低风险备注。
- **门禁（PowerShell 7.6.11 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 492 用例全过**，**87.51% Stmts / 80.60% Branch / 90.24% Funcs / 87.51% Lines**；build + verify-bundle `main.js` **284,743 B** < 294,912 B（余量 10,169 B / 3.45%）；`styles.css` 54,329 B；version 0.3.2；0 运行时依赖。
- **下一步**：BL-066 用量 UI（提示缓存命中率 + 整轮聚合）/ BL-006 Plan 入口 / BL-012 标题祖先链 / BL-014 错误分类 / BL-072 保存后清理与重检 / BL-070 横幅 live region 无障碍 / BL-071 字段深链；隔离 Obsidian 桌面验证（240px 换行、主题对比度、`openTabById` 聚焦、读屏）为验证缺口；PR #82 合并权归用户。

---

## 2026-12-20 — 迭代 9：用量弹层提示缓存命中率、本轮累计与会话累计（BL-066，提交 `7513101`，PR #82）

- **状态**：已完成并本地提交 `7513101`（+ 记录提交），推送 `origin/feat/autonomous-dev`（PR #82 更新，未合并）；未启用后台调度；真实 Vault 未读写；版本仍 0.3.2。
- **实现**：
  - `src/t3/backend.ts`：新增 `TokenUsageTotals`、`TokenUsageBreakdown`（`latestTurn` 含 `usageStatus?`/`models?`；`session` 含 `turns?`；不解析 `hasSubagents`）；`ContextUsageSnapshot` 增 `usageBreakdown?`，`source` 增 `'contextTransfer'`。
  - `src/t3/protocol-v2.ts`：解析 `providerTurns[].turnTokenUsage`（有限非负数；`usageStatus` 缺失省略、非空串 trim、`''`/非字符串→`'unknown'`；仅状态 `unavailable`/`partial`/未知保留为无数值 `latestTurn`，仅状态 `complete`/缺失/`unknown` 丢弃）；`session` 仅纳入原始状态缺失或 trim `'complete'` 且有数值的轮次，按显示中的 provider thread 过滤（active 有对应 turn 用 active，否则用回退选中 turn 的 `providerThreadId`），之后按非空 id 去重（后写覆盖）；仅 `providerTurn` 分支附加 `usageBreakdown`；`contextTransfers` 回退标 `'contextTransfer'`；`provider-turn.updated` 缺省 payload 保留既有 `tokenUsage`/`turnTokenUsage`；`updatedAt` 并列时数组后者胜。
  - `src/ui/sidebar-model.ts`：`formatContextUsage` 顶层 `输入 X（提示缓存 Y）`、`输出 O（思考 R）`；新增 `提示缓存命中率 Z%（[最近一次响应 ]C / I 输入 tokens）`（范围词仅 `source === 'providerTurn'`，`input>0` 且 `0≤cached≤input`）；`本轮累计：输入 X（提示缓存 Y[，命中率 Z%]） · 输出 O（思考 R）`（`complete`/缺失；reasoning 仅 >0）、`本轮累计（部分上报）：…` / `本轮累计（未知状态）：…`（无内联命中率，无可显示数值则省略行）、`本轮累计：未上报`（`unavailable` 恒显示）；`会话累计 N 轮：…`（1 轮且最新轮为 `complete`/缺失且数值相同则隐藏）；仪表 `shortLabel`/`percent` 不变。README 英中 L184 与 CHANGELOG `[Unreleased]` 同步。
- **测试**：`tests/protocol-v2.test.ts` 15→29（时间戳并列、active 线程切换、仅 session、仅状态 `unavailable`/`partial`、原始状态资格、`' complete '`、跨线程重复 id、reducer 保留）；`tests/sidebar-model.test.ts` 22→27（命中率/范围词、本轮四态、会话行/首轮去重、无数值省略、`usageStatus: ''`）；全套 40 文件 / 511 用例。
- **独立复核**：20 子 Agent（8 审计 66–73 → 3 实现/文档 → 9 复核 74–80 及 Reviewer/UX/无障碍）。Reviewer 首轮 **request-changes**（High：仅状态非 complete 轮被丢弃、`unavailable` 与数字同行矛盾；Medium：fallback session 跨 provider thread；Low：`hasSubagents` 死字段、transfer 误标范围词、原始状态资格/文案）→ 两轮修复 → 复核 **approve**；QA 首轮 pass-with-gaps → 复核 **pass-with-gaps**（无阻断，6 项变异检查均被捕获）；事实核查终稿 **PASS**；格式/包体/文档/发布/回归复核完成。
- **门禁（PowerShell 7.6.11 实跑，串行）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 511 用例全过**，**87.71% Stmts / 81.12% Branch / 90.45% Funcs / 87.71% Lines**；build + verify-bundle `main.js` **288,117 B** < 294,912 B（余量 **6,795 B / 2.30%**）；`styles.css` 54,329 B 未变；version 0.3.2；0 运行时依赖。
- **下一步**：BL-013 包体软预警/esbuild metafile（15.20，紧迫）/ BL-012 标题祖先链（19.00）/ BL-014 错误分类（18.00）/ BL-007 净化边界（18.00）/ BL-056 稳定版协议实测（14.40）/ BL-070 横幅 live region / BL-072 保存后清理与重检 / BL-073 用量口径收尾；隔离 Obsidian 桌面实测（用量弹层窄栏换行、主题、读屏）为验证缺口；PR #82 合并权归用户。

---

## 2026-12-21 — 迭代 10：插入回复/历史回复写笔记前的 Markdown 净化边界（BL-007 / SEC-1，PR #82）

- **状态**：已完成并本地提交（产品提交 + 记录提交），推送 `origin/feat/autonomous-dev`（PR #82 更新，未合并）；未启用后台调度；真实 Vault 未读写；版本仍 0.3.2。
- **问题**：回复与历史回复此前**原样** `editor.replaceRange` 写入用户的笔记，绕过 `markdown.ts` 的全部净化——模型产出的 `![[嵌入]]`、远程图片、Templater `<% %>`、Dataview 行内 JS 会原样进入笔记。渲染层净化对已落盘的笔记无效（竞品五家均只做渲染层，写入时原样落盘）。
- **实现**：
  - `src/ui/markdown.ts`：共享净化内核重构为 `sanitizeCore(raw, insertion, state)`；新增插入专用 API `sanitizeMarkdownForInsertion(raw): { text, neutralizedCount, inertFallback }`。插入专属规则：`<%`→`&lt;%`、行内代码以 `$=`/`=` 开头则反斜杠转义、正文 `%%`→`% %`、危险数学命令→`(blocked math)`、首行 `---`→`\---`、未闭合围栏自动补闭合、>40,000 字符拒绝写入（`inertFallback:true`，绝不返回原文）。
  - `src/ui/ObsidianT3CodeView.ts`：历史回复面板与整条回复两条插入路径接入净化；发生中性化时 Notice 报告处数；超长拒绝写入并提示复制后分段插入（不调用 `replaceRange`）；既有撤销（Ctrl/Cmd+Z）与 `aria-label`/`title`/CSS 不变。
  - README 英中 L48/L49/L195/L199/L234/L238 同号改写；CHANGELOG `[Unreleased]` 新增 1 条 `### Fixed`；计划 `docs/superpowers/plans/2026-12-20-r10-insert-reply-sanitization.md` 固定最终契约并追加协调者复核修订。
- **协调者复核修复（报告 95）**：**F1** 围栏内容改用「代码模式」（只转义真正会激活的标签、不折叠 `%%`），修复本轮一度引入的代码损坏（`if (i<j)` → `if (i&lt;j)`、`Array<string>` → `Array&lt;string>`）；**F2** `isContainerPrefix()` 把 ≥4 空格/Tab 的深缩进按容器处理，修复「4 空格缩进围栏不是 CommonMark 围栏」导致的 `![[嵌入]]` 绕过。
- **测试**：`tests/markdown.test.ts` 6→20（良性逐字节不变与幂等、嵌入/图片/危险链接与计数、引用定义与脚注、货币 `$`、容器围栏、深缩进、`<%`/`%%`/Dataview 行内/危险数学/首行 `---`/未闭合围栏、40,000 与 40,001 边界、性能）；`tests/sidebar-view.test.ts` 51→59（历史回复点击/Enter 插入、整条回复插入、超长拒绝、良性回归、目标切换守卫仍生效）；全套 40 文件 / 533 用例。
- **独立复核**：20 子 Agent（Wave A 8 审计 81–88 → Wave B 2 实现 → Wave C 9 复核）。**Wave C 中 8 个因 OpenCode Go 周用量上限（HTTP 429）中断、无结论**，仅 `r10-release-checker` 给出 **GO**；协调者以 **44 条攻击面探针 + 9 个变异体**做替代性独立验证（变异体 9/9 全部可观测 → 9 条防御均为承重墙），发现并修复 F1/F2。**验证缺口**：无独立 Reviewer/QA 结论（自审偏差风险）、未做隔离 Obsidian 真实渲染器实测（BL-079）。
- **门禁（PowerShell 7.6.11 实跑）**：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **40 文件 / 533 用例全过**，**87.99% Stmts / 81.63% Branch / 90.66% Funcs / 87.99% Lines**（`markdown.ts` 100/94.86/100/100）；build + verify-bundle `main.js` **291,607 B** < 294,912 B（余量 **3,305 B / 1.12%**）；`styles.css` 54,329 B 未变；version 0.3.2；0 运行时依赖。
- **下一步**：先补一次真正的独立 Reviewer/QA（配额恢复后第一件事），再 **BL-013 包体软预警/esbuild metafile**（余量已到 1.12%，最紧迫），随后 BL-075（插入时光标上下文守卫，P1）/ BL-076（`t3c-edit` 提案净化）/ BL-077（剪贴板复制出口净化）/ BL-012 标题祖先链 / BL-014 错误分类 / BL-056 稳定版协议实测；PR #82 合并权归用户。

---

## 2026-12-21 — 第 10 轮独立安全审阅闭环与 `0.4.0` 发布准备（分支 `chore/release-0.4.0`）

- **状态**：已将本地 `main` 从旧历史树（`1254dd7`）对齐到 `origin/main`（`56c5d79`，PR #82 合并基线），清理冲突分支 `chore/release-0.4.0-fix`，并从 `origin/main` 切出干净分支 `chore/release-0.4.0` 完成独立安全审阅修复与 `0.4.0` 发布准备；**尚未推送远端、未创建 PR、未打 tag/发 Release**，正式 Obsidian Vault 未触碰。
- **独立安全审阅（只读子 Agent `f7e71709-c807-4af2-94a0-39fcbc5d34a4`）与 TDD 修复**：
  - 针对第 10 轮提交（`c347855` / `a07c9f6`）发现并按先红后绿修复 5 处净化边界问题（[src/ui/markdown.ts](../src/ui/markdown.ts)、[tests/markdown.test.ts](../tests/markdown.test.ts)）：
    1. **Critical**：反斜杠转义反引号（`` \` ``）未检查 `!isEscaped`，误开行内代码跨度绕过渲染与插入净化。
    2. **Critical**：行内代码跨度与 `$$...$$` 跨空行/段落边界扫描（及未检查 `\$$` 转义），绕过渲染与插入净化。
    3. **High**：容器/缩进围栏丢掉容器前缀后仍停留在 `code = true` 模式，导致 `<a>`/`<details>`/`%%` 逃逸到顶层正文；新增 `keepsContainer()` 退回完整正文净化。
    4. **Medium**：多行引用链接定义（`[a\nb]: obsidian://...`）绕过单行正则检查。
    5. **Low**：顶层代码围栏被带容器前缀的反引号（如 `> ``` `）提前关闭导致后续代码误改写。
- **`0.4.0` 发布准备**：
  - 同步升级 [manifest.json](../manifest.json)、[package.json](../package.json)、[package-lock.json](../package-lock.json) 至 `0.4.0`。
  - [versions.json](../versions.json) 新增 `"0.4.0": "1.7.2"`。
  - [CHANGELOG.md](../CHANGELOG.md) 将 `[Unreleased]` 归档为 `## [0.4.0] - 2026-12-21` 并保留空 `## [Unreleased]`。
  - 同步 [.github/ISSUE_TEMPLATE/bug_report.yml](../.github/ISSUE_TEMPLATE/bug_report.yml) 插件版本 placeholder 与 [SECURITY.md](../SECURITY.md) 支持版本表至 `0.4.0`，并更新 [tests/onboarding-surface.test.ts](../tests/onboarding-surface.test.ts) 对 `0.4.0` 章节的校验。
- **全量门禁与发布脚本实测（全部在最后一次代码编辑后实跑通过）**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`（`eslint . --max-warnings=0`）：退出码 `0`
  - `npm run lint:obsidian`：`0` errors / `1` 既有 warning（`src/settings-tab.ts:6`）
  - `npm run build` + `node scripts/verify-bundle.mjs 0.4.0`：`main.js` **`292,553` B**（`< 294,912` B，余量 `2,359` B，version `0.4.0`）
  - `node scripts/release-notes.mjs 0.4.0`：成功提取 `[0.4.0]` 发布说明
  - `npm run test:coverage`：**`40` 个测试文件 / `534` 条测试全过**（`88.00%` Stmts / `81.65%` Branch / `90.67%` Funcs / `88.00%` Lines；`markdown.ts` `98.73%` Stmts / `93.49%` Branch / `100%` Funcs）
- **待用户授权与执行**：确认是否推送 `chore/release-0.4.0` 并创建 Pull Request；PR 合并入 `main` 后，由用户独占执行打 `0.4.0` tag 触发 `.github/workflows/release.yml` 发布。

---

## 2026-12-21 — 回归 Obsidian 原生知识库绑定与自由权限选择（分支 `refactor/vault-native-binding`）

- **状态**：已完成实现与全量本地验证（分支 `refactor/vault-native-binding`，尚未提交/推送/合并）。
- **设计变更（已与用户确认）**：
  - **固定绑定当前 Vault**：移除设置模型与设置页中的 `T3 项目目录`（`projectPath`）和 `T3 项目 ID`（`projectId`）切换项，插件始终绑定当前打开的 Obsidian Vault 目录（老配置文件中的遗留字段反序列化时静默忽略）。
  - **解除“知识库锁定”，恢复自由权限切换**：移除设置页中的「允许在知识库目录使用非『需要审批』权限（高风险）」开关（`allowVaultNonApproval`），移除侧栏 `⚠ 与 Vault 重叠` 提示条、首次发送重叠确认弹窗、权限弹层「知识库锁定」横幅与禁用态，以及后端的 Vault 重叠权限拦截。新会话仍默认选中「需要审批（`approval-required`）」，用户可在运行权限弹层自由切换「需要审批 / 自动接受编辑 / 自动 / 完全访问」。
  - **保留安全边界**：`VaultSafetyGuard.assertInsideVault()`（防止符号链接/junction 或相对路径逃逸修改 Vault 之外的文件）继续保留并受测。
- **修改范围**：[src/settings.ts](../src/settings.ts)、[src/settings-tab.ts](../src/settings-tab.ts)、[src/main.ts](../src/main.ts)、[src/t3/vault-guard.ts](../src/t3/vault-guard.ts)、[src/t3/backend-manager.ts](../src/t3/backend-manager.ts)、[src/ui/sidebar-model.ts](../src/ui/sidebar-model.ts)、[src/ui/session-snapshot.ts](../src/ui/session-snapshot.ts)、[src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)、[styles.css](../styles.css) 及对应单元测试。
- **验证结果**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`：`0` errors / `0` warnings
  - `npm run lint:obsidian`：`0` errors / `1` 既有 warning
  - `npm test`：**`40` 个测试文件 / `528` 条测试全过**
  - `npm run build`：`main.js` **`280,132` B**（`< 294,912` B，较改前缩减 ~12.4 KB，bundle 校验通过）

---

## 2026-12-21 — 自定义插件图标与品牌彩色 Agent 图标（分支 `feat/custom-plugin-and-agent-icons`）

- **状态**：已完成实现、独立只读 Code Review 修复与全量本地验证（分支 `feat/custom-plugin-and-agent-icons`，尚未提交/推送/合并）。
- **核心改动**：
  - **T3-Codian 自定义插件图标（方案 B：几何 `T3` + 星芒）**：新增 [src/ui/icons.ts](../src/ui/icons.ts)，通过 Obsidian `addIcon('t3-codian', ...)` 注册单色 `currentColor` 矢量图标，同步接入左侧 Ribbon 栏（[src/main.ts](../src/main.ts)）、侧栏标签页 `getIcon()` 与欢迎页（[src/ui/ObsidianT3CodeView.ts](../src/ui/ObsidianT3CodeView.ts)）。
  - **品牌彩色 Agent 图标（对齐 T3 Code）**：为左侧 Agent 实例栏与底部当前模型按钮接入 Codex / OpenAI（随主题单色六瓣结）、Claude（Anthropic 暖橙星芒 `#D97757`）、Antigravity（四色渐变弧标）、Gemini（蓝紫渐变四角星）及自定义 Provider 首字母徽章（纯安全 SVG DOM 构建，无 `innerHTML`，每次渲染生成独立渐变 ID 防冲突）；中间模型列表行按用户偏好保持简洁无图标。
  - **工程与测试**：[src/ui/sidebar-model.ts](../src/ui/sidebar-model.ts) 将 `ProviderDescriptor.driver` 透传到 `AgentCatalogGroup`；[eslint.config.mjs](../eslint.config.mjs) 与 [eslint.obsidian.config.mjs](../eslint.obsidian.config.mjs) 忽略本地 `test-vault` 目录；新增 [tests/icons.test.ts](../tests/icons.test.ts) 并扩展 [tests/smoke.test.ts](../tests/smoke.test.ts)。
- **独立审查修复**：按只读审查 Agent 建议修复 `driver` 优先于 `provider` 的品牌匹配顺序、未选模型时保持中性图标（避免误显 `A` 徽章）、纯符号显示名回退与单测覆盖补齐。
- **验证结果**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`：`0` errors / `0` warnings
  - `npm run lint:obsidian`：`0` errors / `1` 既有 warning
  - `npm test`：**`41` 个测试文件 / `531` 条测试全过**
  - `npm run build`：`main.js` **`285,035` B**（`< 294,912` B，bundle 校验通过）
---

## 2026-12-22 — 精简输入框：无刻度渐变半圆与路径优先的笔记引用（分支 `feat/61-compact-composer`）

- **状态**：已完成实现、全量门禁与隔离 Obsidian 真机实测（未推送、未合并）。
- **设计变更（用户确认的交互原型）**：
  - **移除常驻噪音**：删除常驻上下文面板、「当前 / 全局默认」标签、字数进度条、「未绑定笔记会话」、「固定 / 跟随」常驻按钮，以及与右下角权限入口重复的「⚠ 与 Vault 重叠」提示。高级上下文操作收纳进用量弹层的「管理本轮引用」折叠区。
  - **路径优先的笔记引用**：默认只发送当前笔记的相对路径；有选区时附带选中文字与行号；`@` 引用只发送对应路径。整篇正文交由 Agent 按需读取，不再每轮重复灌入正文。
  - **文件名即状态**：底部笔记行显示文件名，默认附带；单击切换为删除线 + 淡化（`aria-pressed=false`）并停止发送该笔记；右键菜单提供「固定到此对话 / 取消固定」；选区以独立 `L2–3 ×` 芯片呈现，可单独移除且仍保留路径。
  - **唯一的上下文入口**：右下角 26×16 半圆仪表盘（3px 弧线、无刻度、无数字，沿弧线连续渐变 青绿 → 蓝 → 黄 → 橙 → 红）。悬停显示精确用量，点击展开「上下文与账号额度」弹层。
  - **唯一的权限入口**：只保留右下角既有权限按钮。
  - **模型按钮**：只显示品牌图标 + 模型名，完整来源保留在 tooltip，避免重复前缀。
- **实测发现的缺陷与修复**：半圆仪表盘的渐变填充只在 `requestAnimationFrame` 回调中绘制，窗口被遮挡或失焦时浏览器不派发动画帧，仪表盘会永远停留在灰色空弧。修复为：已知用量立即绘制，动画路径额外挂 260ms 兜底定时器，帧未送达时直接落到目标读数。新增 [tests/usage-gauge.test.ts](../tests/usage-gauge.test.ts)（3 条用例）覆盖即时绘制、无帧兜底与逐帧动画。
- **验证结果**：
  - `npm run typecheck`：退出码 `0`
  - `npm run lint`：`0` errors / `0` warnings
  - `npm run lint:obsidian`：`0` errors / `1` 既有 warning（`src/settings-tab.ts:6`）
  - `npm test`：**`42` 个测试文件 / `535` 条测试全过**
  - `npm run build`：`main.js` **`282,728` B**（`< 294,912` B，bundle 校验通过）
  - 隔离 Obsidian 1.15.1 + agent-browser 实测（仅使用临时 Vault 与独立 profile，未接触真实知识库）：渐变半圆像素采样 `0%` rgb(52,211,153) → `45%` rgb(83,176,236) → `76%` rgb(251,171,46)，`90%` 之后仍为灰色轨道；笔记行删除线切换后 Context Pack 为空；选中 2 个字符只发送 `selection`（2 字）；移除选区后保留 `path-only` 引用；权限入口数量为 1。
---

## 2026-12-22 — 0.4.1 发布准备（分支 `chore/release-0.4.1`）

- **状态**：PR #87 合并（`62eaebd`）后从 `origin/main` 切出，已完成版本号、CHANGELOG 与文档同步；**尚未打 tag、未发布 Release**（按 AGENTS.md §12，打 tag 与发 Release 由用户独占执行）。
- **本次发布涵盖**：自 `0.4.0` 以来的三个 PR —— #85 Vault 原生绑定与自由权限切换、#86 自定义插件图标与品牌彩色 Agent 图标、#87 精简输入框与路径优先的笔记引用。
- **版本同步**：`package.json`、`package-lock.json`、`manifest.json` 升到 `0.4.1`；`versions.json` 增加 `"0.4.1": "1.7.2"`；`SECURITY.md` 支持版本表改为「`0.4.1` 为最新受支持版本」；Issue 模板的版本占位符同步为 `0.4.1`。
- **CHANGELOG**：新增 `## [0.4.1] - 2026-12-22` 小节（Added / Changed / Fixed），如实记录 Vault 重叠拦截的移除、路径优先引用的语义变化，以及仪表盘在窗口失焦时只显示灰色空弧的修复；并新增 `tests/onboarding-surface.test.ts` 用例锁定该小节。
- **发布链自检**：`npm run build` → `node scripts/verify-bundle.mjs 0.4.1` 通过（`main.js` **`282,728` B**，版本 `0.4.1`）；`node scripts/release-notes.mjs 0.4.1` 成功提取 **`3,205` B** 非空发布正文。
- **待用户执行**：合并本 PR 后，在 `main` 上打 `0.4.1` tag 并推送，触发 `.github/workflows/release.yml`；community.obsidian.md 目录会在新 Release 出现后自动重新扫描。

---

## 2026-12-22 — 仓库分支/工作树清理与 secret-scan 门禁重基（分支 `fix/secret-exposure-hardening`）

- **状态**：分支清理已完成；secret-scan 门禁已重基到 `origin/main` 并通过全量门禁，**PR #67 已由用户合并（`62d8218`，2026-12-22，3 个 CI 检查全绿）**；合并后其本地/远程分支与专用 worktree 均已删除。
- **分支与工作树清理**：
  - 本地删除 14 个已合并分支（`chore/community-plugin-submission`、`chore/release-0.3.0`、`chore/release-0.4.0`、`chore/release-0.4.1`、`docs/readme-refresh`、`docs/status-0.2.1-release`、`feat/61-compact-composer`、`feat/autonomous-dev`、`feat/custom-plugin-and-agent-icons`、`feat/ui-interaction-ux`、`feat/vault-permission-choice`、`fix/ci-worktree-gitlink-and-lark-export`、`fix/issues-50-63-knowledge-workspace-stability`、`fix/ui-audit-issues`）。
  - 移除 3 个陈旧 worktree（`.claude/worktrees/docs-readme-refresh`、两个 `.t3/worktrees/T3-Codian/*`），均无未提交改动；`fix/secret-exposure-hardening` 的 worktree 重建于 `C:/Users/Administrator/.t3/worktrees/T3-Codian/sec-secret-hygiene`。
  - 远程（用户授权 push）删除 20 个已合并分支；PR #67 合并后再删除 `fix/secret-exposure-hardening`，PR #83 关闭后删除 `docs/autonomous-dev/post-merge-truth-correction` —— **远程与本地现在都只剩 `main`**。
  - 判定依据：逐分支树差异（`git diff --name-status main <branch>`）确认「分支独有文件」只剩 `.claude/worktrees/...` 残留 gitlink 与 `t.manifest.json`/`t.ndjson` 临时产物；因 2026-12-19 的历史改写，提交哈希与 patch-id 已不可用于判断合并状态。
- **secret-scan 门禁重基（原 PR #67，基点为改写前的 `68060bf`，GitHub 判定 CONFLICTING）**：
  - 新增 [scripts/secret-scan.mjs](../scripts/secret-scan.mjs)、[scripts/secretScanPolicy.mjs](../scripts/secretScanPolicy.mjs)、[.secret-scan-baseline.json](../.secret-scan-baseline.json)、[tests/secret-scan.test.ts](../tests/secret-scan.test.ts)；`package.json` 新增 `scan:secrets` / `scan:secrets:baseline`；CI 新增 `secret-scan` job（`fetch-depth: 0`）。
  - **扫描范围修正**：历史扫描由 `git rev-list --objects --all` 改为只扫已发布引用（`refs/heads`、`refs/remotes`、`refs/tags`）。原因：本地 `refs/t3/orchestration-v2/checkpoints/*` 运行时快照会把改写前的旧提交重新挂回对象库，使本地扫描把「不在远端历史中的旧 blob」误判为违规，与 CI 判定不一致。
  - **规则修正**：`local-absolute-path` 增加 `validate`，用户段已脱敏（`C:\Users\…\`、`C:\Users\***\`）的字面量不再视为泄露；研究文档 47/50 中的合成示例同步改为 `<user-home>\`。
  - 本地扫描：14 条阻断 → **0 条阻断**（58 finding / 52 warning，warning 不阻断）。
- **门禁（worktree 内实跑）**：`npm run typecheck` 0；`npm run lint` 0 errors / 0 warnings；`npm run lint:obsidian` 0 errors / 1 既有 warning（`src/settings-tab.ts:6`）；`npm run test` **43 个测试文件 / 554 条测试全过**；`npm run build` `main.js` **282,728** 字节（`< 294,912`，bundle 校验通过，版本 `0.4.1`）；`node scripts/secret-scan.mjs --worktree --history` **0 violation**。
- **残留（未擅自处理）**：本地对象库仍保留改写前的 `t.manifest.json`（含已轮换失效的旧 `base_token`）与本机绝对路径 blob，**仅**由 T3 Code 运行时快照引用持有，已发布历史扫描为 0 命中；彻底清除需删除这些运行时引用后再 `git gc --prune=now`，属会影响工具状态的操作。本地 tag `0.2.0`/`0.2.1` 已 `git fetch --tags --force` 与远端对齐。
- **文档同步**：`docs/autonomous-dev/STATE.md`、`docs/autonomous-dev/BACKLOG.md`、`docs/autonomous-dev/journal/2026-12-22.md` 记录本轮事实（PR #82 已合并、PR #83 关闭并删除、PR #67 重基待合并）。

## 2026-12-29 — Runtime version diagnostics for RPC failures (UX-005)

- **状态**　已完成实现、聚焦红绿测试、完整门禁和隔离 Obsidian 真机验证。工作仍在 `feat/context-injection-eval-round-1`，未提交、未推送、未创建 PR、未合并、未发布。
- **根因**　`discoverLocalServer()` 已解析 `serverVersion` 与 Orchestration Protocol v2，但 `RpcBackend.getConnectionIdentity()` 和 `T3StoreState` 丢弃了版本信息。断线横幅只能显示 transport 终态，用户无法区分 T3 Code runtime 版本、插件版本和 RPC 连接状态。
- **修复**　连接身份和 store 保存 `serverVersion` / `orchestrationProtocolVersion`。能力边界面板显示 `T3 Code runtime · 协议 · 插件版本`，没有活动连接时显示 `T3 Code 未连接 · 协议未知`。重连期间保留当前连接诊断，断开后清空，避免把旧版本误报为在线。
- **测试**　先运行红测，确认 `rpc-backend.test.ts`、`store.test.ts` 与 `sidebar-view.test.ts` 失败。实现后聚焦测试 `3` 个文件、`3` 个目标用例全部通过。
- **本机事实**　当前 `server-runtime.json` 与 `t3 --version` 都是 `0.1.19-nightly.20261228.6952`。插件工作树和隔离 Vault 版本都是 `0.4.1`。官方发布页已出现 `0.1.19-nightly.20261229.6965`，所以本机 T3 Code runtime 不是最新 nightly，插件版本是另一条独立检查链路。
- **后续**　继续检查笔记 revision、历史线程 Context Pack 重复注入和真实 transport drop，并向 100 个独立问题推进。
