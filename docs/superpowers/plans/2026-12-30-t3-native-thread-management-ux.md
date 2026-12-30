# T3 原生线程管理交互实施计划

**目标**　研究和写作时，在 Obsidian 内整理 T3 线程。用户能在任一会话列表操作目标线程，继续在当前标签编辑草稿。

**设计依据**　[ADR-0013](../../adr/0013-t3-native-thread-management.md) 与 [协议核对](../../autonomous-dev/research/2026-12-30/t3-thread-command-compatibility.md)。使用 Obsidian 原生 Menu、TypeScript、Orchestration v2、Vitest 和现有 esbuild 工具链。

## 交互取舍

| 用户任务 | T3 Code 的行为 | T3-Codian 设计 |
| --- | --- | --- |
| 边写边整理其他会话 | 线程行右键操作，无须先导航 | 历史弹层、宽屏列表共用右键、键盘和更多按钮。保留草稿、当前笔记、选区和审批目标 |
| 持续关注专题 | Pin / Unpin | 沿用置顶分组，收件箱模式显示置顶标识 |
| 等资料后再看 | Snooze / Wake | 菜单明确延后时长，显示唤醒时间，允许提前唤醒。由 T3 维护到期状态 |
| 研究已结束 | Settle / Un-settle | 使用已有“已完成”语义，提供“重新打开”。与停止模型运行、关闭本地标签分别处理 |
| 留待复查 | Mark unread | 使用完成时间和访问水位，列表能看到未读，也能标回已读 |
| 把会话带回笔记 | Rename / Copy | 优先支持手动重命名、复制会话 ID 和可验证的 T3 引用。复制不直接写笔记 |
| 组织和清理 | Organize / Archive / Delete | 标签优先复用知识会话绑定，单独评估手动标签。归档与恢复成对交付，删除须有确认与失败处理 |
| 改变执行环境 | 项目、工作树、交接、弹窗 | 本地自动匹配 Vault，远程已有独立配对与项目选择流程。线程菜单只管理当前项目中的会话 |

## 验收与实施顺序

1. **身份和协议**　先在 `tests/rpc-backend.test.ts`、`tests/protocol-v2.test.ts` 复现未解析项目、旧菜单、传输替换、新建会话先打标签、缺失能力和已完成轮次问题。再改 `src/t3/{cli,protocol-v2,backend,backend-manager,rpc-backend}.ts`。从 shell 取得 `latestRunId`，完成时携带 `expectedLatestRunId`。身份失效的菜单产生 0 条写命令。成功回执与投影分开验证，重复操作只发一次。既有新建线程标签同步可先于首个 shell 到达。
2. **菜单与反馈**　在 `tests/thread-menu-model.test.ts` 固定能力、运行、审批、归档、旧字段和待同步矩阵。在 `tests/sidebar-view.test.ts` 分别操作两个列表，覆盖每项派发、失败、重试、草稿保留和旧菜单。再实现 `src/ui/thread-menu-model.ts`、`src/ui/ObsidianT3CodeView.ts` 和 `styles.css`。使用服务端投影，管理动作产生 0 条模型消息。
3. **包体预算**　初版只剩 8 B 余量。在 `tests/verify-bundle.test.ts` 先验证同名、外部、动态、公开、宿主和协议键保护，再在 `scripts/private-view-properties.mjs`、`esbuild.config.mjs` 扩展现有生产构建的私有成员白名单。硬门禁仍为 `main.js < 294912 B`，新增运行时依赖为 0。
4. **真机验收**　运行 `npm run typecheck`、两种 lint、全量 Vitest 与 coverage、密钥扫描、生产构建、独立 bundle 校验和 `git diff --check`。在测试 Vault 比对部署产物 SHA-256，重新加载插件，实测历史与宽屏、键盘、按状态切换的动作和反向操作。失败路径用受控拒绝或断连测试，记录实际覆盖的入口。
5. **审查与交接**　复核项目身份、访问水位、运行切换、命令重入、包体压缩和旧服务兼容性。更新 [状态](../../STATUS.md)、[路线图](../../ROADMAP.md) 与协议核对，区分真机观察和自动化断言。

## 后续迭代

- **P1**　增加可选唤醒预设、按标签检索、手动标签与绑定标签冲突处理。归档列表须可搜索、恢复并返回原线程。模型重拟标题要展示成本、进行中和失败状态，避免覆盖刚输入的标题。
- **P2**　依据使用数据评估单 Vault 线程组、批量管理、排序与限时撤销。只有能解释知识工作收益且能验证状态恢复的入口才进入菜单。
- **回退**　按运行时能力关闭对应动作，保留读取与导航。若生产私有名处理出现兼容性问题，整体回退该批构建和功能改动，重新验证部署产物。
