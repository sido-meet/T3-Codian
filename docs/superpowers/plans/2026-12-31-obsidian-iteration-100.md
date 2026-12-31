# Obsidian 日常使用第二轮迭代实施计划

目标是在 `feat/iteration-100-obsidian-ux`（基线 `b6a960f`）上，复现并关闭 100 个新问题。以 [核心原则](../../CORE_PRINCIPLES.md)、[产品需求](../../PRD.md) 和上一轮[问题表](../../ux-audit/context-injection-issue-ledger.md)为核对依据。保留单 Vault、原生 Obsidian DOM、RPC v2 和现有持久化兼容性。

## 验收和计数

从用户任务出发。写作时需要引用正确的段落，研究时需要找回对应的会话，长对话需要随时干预并保留输入，采纳回复需要看清目标并能恢复。每项需要真实可达的需求、可复现的用户操作、错误结果、修复和可重跑的失败再通过用例。同一缺陷的重复参数、纯内部重构、孤立的异常输入、文案、测试数量、包体变化和上一轮已修复项均排除。按实际通过的回归证据分配 R2 编号。跨模块症状在集成时去重，候选不足时继续探索。桌面实测、受控协议夹具与模型结果分别标明来源。

## 实施顺序

- [x] 确认测试 Vault 路径和构建哈希。用 agent-browser 走查输入法、引用、光标、宽窄布局、右键、选区、复制与重载。记录可重放的失败操作。
- [x] 对每项先在对应 Vitest 套件复现，确认期望和实际差异，再改动下表的责任模块并重跑。各模块可并行，同一文件由一处维护。
- [x] 将修复交叉验证到正常入口。用 esbuild metafile 查看增量，优先复用实现，保持主包小于 294,912 B、零运行时依赖。使用相同的安装脚本核对插件三件套。
- [x] 将已证实的修复和用例写入 [第二轮台账](../../ux-audit/obsidian-iteration-2.md)，更新 STATUS 和 ROADMAP。运行 lint、typecheck、全量测试、生产构建、专项 lint、覆盖率、包体复核、密钥扫描及差异检查。独立审查复核意见后再次跑受影响的验证。

| 入口 | 责任文件及测试 | 可观测验收条件 |
| --- | --- | --- |
| 编辑、建笔记、Properties | src/editing，tests/editing.test.ts | 预览与实际改动一致，锚点唯一，过期审批零写入 |
| @ 与 Related | src/context/obsidian-index.ts、retrieval.ts 及同名测试 | Obsidian metadata、链接、路径和排序指向正确笔记，排除项不回流 |
| Context Pack | src/context/context-pack.ts 及同名测试 | 来源、预算、预览和历史消息可核对，正文与提问可往返 |
| 会话与绑定恢复 | src/ui/session-state.ts、session-snapshot.ts、src/sessions 及同名测试 | 标签切换、重载和绑定迁移保留用户输入，按线程隔离 |
| 运行投影 | src/t3/protocol-v2.ts、store.ts、transcript.ts 及同名测试 | 乱序或增量更新不能复活旧运行，消息、审批和用量可追溯 |
| RPC 生命周期 | src/t3/rpc-*.ts、backend-manager.ts 及同名测试 | 断线、切换、迟到确认与重试无重复写入，订阅可释放 |
| 设置、持久化 | src/main.ts、settings*.ts，tests/smoke.test.ts、settings-tab.test.ts | 重载恢复、保存顺序、失败提示和设置清理与真实结果一致 |
| 对话、历史与插入 | src/ui/markdown.ts、history-replies.ts、ObsidianT3CodeView.ts 及关联测试 | 正文可选、复制格式可验，插入仅作用于预期编辑位置 |
| 会话、模型及按键 | src/ui/sidebar-model.ts、thread-*.ts、ObsidianT3CodeView.ts、styles.css、tests/sidebar*.test.ts | 鼠标和键盘可完成同一操作，焦点不丢失，窄栏操作可达 |
| 产物及实机 | esbuild.config.mjs、scripts、tests/verify-bundle.test.ts、专用测试 Vault | 标准构建通过，生产包能加载且常用路径与源码行为一致 |

## 复核重点

实机对同一篇会议笔记审批两项修改后，先在编辑、审阅弹窗和侧栏三个套件复现旧差异、重复提案和会话切换。修改 `editing/proposals.ts` 与 `editing/apply.ts` 识别已生效的补写和属性，`ui/edit-review-modal.ts` 在同一目标变动后要求重新核对，`ObsidianT3CodeView.ts` 绑定原回复、线程和审计结果。验收要求每次写入都对应用户见过的最新差异，连点或重放只写入一次，另一会话收到的过期操作为零。

暂存恢复还需沿侧栏入口检查新会话、离线、缓存未就绪、恢复时选择其他笔记和超出保留数量的情况。按原线程绑定恢复，不可用时保留草稿与重试入口。Markdown 与历史回复核对完整分段、属性命中、双链可导航性和 Markdown 插入前后的安全边界。

编辑审批沿 ADR-0005 检查从原文选择、属性名称、Markdown 锚点到补链及长 Diff 的整个路径。先在 `tests/editing.test.ts`、`tests/edit-review-modal.test.ts` 和侧栏入口复现，再调整 `editing/proposals.ts`、`editing/apply.ts`、`ui/edit-review-modal.ts` 和视图。要求审阅对象与实际落笔对象一致，过期、隐藏和无法明确应用的内容不能写入，恢复连接或写入重试后可以正常继续。

围绕周会、项目和交付日期建立两跳引用图。验证移除来源后预览和真实发送都排除其正文。核对右键固定、两跳预检、切换笔记和清空操作，要求成本预检与实际路径一致，过期确认失效。沿 Skills 和笔记会话入口测试添加模板及返回历史时草稿逐字保留。修改视图、上下文控制器及对应测试。

采纳回复先验证源代码模式下 Properties、代码围栏、双链目的地、隐藏注释和阅读模式的写入边界。复用 `editing/proposals.ts` 的 Markdown 行扫描和 `ui/markdown.ts` 的内容净化，由两个插入入口调用一处校验。历史回复选择器覆盖改词筛选、输入法、取消返回原编辑器、读取失败和目标切换，要求误写次数为零且能继续复制。

首组修复已触发 288 KiB 门禁。构建先验证生产产物中相同静态成员名的常量复用，在 `scripts` 内用已有的 TypeScript 解析器定位访问表达式。在 `tests/verify-bundle.test.ts` 比较变换前后的宿主方法、可选链、协议键、字符串和局部作用域，生产构建输出复用前后大小，继续验证最终文件和实机安装结果。保持原有私有名白名单与硬门禁。

执行期间切换笔记、编辑选区或改名，切换标签或后端，接收过期 RPC 投影，异步渲染时选择文字，批准前内容被修改。所有操作使用测试夹具或专用测试库。只在需要真实模型的路线使用 DeepSeek。
