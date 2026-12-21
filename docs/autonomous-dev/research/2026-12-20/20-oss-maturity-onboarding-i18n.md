# 20 — 开源产品成熟度、安装体验与国际化审计

- **日期**：2026-12-20 · 第 1 轮 · 审计者：Agent Team / oss-maturity-onboarding-i18n
- **基线**：`feat/autonomous-dev` @ `510c56c`（origin/main，release `0.3.2`）
- **边界**：未改源码/测试/配置，未 commit/push，未读写真实 Vault `E:\Documents\Obsidian-Vault`；`gh` 仅只读。
- **证据分级**：**实测**（本轮命令/文件读取直接确认）· **源码**（仓库源码/文档原文）· **文档**（仓库文档/外部规范描述）· **推测**（未验证判断）。

## 1. 范围与方法

审计对象：`README.md`、`README.zh-CN.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`LICENSE`、`.github/`（模板与 CI/Release 工作流）、`manifest.json`、`versions.json`、`package.json`、`docs/images/*`、`ux-evidence/`、`scripts/deploy-obsidian.ps1`、`scripts/rollback-obsidian.ps1`、`src/settings-tab.ts`、`src/main.ts`、`src/ui/*` 文案、`src/skills/*` 安装 UX。
方法：逐文件通读；`grep` 统计中文硬编码与命令/横幅/通知；`diff` 比对中英 README 结构；核对 `git tag`/`git log`/`git ls-files`；只读 `gh repo view`、`gh release list`、`gh issue/pr list`；只读核对 `obsidianmd/obsidian-releases` 的 `community-plugins.json` 是否含 `t-three-codian`（未命中）。未在隔离 Vault 实际走安装流程（见第 5 节）。

## 2. 上手路径与摩擦（步骤化）

**前置（README 之外）**：安装 T3 Code → 登录至少一个 Agent → 在 T3 Code 登记 Vault（或独立目录）为项目 → 保持 `approval-required`。
**路径 A（BRAT，推荐）**：1 发现仓库 → 2 读 README 系统要求 → 3 装/启 BRAT → 4 `BRAT: Add a beta plugin` 输入 `sido-meet/T3-Codian` → 5 在第三方插件启用 T3-Codian → 6 点 Ribbon/执行「打开聊天面板」（中文）→ 7 等待自动发现/必要时配对 → 8（可选）设置默认 Provider/模型并点「保存设置」→ 9 附带当前笔记或 `@` → 10 发送。
**路径 B（手动）**：1 打开 Release 下载 `main.js`/`manifest.json`/`styles.css` → 2 建隐藏目录 `.obsidian/plugins/t-three-codian/` → 3 复制 → 4 重载 Obsidian → 5 启用 → 6-9 同 A6-A10。
**合计**：计入 T3 前置共约 10–14 个动作；T3 就绪后 BRAT 路径约 7 步、手动约 9 步。

| 步骤 | 摩擦 / 失败点 | 证据（级别） |
| --- | --- | --- |
| 前置：T3 Code | README 只给 `pingdotgg/t3code` 仓库链接，未写如何下载/安装、如何登录 Agent，也未给满足「Orchestration Protocol v2」的最低版本；正文仅称要求 v2。插件实测基线都是 `0.1.x-nightly`（`0.1.13/0.1.17/0.1.18-nightly`），公开稳定版是否满足未说明 | README.md:62-67；docs/STATUS.md:15,66,162,258,353（源码/文档） |
| 前置：登记项目 | 用户必须自行在 T3 Code 把 Vault 登记为项目且项目默认权限设为「需要审批」；否则设置留空（默认 Vault 根）会解析失败或阻止发送，提示为中文 | README.md:111；src/settings-tab.ts:41-47；src/ui/sidebar-model.ts:431（源码） |
| 安装（BRAT/手动） | 尚未上架社区目录（核对 `community-plugins.json` 无 `t-three-codian`），必须额外装 BRAT 或手动找隐藏目录；旧 ID `t3-codian` 迁移只在一段括号里说明，没有专门段落 | README.md:71-106；gh api 核对（实测/源码） |
| 首次打开侧栏 | 4 条命令名、Ribbon 提示、占位符、横幅、通知全为中文硬编码；英文用户在英文 Obsidian 中首先看到中文命令「打开聊天面板」 | src/main.ts:162-184；src/ui/ObsidianT3CodeView.ts:778；src/ui/sidebar-model.ts:396-455（源码/实测 grep） |
| 连接/配对 | 发现失败、CLI 降级、配对提示、权限阻止全部中文；手动配对码藏在设置页末尾，仅内存有效，CLI-only 模式会被拒绝 | src/settings-tab.ts:83-118；src/ui/sidebar-model.ts:396-455；src/ui/ObsidianT3CodeView.ts:528（源码） |
| 模型选择 | 默认 `provider=codex`,`model=gpt-6-astra` 写死；若 T3 上无该模型，依赖 #69 的缺失模型恢复卡（中文）补救 | src/settings.ts:35-36；CHANGELOG.md:15；README.md:171-172（源码/文档） |
| 设置保存 | 表单不自动保存，必须点击中文「保存设置」；未保存前切换面板会丢失修改 | src/settings-tab.ts:62-80（源码，推测丢失） |
| Skills（可选） | 入口是顶栏书本图标弹窗「知识工作 Skills」，README 只有一行 feature 列表，未说明入口、要求（T3 工作区绝对路径）、写入路径与确认弹窗 | README.md:46；src/ui/ObsidianT3CodeView.ts:738,1842-1942；src/skills/install.ts:52（源码） |
| 首条消息 | 附带笔记/`@`/Enter 链路本身清晰；但空状态与错误诊断无英文，且无「第一次使用检查清单」 | README.md:114；src/ui/ObsidianT3CodeView.ts:2634（文档/源码） |

## 3. 发现（按影响排序）

### F1 — 插件 UI 全量中文硬编码，英文用户与社区目录审核的硬门槛（影响：高）
- 实测 `grep`：25 个 `src` 文件共 **602 行**含中文，集中在 `ObsidianT3CodeView.ts` 310 行、`sidebar-model.ts` 40 行、`settings-tab.ts` 29 行、`edit-review-modal.ts` 19 行、`edit-audit-modal.ts` 4 行、`main.ts` 8 行；无任何 i18n/locale 检测机制（`grep i18n|locale|getLanguage` 仅命中无关 `t(`/`localeCompare`）。
- 设置页 10 项名称/说明/下拉选项/通知全中文（`src/settings-tab.ts:24-118`）；4 条命令名中文（`src/main.ts:163-184`）；连接横幅与错误中文（`src/ui/sidebar-model.ts:396-455`）；输入框占位符/tooltip/审批卡中文（`src/ui/ObsidianT3CodeView.ts:778,2398,4329`）。
- README 自称「plugin UI is currently in Chinese」，路线图列为待办（`README.md:161,220`；`README.zh-CN.md:218-221`）。仓库描述、manifest、CHANGELOG、英文 README 都是英文面向国际用户，形成明显割裂（实测/源码）。

### F2 — T3 Code 前置条件与版本要求不完整，且与新用户环境易失配（影响：高）
- README Requirements 未提供 T3 Code 获取/安装路径、Agent 登录方式，也未给出满足协议 v2 的具体版本；仅说「running locally and exposing Orchestration Protocol v2」（`README.md:62-67`）。插件仅在 `0.1.x-nightly` 上留过实测记录（`docs/STATUS.md:15,66,162,258,353`），协议检查是硬门槛 `orchestrationProtocolVersion !== 2`（`src/t3/discovery.ts:281-286`）。
- 失败文案为中文（`src/ui/sidebar-model.ts:396-455`），新用户看到「未发现服务 / 本地 T3 Code 未连接」难以自查。
- 副作用：`bug_report.yml:44-49` 的 T3 Code 版本占位符写 `0.6.2`，与仓库实际验证的 `0.1.x` 版本线不一致，误导报告者（实测/源码）。
- 影响：大量用户在「无 T3 或版本不兼容」处流失，也拉低「装上就能用」的信任（推测，基于前置缺文档事实）。

### F3 — 无真实截图与动态演示，`ux-evidence/` 为空（影响：高）
- `docs/images/` 只有 7 个手写 SVG（6–8.6 KB/个），README 三处明示「Illustration / 示意图，非产品截图」（`README.md:22-27,55-60,187-192`）；`ux-evidence/` 目录存在但 `git ls-files` 为 0 文件（实测 `ls`/`git`）。
- 诚实标注值得肯定，但插件卖点（Context Inspector、Diff 审批、内联审批、Skills）都是强视觉功能，纯示意图无法证明真实可用性；Obsidian 社区目录与 GitHub 访客通常期望真实截图（推测：目录审核/用户转化依赖真实截图，规范原文本轮未拉取，见第 5 节）。
- 建议从隔离 `test-vault` 采集 4–6 张脱敏真实截图（暗/亮、宽/窄、Diff 审批、Context Inspector）加 1 段 10–15 秒 GIF；保留「真实截图」标注。

### F4 — 贡献表面中文化且含本地路径残留，降低外部贡献可信度（影响：中高）
- `CONTRIBUTING.md` 全中文，含 `file:///E:/Projects/T3-Codian/AGENTS.md`、`file:///E:/Projects/T3-Codian/docs/adr/README.md` 硬编码本机路径（`CONTRIBUTING.md:12,106`），在 GitHub 上对所有人失效；文中验证命令 `npm test` 与 CI 的 `npm run test:coverage` 口径不一（`CONTRIBUTING.md:33` vs `.github/workflows/ci.yml:45-46`）。
- Issue 模板全中文；功能建议强制要求填写 PRD 需求编号（`prd-reference` `required: true`，`feature_request.yml:25-32`），外部用户无从得知 PRD 内部编号；Bug 模板要求测试库勾选但非必填（`bug_report.yml:57-63`）。
- PR 模板全中文，门禁清单只有 4 条，缺少 CI 必跑的 `npm run lint:obsidian`（`.github/PULL_REQUEST_TEMPLATE.md:13-16` vs `ci.yml:43-44`）。
- `scripts/deploy-obsidian.ps1:3`、`scripts/rollback-obsidian.ps1:3` 默认参数写死维护者路径 `E:\Documents\Obsidian-Vault`，公开仓库中暴露个人路径且对他人默认值危险（实测/源码）。
- 无 `SECURITY.md`、无 `CODE_OF_CONDUCT.md`、无 Issue 模板 `config.yml`（实测 `git ls-files`）。

### F5 — 首次运行缺引导与自检，Skills 安装路径不可发现（影响：中）
- 设置默认值指向 `codex`/`gpt-6-astra`（`src/settings.ts:35-36`），侧栏空状态没有英文引导卡片；失败只能读中文横幅再「重试」（`src/ui/ObsidianT3CodeView.ts:753-756`）。
- Skills 是知识工作流差异化能力，但入口是图标弹窗，README 仅在功能列表一句话带过（`README.md:46`），且要求 T3 工作区为绝对路径、写入 `<workspace>/.agents/skills/<id>/SKILL.md`（`src/skills/install.ts:52,61-101`；`README.md` 未写安装位置/入口/确认流程）。
- 设置需手点保存、无「测试连接」按钮（`src/settings-tab.ts:62-80`）。

### F6 — 发布说明偏内部工程日志，发布报告与 versions 覆盖不全（影响：中）
- Release 正文由 `scripts/release-notes.mjs` 直接取 CHANGELOG 对应小节（`.github/workflows/release.yml:28-36`；`scripts/releasePolicy.mjs:1-3`），而 `0.3.1`/`0.3.2` 小节是代码级修复记录（`setCssProps`、`eslint` 规则、文件行号），对外部用户友好度低（`CHANGELOG.md:5-29`）。
- `CONTRIBUTING.md:97` 要求核对 `docs/releases/` 发布报告，但该目录只有 `2026-11-28` 与 `2026-12-19-v0.3.0` 两份，缺 `0.3.1`/`0.3.2`（实测）。
- `versions.json` 仅列 `0.3.0`–`0.3.2`，未包含历史 tag `0.2.0`/`0.2.1`（实测 `git tag` 与 `versions.json:1-5`）；`package.json` 无 `repository`/`homepage`/`bugs` 字段；`gh repo view` 显示 `homepageUrl` 为空。
- 仓库根目录存在本机忽略文件 `t.manifest.json`/`t.ndjson`（Lark 导出物，已在 `.gitignore:51-52,69-70`，`git ls-files` 未跟踪），需防误提交。

### F7 — 社区目录提交就绪度：基础合规好，差「体验与呈现」项（影响：中）
- 已就绪：`manifest.json`（id `t-three-codian`、`minAppVersion 1.7.2`、`isDesktopOnly true`、英文 description、`authorUrl` 维护者主页）；`versions.json` 含最新 0.3.2；MIT LICENSE 存在；Release 工作流上传 `main.js`/`manifest.json`/`styles.css` 且 tag 校验；CI 跑 `lint:obsidian`；README 双披露 **Network access** 与 **Files outside the vault**（`README.md:183-185`）；中英 README 结构一致（标题逐条对应，各自含披露与路线图）。
- 未就绪/缺口：尚未提交目录 PR（需用户单独授权）；UI 中文（F1）；无真实截图（F3）；release notes 内部化（F6）；无 SECURITY.md；`gh repo view` 星标 1、homepage 空（品牌冷启动弱）。
- README 英中一致性抽查：无失实「已上架」表述（已改为「not listed yet」/「尚未上架」，`README.md:71,104-106`）；zh 版未显式提示「界面当前为中文」，英文版有（`README.md:161`），属轻微不对称。

## 4. 建议 BACKLOG 任务（7 项评分 + Priority 公式）

评分 1–5；`Priority = 用户价值(V) × 影响范围(S) × 证据可信度(E) × 定位契合度(F) / (开发成本 + 维护成本 + 风险)`（按 GOAL.md 公式；数值为本审计初评，供主循环复核）。

| # | 任务 | V | S | E | F | Dev | Maint | Risk | Priority |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| B1 | 上手文档补全：T3 Code 前置获取/登录/协议 v2 版本说明、自检清单、英文排障；修正 issue 模板版本占位符 | 5 | 4 | 4 | 5 | 1 | 1 | 1 | 133.3 |
| B2 | 贡献表面修复：英文 CONTRIBUTING、去掉 `file:///` 与脚本硬编码 Vault 默认路径、feature 模板去必填 PRD 编号、PR 模板补 `lint:obsidian`、加 SECURITY.md | 4 | 4 | 5 | 5 | 1 | 1 | 1 | 133.3 |
| B3 | i18n 基础 + 首批英文化：`src/i18n`（en 默认/zh 字典、locale 检测）、设置页、4 条命令、横幅/通知/错误、模块弹窗 | 5 | 5 | 5 | 5 | 4 | 3 | 3 | 62.5 |
| B4 | 真实截图与演示：隔离 test-vault 采集暗/亮、宽/窄、Diff 审批、Context 截图与 GIF，入 README 与 `ux-evidence/` | 4 | 5 | 4 | 4 | 2 | 2 | 2 | 53.3 |
| B5 | 发布工艺与社区提交包：补 0.3.1/0.3.2 发布报告、面向用户的 release notes、`versions.json` 历史、`package.json`/repo homepage、提交清单 | 3 | 3 | 4 | 4 | 1 | 1 | 1 | 48.0 |
| B6 | 侧栏视图 310 处中文文案迁入 i18n 字典 + 暗/亮截图回归；保留中英切换 | 5 | 5 | 5 | 4 | 5 | 3 | 3 | 45.5 |
| B7 | 首次运行引导卡/连接诊断（i18n 后）：连接状态、项目匹配、Agent 登录、模型自检、Skills 入口说明、设置自动保存/测试连接 | 5 | 4 | 3 | 5 | 3 | 2 | 2 | 42.9 |

建议顺序：先 B1/B2（低成本、立刻改善上手与可信度）→ B3 → B4 → B5 → B7 → B6（B6 成本最高，依赖 B3 字典，可与 B4/B5 并行准备）。

## 5. 未验证问题

1. 未在隔离 Vault 真实走完 BRAT/手动安装到首条消息（本轮只读审计；验收需 agent-browser + test-vault 实测，记录每步耗时/失败率）。
2. T3 Code 公开稳定版/桌面版当前是否报告 `orchestrationProtocolVersion === 2`，以及官方推荐安装渠道与版本号，本轮未查上游发布页（需 t3-upstream 或后续网络核实）。
3. Obsidian 社区目录 2026 最新提交清单对「截图/README/GitHub Releases/repo 元数据」的逐条要求与是否接受纯示意 SVG，未拉取官方原文（仅按常识与仓库既有记录判断）。
4. `settings-tab.ts` 未保存切换是否确实丢修改、以及 `gpt-6-astra` 在真实 T3 上是否可用，未实机验证。
5. `ux-evidence/` 是否曾用于其它分支的本地证据目录（当前工作区空、git 未跟踪），未查历史分支。
