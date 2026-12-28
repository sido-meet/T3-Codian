# UX-006 Composer 发送与核对状态反馈实施计划

> 目标是让发送按钮、输入框和待确认横幅在同一时刻表达一致状态，不改变 RPC、幂等写入或重试流程。

## 复现证据

在隔离的 Obsidian 1.16.2 离线测试库中，用 agent-browser 对同一份空白草稿投影七种状态，只刷新控件，不发送真实 RPC。

- sending：输入框只读，发送按钮禁用，但标题和无障碍名称仍为“发送消息”。
- uncertain：横幅说明等待核对，发送按钮仍显示“发送”。
- verifying：横幅继续显示“请点重试”，但重试按钮已禁用。
- loading 与 busy：发送按钮仍没有说明阻断原因或忙碌标识。

## 范围与验收标准

- 发送中、待确认、核对中、连接中和可发送状态都有明确的可见文本、title、无障碍名称。
- 核对进行中显示进度，不显示可点击的“重试”动作。
- 发送中保留现有 Stop 行为和草稿只读保护。
- 待确认仍保留草稿和幂等核对入口，不改变 retryFromBanner 或 RPC 数据。
- 连接、项目、上下文超限和上下文不可用的阻断原因继续优先。
- 覆盖侧栏视图和 resolveStatusBanner 回归测试，先写失败测试。
- 在隔离 Obsidian 进程中复测七种状态，不接触真实 Vault。

## 实施步骤

- [x] 更新路线图和 docs/STATUS.md，记录 UX-006 实机复现与验收标准。
- [x] 在 tests/sidebar-model.test.ts 与 tests/sidebar-view.test.ts 增加发送中、待确认、核对中、读取和运行状态红测。
- [x] 在 src/ui/sidebar-model.ts 增加核对中 banner 状态，并保留状态优先级。
- [x] 在 src/ui/ObsidianT3CodeView.ts 统一发送按钮与重试按钮的文本、aria-label、title 和 aria-busy。
- [x] 在隔离 Obsidian 进程复测全部状态，确认切换标签不会残留旧状态。
- [x] 运行侧栏回归、lint、typecheck、全量测试、覆盖率、build、Obsidian lint、secret scan、audit 和 diff check。
- [x] 完成独立只读复审。复审发现发送按钮的 `aria-label` 未复用连接、项目和上下文阻断原因，已补充红测并让 `aria-label` 与 `title` 共享同一优先级。修复后复审结论为 Go，完整门禁通过，已具备提交和创建 stacked PR 条件。合并由维护者操作。
