# 代码设计与包体审计

## 结论

当前设计可以稳定交付，但边界不够优雅。核心问题是 UI 视图、线程编排、Context Pack 组装、Obsidian 查询、快照恢复和错误展示长期堆叠在同一个视图类中。RPC 后端也把发现、鉴权、WebSocket、重连、订阅、快照归约、分页和写入动作集中在一个类中。

这会同时放大三个成本。

1. 新增一个交互入口会触碰多个状态和异步生命周期。
2. 一个小的竞态修复需要在 UI、manager、RPC 和 projection 之间重复增加 freshness guard。
3. 构建产物依赖自定义属性压缩才能接近硬门禁，包体预算开始反向驱动代码实现。

这不是一次性重写的理由。当前 RPC-only Bridge、Context Pack 的纯函数边界、T3Store 作为客户端投影存储和显式写入审批仍然是合理基础。后续应进行分阶段拆分，每次只改变一个状态边界并保留生产入口回归。

## 生产包体证据

审计命令使用当前生产构建选项、`write: false` 和 esbuild metafile，不修改 `main.js`。

| 输入模块 | 产物贡献 |
| --- | ---: |
| `src/ui/ObsidianT3CodeView.ts` | 127,782 B |
| `src/t3/rpc-backend.ts` | 26,522 B |
| `src/t3/protocol-v2.ts` | 21,912 B |
| `src/ui/sidebar-model.ts` | 11,126 B |
| `src/ui/markdown.ts` | 8,121 B |
| `src/t3/backend-manager.ts` | 8,098 B |
| `src/editing/apply.ts` | 6,890 B |
| `src/t3/auth.ts` | 6,800 B |
| `src/editing/proposals.ts` | 6,773 B |
| 其余模块合计 | 70,609 B |
| **当前 `main.js`** | **294,633 B** |

当前硬门禁为 294,912 B，余量只有 279 B。生产构建不启用私有属性压缩时为 320,336 B。当前 `privateBundleProperties` 处理 352 个私有属性，节约 25,703 B 后得到 294,633 B。

这项优化本身有价值，但它不应成为主要架构策略。它要求静态分析类所有者、直接 `this.name` 访问、跨模块保留名和宿主对象字段。一旦后续把视图状态移到对象边界外，压缩规则还要继续扩展，构建逻辑就会承担越来越多的语义风险。

`skill-content.generated.ts` 当前也被静态打进主包，贡献约 4,961 B。它是一个可选的后续优化点，但需要先验证 Obsidian 插件资产的发布、读取和升级路径，不能仅为减包而直接改成运行时文件读取。

## 设计问题分级

### P0：视图类是职责聚合点

`ObsidianT3CodeView.ts` 约 5,759 行，包含约 140 个字段和超过 150 个方法。它同时负责以下工作。

- Obsidian `ItemView` 生命周期和 DOM 构建。
- 标签页、草稿、线程详情和历史列表状态。
- Context Pack 生成、Related 检索、选区变化和上下文失效。
- 线程创建、切换、发送、停止、重试和线程管理菜单。
- 模型、权限、用量、技能和远程项目弹层。
- 审批卡片、流式 Markdown 渲染、编辑提案和历史回复插入。
- 快照持久化、恢复、定时器和多个异步 freshness guard。

类内现在已经出现 `backendRevision`、`contextBuildSeq`、`selectionRevision`、`contextRequestSeq`、`replyLoadSeq`、`replyPreviewSeq` 和 `remoteProjectSelectionSeq` 等并行序列。每个序列单独合理，合在一个对象中说明生命周期边界仍然由视图类承担。

### P0：RPC 后端违反单一变化原因

`RpcBackend` 约 1,324 行，变化原因至少包括连接发现、鉴权、WebSocket 生命周期、重连退避、shell/provider/thread 订阅、快照和增量归约、线程分页、线程动作、消息发送、审批响应、未知写入核对和错误清理。

这使协议字段变更和 transport 行为变更共享同一类的状态空间。后续应把 transport 连接、订阅归约和领域命令分开，让每层都能用小夹具验证。

### P1：状态投影和交互控制仍有重复

T3Store 已经是唯一投影存储，但视图仍然保存大量本地镜像和临时状态，并直接调用 `refreshThreads`、`fetchShellSnapshot` 等后端协调方法。UI 需要知道什么时候刷新、什么时候等待 RPC 回执、什么时候忽略旧结果，说明语义动作还没有完全收敛到 manager 或领域服务。

### P1：包体硬门禁过早承担架构压力

ADR-0009 记录的约 272 KB 和约 22 KB 余量属于历史基线。当前分支已接近 288 KiB 上限，历史文档中的余量不能继续作为现状依据。

硬门禁仍应保留，避免无证据地放宽。需要增加按模块的 metafile 报告和 90%/95% 软阈值，让包体在接近硬门禁前暴露趋势，而不是等到最后几百字节才靠压缩和裁剪功能。

## 对照成熟实现后的取舍

T3 Code 的公开内部文档把连接、鉴权、RPC、缓存环境数据和领域状态放在共享的 `client-runtime`，Web、桌面和移动端 UI 在其上组合。这种分层适合 T3-Codian 的长期方向。插件仍然需要一个 Obsidian `main.js` 入口，所以不应机械复制 T3 Code 的多应用目录或 React 运行时。

适合吸收的部分是领域状态和副作用边界。适合保留的部分是当前插件的零运行时依赖、Obsidian 原生 DOM、RPC-only Bridge 和单 Vault 产品边界。

## 推荐拆分顺序

### 阶段 A：先建立包体和边界观测

- 在构建中输出稳定排序的 metafile 摘要。
- 以 90% 作为提醒线，以 95% 作为 CI warning，以 288 KiB 继续作为硬失败线。
- 每次 PR 记录最大模块和相对基线的增量。
- 不调整硬上限，不引入新的运行时依赖。

### 阶段 B：抽离纯状态与用例

先从 `ObsidianT3CodeView` 抽离不依赖 DOM 的三块。

1. `session-state` 负责标签、草稿、线程身份、快照和恢复数据的状态转换。
2. `context-controller` 负责当前文件、选区、显式引用、Related、Context Pack revision 和失效原因。
3. `thread-actions` 负责线程菜单的能力判断、命令请求、回执确认和错误结果。

视图只保留 DOM 引用、事件绑定和状态渲染。每块先以纯函数和现有测试覆盖，再替换视图中的一条调用路径。

### 阶段 C：拆分 RPC 后端变化原因

按以下顺序拆分，避免一次性重写连接层。

1. `rpc-transport` 只负责 HTTP/WebSocket、票据、帧和重连。
2. `rpc-subscriptions` 只负责 shell/provider/thread 流和 sequence 归约。
3. `rpc-thread-service` 只负责线程查询、分页、线程动作和消息命令。
4. `RpcBackend` 保留兼容 facade，逐步把现有调用迁移到上述服务。

### 阶段 D：评估可选资源外置

在隔离 Obsidian 中验证 `SKILL.md` 资源随插件资产安装、读取失败、升级和卸载的行为后，再决定是否把 `skill-content.generated.ts` 移出主包。资源外置只能作为有完整发布证据的优化。

## 不建议的方向

- 继续扩大私有属性压缩白名单，把构建器当作架构替代品。
- 为降低 `main.js` 初始大小引入动态模块加载，除非先证明 Obsidian 发布资产和离线升级流程能稳定支持它。
- 复制 T3 Code 的项目、工作树和多环境控制面，而插件的核心定位仍是单 Vault Bridge。
- 为了包体直接删除 Context Inspector、写入审批或 freshness guard。这些是项目核心原则的一部分。

## 验收标准

本审计阶段的判断标准如下。

- 任何新增 UI 功能都能指出所属生命周期和状态所有者。
- UI 不直接决定协议重试、旧结果丢弃或投影刷新策略。
- 构建报告能显示模块贡献和相对增量。
- `main.js` 继续小于 294,912 B，且接近阈值时能提前报警。
- 每次拆分保持全量测试、类型检查、双 lint、生产构建和隔离 Vault 真机回归通过。
