# BACKLOG — 动态任务池

> 每轮更新。评分：用户价值 U（1–5）、影响范围 I（1–5）、证据可信度 E（0–1）、定位契合度 F（1–5）、开发成本 D（1–5）、维护成本 M（1–5）、安全及回归风险 R（1–5）。
> `Priority = U × I × E × F / (D + M + R)`。严重安全问题、数据丢失、关键功能回归优先，不受公式限制。
> 证据链接指向 `research/2026-12-20/` 的报告；已由主协调者复核的标「已复核」。

## 已完成（Round 1，2026-12-20）

| ID | 任务 | 结果 |
| --- | --- | --- |
| R1-01 | 初始化 100 天自主研发系统（CLAUDE.md、3 Skills、4 Subagents、docs/autonomous-dev、调度器与 Hooks、20 子 Agent 调研波次、基线评估） | 已完成并本地提交（`chore(autonomous-dev): bootstrap 100-day autonomous development system`，详见 `journal/2026-12-20.md`）。计划任务未注册、未启用 |
| R1-02 | 修复 Context Pack 将 `unavailable` 计为 `omitted` 导致的发送阻断与误导报错（01-F1） | 已完成并本地提交 `73a7dfc`：新增 `unavailable` 状态/计数（不计预算）、准确提示、发送按钮/横幅/检查器/芯片/历史摘要映射、缺失固定绑定与锚点标记、单测。独立 Reviewer 首轮 request-changes → 修复后复审 approve-with-fixes（残项已处理）；QA 首轮 pass-with-gaps → 复核 pass；门禁全绿（36 文件/298 用例，`main.js` 274,338 B） |
| R2-01 | BL-001 README/zh-CN 失实规则、只读表述与隐私披露修正（5 个 P0 + 关联使用说明与 FAQ，共各 8 处） | 已完成并本地提交 `0cb3f17`：重叠保护方向/仅 Vault 根重叠/解锁路径、Agent 写入 vs 用户主动插入、data.json 与 Skills 读写披露、移除 decisions/openQuestions 宣称、RPC/CLI 默认与 FAQ。独立研究员两轮对照源码复核、Reviewer approve、QA pass（36 文件/299 用例，`main.js` 274,387 B） |
| R2-02 | 修复 `threadBlocksSending` 在 `T3 项目目录` 留空时忽略高风险开关 `allowVaultNonApproval` 的问题（QA 第 2 轮发现） | 已完成并本地提交 `3c8d93a`：空路径分支遵守显式高风险开关；新增 sidebar-view 锁定/解锁回归用例（先红后绿）；CHANGELOG `[Unreleased]` 记录 |
| R2-03 | 产品方向确认与 T3 Code server 能力复核（BL-048 / D-006） | 用户确认方向 A（坚持 T3 Code 后端，不自研直连后端）；完成 `research/2026-12-20/21-t3-server-capabilities.md` 与 `docs/adr/0010`；拆出 BL-050～BL-054 |
| R3-01 | BL-049 CLI 降级模式下重叠 Vault 新会话的运行权限守卫缺口（安全） | 已完成并本地提交 `4d73a2c`：视图 `threadBlocksSending` 对 CLI+重叠+无高风险的新会话 fail-closed，横幅/按钮标题给出准确原因；`T3BackendManager.executeSend` 在 CLI 新建线程 + 重叠 Vault + 非高风险时抛出 `VaultSecurityError`（第二道防线）；`resolveStatusBanner` 支持自定义 `blocksVaultMessage`；新增/增强 backend-manager、sidebar-model、sidebar-view 测试（先红后绿）；README/zh 与 CHANGELOG `[Unreleased]` 同步；`SCHEDULER.md` 增加预算档位表。独立 Reviewer/QA 复核见 journal |
| R4-01 | BL-050 双机/Tailscale 远程连接 spike | 已完成（报告 `research/2026-12-20/22-t3-remote-spike.md`）：`t3 pair --tailscale --tailscale-serve-port 10000` + 第二台 Ubuntu 机实测 descriptor → `/oauth/token`（收窄为 `orchestration:read orchestration:operate`）→ `/api/auth/session` → `websocket-ticket/rpc` → `wss /ws` 101 成功；发现两台机器分属不同 tailnet（MagicDNS 不可解析、tailnet 双向不可达），故经 SSH 反向隧道 + 正确 SNI/Host 校验证书完成跨机验证；已清理（Serve 映射移除且前后 JSON 一致、撤销 spike 会话、删除含配对码的临时文件） |
| R5-01 | BL-052 远程连接 MVP（第一阶段，提交 `06d017b`） | 已完成：新增 `src/t3/remote.ts`（回环或显式 https origin 校验/配对 URL 与 t3code 链接解析/远程错误分类）；discovery 远端 descriptor 探测（无本机 runtime 文件、5s 超时）；auth 远端禁本机 CLI 签发/续期、配对码错误可诊断；backend-manager 远端 RPC 失败/重连耗尽不降级 CLI、CLI-only 拒绝远端、远端 workspaceRoot 不入本机路径逻辑、配对 URL origin 覆盖流；rpc-backend 远端跳过本机 CLI 上下文/撤销、provider refresh 不带 cwd、要求显式 projectId；settings UI 支持 https 地址与配对 URL/码并在配对后刷新表单；README/zh、CHANGELOG 同步。QA pass-with-gaps；Reviewer approve-with-fixes（F1–F8 已修：瞬时断线保留内存会话、表单陈旧回写、隐私披露同步、远程错误分类、远端 workspace 路径隔离、回环覆盖流、配对状态重置、解析边界）。37 文件/316 用例，`main.js` 282,801 B |

## Active — 按 Priority 排序（Round 2 起候选）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 证据 / 备注 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-002 | **`deploy-obsidian.ps1` 安全护栏**：默认目标不再指向真实 Vault；要求显式 `-AllowRealVault`（或强制 `-VaultPath`）才可写入，DryRun 提示风险 | 4 | 5 | 1 | 5 | 1 | 1 | 1 | **33.33** | 15 V2（已复核 `:2` 默认 `E:\Documents\Obsidian-Vault`）；与 CLAUDE.md 安全边界一致 |
| BL-003 | **上手文档补全**：README 写清 T3 Code 获取方式、Agent 登录、协议 v2 版本要求、自检清单、英文排障；修正 issue 模板版本占位（`0.6.2`） | 5 | 4 | 0.9 | 5 | 1 | 1 | 1 | **30.00** | 20 F2/F6；需核对官方渠道，不虚构 |
| BL-004 | **配置类错误横幅提供「打开设置」**：连接/配置错误时横幅有可操作入口；补回归测试 | 5 | 4 | 0.95 | 4 | 1 | 1 | 1 | **25.33** | 05 F2/B1 |
| BL-051 | **只读服务状态检测与引导**：读 `t3 status --json` 与 `server-runtime.json` 的 `serviceManaged`/`connectTunnel`，显示“桌面服务/后台服务/未运行、Connect、LAN、alwaysOn 与 service 的区别”，只给可复制命令（`t3 up --lan`、`t3 service install`、`t3 pair`），不代管安装/启动 | 4 | 3 | 0.9 | 4 | 2 | 1 | 1 | **10.80** | 21 报告 R3；解决“后台常驻/无人值守”认知与排障 |
| BL-055 | **远程模式实机验证与偏好收尾**：真实同 tailnet/双向共享环境下用隔离 Obsidian + 测试 Vault 验证 https/wss（CORS/证书/混合内容）、错误分类提示、重启后重新配对流程；按需补 remote session 撤销指引 | 4 | 3 | 0.9 | 5 | 2 | 1 | 2 | **10.80** | 22 报告缺口 + 第 5 轮 Reviewer/QA 验证缺口；依赖用户调整 Tailscale 共享/同尾网 |
| BL-053 | **DPoP 配对/续期硬化**：WebCrypto P-256 内存密钥；`token_type:"DPoP"`、1h token 自动续期、DPoP ticket 与 WS `dpop` query；旧服务端/无 WebCrypto 回退 Bearer | 3 | 3 | 0.9 | 4 | 3 | 2 | 2 | **4.63** | 21 报告 R5；安全硬化，非首版阻塞 |
| BL-054 | **`t3 mcp url` 外部 Agent 引导（可选）**：设置页展示本机 MCP 端点与 outside-agent 说明、OAuth/配对码批准与权限范围 | 2 | 2 | 0.9 | 3 | 2 | 1 | 1 | **2.70** | 21 报告 R6；与本插件 RPC 主线弱相关 |
| BL-005 | **贡献表面修复**：英文 CONTRIBUTING、去除 `file:///E:/...` 绝对链接（4 处）、新增 SECURITY.md、PR 模板补 `lint:obsidian`、feature 模板取消 PRD 编号强制 | 4 | 4 | 0.95 | 5 | 1 | 1 | 1 | **25.33** | 20 B2；02 #12/#16 |
| BL-006 | **Plan 模式入口**：暴露后端已有的 `setInteractionMode('plan')`；显示当前模式、失败不假成功、可键盘操作；先实测本机 T3 是否接受 | 5 | 4 | 0.8 | 5 | 2 | 1 | 1 | **20.00** | 14 B1、01 F6；需真实 T3 验证 |
| BL-012 | **Context Pack 补标题祖先链、路径与行号引用**：入选相关笔记附 heading ancestry 与锚点，控制在 8,000 字符预算 | 4 | 4 | 0.95 | 5 | 2 | 1 | 1 | **19.00** | 13 R1、11 S3；与 BL-021 有重叠，可独立先做 |
| BL-014 | **结构化错误分类与恢复指南 / 连接诊断摘要**：失败态契约矩阵、脱敏可复制诊断、每类错误给出下一步动作 | 4 | 4 | 0.9 | 5 | 2 | 1 | 1 | **18.00** | 12、10、14 B6；复用 `redactSensitiveText` |
| BL-007 | **插入回复/历史回复写笔记前的净化边界（SEC-1）**：不再绕过 `markdown.ts` 的嵌入/远程图片/危险围栏/危险协议处理，或明确提示并转义 | 5 | 4 | 0.9 | 5 | 2 | 1 | 2 | **18.00** | 04 R1（Medium，安全类前置） |
| BL-023 | **元数据未就绪/滞后显式提示**：metadataCache 未就绪或反链未解析时在上下文/关系扩展处提示，不静默降级 | 4 | 4 | 0.95 | 5 | 2 | 1 | 2 | **15.20** | 13 R3；需隔离库时序用例 |
| BL-008 | **统一覆盖率门禁并修复 Windows 盘符大小写重复条目**：Git Bash 下 `e:`/`E:` 导致同文件双条目与阈值误报；考虑全局阈值（Branch 79.63% 与 86/80 目标口径） | 4 | 4 | 0.95 | 4 | 2 | 1 | 1 | **15.20** | 03 #1、16 验证缺口；已复核复现（PowerShell 通过、Git Bash 失败） |
| BL-009 | **Obsidian lint 门禁补齐**：`lint:obsidian` 纳入 `manifest.json`/`LICENSE`/`package.json`，`globalIgnores` 补 `.claude`/`.autonomous-dev`，明确 CI 是否 fail-on-warning，同步文档 | 3 | 4 | 0.95 | 4 | 1 | 1 | 1 | **15.20** | 07、09 B-O3 |
| BL-010 | **发布前一致性校验脚本 `verify-release`**：版本四处一致、CHANGELOG 小节、bundle、测试数/日期、README 最低版本与 manifest 对齐；在 CI 与本地均可运行 | 4 | 4 | 0.95 | 4 | 2 | 1 | 1 | **15.20** | 07；当前 release.yml 发前不跑任何门禁 |
| BL-011 | **STATUS 发布状态回写与 0.3.1/0.3.2 发布报告**：顶部加“最新见文末/当前版本”指针；追加 0.3.1/0.3.2 合并与发布记录；补 `docs/releases/` 报告或明确豁免 | 4 | 3 | 0.95 | 4 | 1 | 1 | 1 | **15.20** | 02 #7/#8；发布事实已由 `gh release view` 核实 |
| BL-015 | **隔离 Vault 验证脚手架**：`scripts/verify/isolated-vault.ps1`（fixture、部署、按 PID 精确清理、证据模板） | 4 | 4 | 0.9 | 5 | 2 | 1 | 2 | **14.40** | 15 V1；不触碰真实 Vault |
| BL-016 | **上下文压缩事件可见与压力阈值提醒**：compaction 渲染为分隔标记；≥80% 提醒可关闭；交接摘要仅显式插入/新会话草稿 | 4 | 4 | 0.9 | 5 | 2 | 2 | 1 | **14.40** | 14 B2 |
| BL-017 | **Composer `/` 命令与技能补全（仅插入文本）**：数据只来自 provider 暴露的 `slashCommands`/`skills`，无暴露给空态 | 4 | 4 | 0.85 | 5 | 2 | 2 | 1 | **13.60** | 14 B3 |
| BL-018 | **update-properties 支持列表属性**（tags/aliases/related 等数组） | 4 | 3 | 0.9 | 5 | 2 | 1 | 1 | **13.50** | 19 R3 |
| BL-019 | **Related 来源区分与「仅未显式链接」过滤** | 4 | 3 | 0.9 | 5 | 2 | 1 | 1 | **13.50** | 11 S1 |
| BL-020 | **只读会话模式与写副作用守卫**：读取/上下文路径零写入，审计标注来源 | 4 | 3 | 0.9 | 5 | 2 | 1 | 1 | **13.50** | 13 R2 |
| BL-021 | **项目上下文包与会话状态补齐**：project-resume 拿到项目成员与会话元数据；Related 与 Pinned 同用时的根绑定；decisions/openQuestions 写入或移除宣称 | 5 | 4 | 0.9 | 5 | 3 | 2 | 2 | **12.86** | 19 R1/R2；与 BL-001/BL-012 协同 |
| BL-022 | **只读检索结果契约统一**（key/score/reasons/relations/content 可选 + read_only 注解） | 3 | 4 | 0.85 | 5 | 2 | 1 | 1 | **12.75** | 11 S2 |
| BL-024 | **审批卡命令/风险知情增强（SEC-2）**：确定性危险命令规则集（`rm -rf`、`git reset --hard`、写 Vault 路径等），不误报为已阻止，保持脱敏 | 5 | 4 | 0.85 | 5 | 3 | 2 | 2 | **12.14** | 04 R2、14 B4 |
| BL-025 | **编辑审批/审计/离线写锁 UI 闭环测试**：覆盖 `openEditReview`、`confirm-modal`、`edit-audit-modal`、`replace-selection`、`complete-section` | 4 | 3 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 03 #4 |
| BL-029 | **关闭标签页时的草稿保护**：有未发送草稿时确认或暂存，配回归测试 | 5 | 3 | 0.95 | 4 | 2 | 1 | 2 | **11.40** | 05 F1/B2 |
| BL-013 | **包体积预警与 esbuild metafile 报告**：接近 288 KiB 门禁时提醒；报告不进包/不入库 | 3 | 4 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 06 B1；余量仅 21,892 B |
| BL-030 | **命令面板入口**（围绕当前笔记/知识会话） | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 19 R6 |
| BL-031 | **T3 只读探测 helper**（3773/版本/协议，不泄露凭据） | 3 | 3 | 0.95 | 4 | 1 | 1 | 1 | **11.40** | 15 V7；3425 是网关不是 T3 |
| BL-027 | **声明式设置双路径**：保留 `display()` + `getSettingDefinitions()`，override `getControlValue/setControlValue` 走 `plugin.updateSettings`（避免默认 `saveData(settings)` 丢快照/审计），配对码/高风险开关用 `render` | 5 | 4 | 0.9 | 5 | 3 | 2 | 3 | **11.25** | 09 B-O1；消除唯一 `lint:obsidian` warning |
| BL-028 | **i18n 基础 + 首批英文化**：en/zh 字典、locale 检测、设置页/命令/横幅/错误/弹窗 | 5 | 5 | 0.9 | 5 | 4 | 3 | 3 | **11.25** | 20 B3/B6；需产品确认默认语言与范围 |
| BL-032 | **发布与社区目录提交包**：`versions.json` 历史、`package.json` repository/homepage、用户向 release notes、提交清单复核 | 3 | 3 | 0.9 | 4 | 1 | 1 | 1 | **10.80** | 20 B5、07；提交动作归用户 |
| BL-033 | **非重叠工作区附带 Vault 内容时的风险披露** | 4 | 3 | 0.9 | 5 | 2 | 1 | 2 | **10.80** | 04 R3（设计取舍，需产品确认文案） |
| BL-034 | **RPC 消费 `tools.list` 联动能力面板**：按 thread/project 展示实际可用 MCP servers 与 skills，老服务端降级 | 3 | 3 | 0.95 | 5 | 2 | 1 | 1 | **10.69** | 08 T2；本机已实测 `orchestration:read` 可调用 |
| BL-035 | **真实截图/GIF 与 README 演示素材**：隔离 test-vault 采集暗/亮、宽/窄、Diff 审批、Context | 4 | 5 | 0.8 | 4 | 2 | 2 | 2 | **10.67** | 20 B4；需隔离 Vault 实测 |
| BL-036 | **ARCHITECTURE/PRD/TESTING 重写或标注历史**：与实际 0.3.x 结构、288 KiB 门禁、ADR-0003 对齐 | 4 | 4 | 0.95 | 4 | 3 | 2 | 1 | **10.13** | 02 #9–#11、18 T1 |
| BL-037 | **t3c-edit 全类型撤销**（单条/本回合，revision 校验，不在 data.json 存正文） | 4 | 4 | 0.9 | 5 | 3 | 2 | 3 | **9.00** | 14 B5 |
| BL-026 | **#60 路径 2 原型**：随包提供只读 stdio MCP server（`search_notes`/`get_backlinks`，经 VaultSafetyGuard），用户在 T3 Settings → Tools 显式登记，`tools.list` 探测，不静默改配置 | 5 | 4 | 0.9 | 5 | 4 | 3 | 3 | **9.00** | 08 T1/T2；需设计 ADR 与用户授权登记步骤；先做技术 spike |
| BL-043 | **协议兼容加固与事件夹具**：对照 `0.1.18-nightly.20261219.6491`，适配 `role="mode"` 安全拦截、审批 `options/warnings`、`reasoning` turn item | 4 | 4 | 0.9 | 4 | 3 | 2 | 2 | **8.23** | 08 T3 |
| BL-038 | **@ 提及搜索去抖与性能优化** | 3 | 3 | 0.9 | 4 | 2 | 1 | 1 | **8.10** | 06 #2 |
| BL-046 | **快捷指令/提示词模板**（用户可复用，仅显式插入） | 3 | 3 | 0.8 | 4 | 2 | 1 | 1 | **7.20** | 12 |
| BL-045 | **审批卡升级**：`options`/`warning`/`fullAccessOverride`、`user_input`/`mcp-elicitation` answers、`not_resumable` 提示 | 4 | 3 | 0.85 | 4 | 3 | 2 | 2 | **5.83** | 08 T4 |
| BL-039 | **清理死代码**：`connection/session/transcript/context.ts`、修正 `isTrustedPromptOnly` 语义、coverage 配置只保留有效模块 | 2 | 3 | 0.9 | 4 | 2 | 1 | 1 | **5.40** | 01 F3/F8 |
| BL-044 | **per-thread `toolOverrides` 开关** | 3 | 3 | 0.95 | 4 | 3 | 2 | 2 | **4.89** | 08 T5 |
| BL-040 | **Obsidian 原生 API 小改进**：`metadataCache.on('changed')` 走 `registerEvent`、`ensureSideLeaf`、`generateMarkdownLink` | 2 | 2 | 0.9 | 4 | 1 | 1 | 1 | **4.80** | 01 F5、09 B-O4/O5 |
| BL-047 | **metadataCache 增量索引与流式渲染合并** | 3 | 3 | 0.8 | 4 | 3 | 2 | 2 | **4.11** | 06 #3/#4/#6 |
| BL-041 | **文档细节批次**：CHANGELOG 0.2.2 的 versions 陈述、ADR-0007/0002 Superseded、端口示例统一为“留空自动发现”、补第 4 命令与审计入口、`includeNote` 文案 | 2 | 2 | 0.95 | 3 | 1 | 1 | 1 | **3.80** | 02 #6/#13–#19 |
| BL-042 | **CSS 压缩与体积卫生** | 2 | 2 | 0.9 | 3 | 1 | 1 | 1 | **3.60** | 06（可省约 8.5 KB） |

## Blocked / 需要用户授权或上游变化

| 事项 | 阻塞原因 | 下一步 |
| --- | --- | --- |
| Issue #60 路径 1（`thread.create` 内联 `mcpServers[]` / toolProvider 回调） | 上游无该 API（ADR-0006）；候选 2 已在本机实测可用（见 BL-026） | 等待上游或走 BL-026 |
| 推送 `feat/autonomous-dev` / 创建 PR | 需要用户授权（AGENTS.md、CLAUDE.md） | 每轮结束在 `STATE.md` 提醒用户审阅 |
| 合并开放 PR #67（secret scanning gate） | 用户独占 PR 合并权；且与 `main` 冲突（CONFLICTING/DIRTY） | 用户处理或在授权后由用户要求 Agent 解冲突 |
| 发布新版本 / 打 tag / 社区插件目录提交 | 用户独占发布权；草稿审核归用户账号 | 用户操作；Agent 只准备物料 |
| 启用计划任务 `T3-Codian-AutonomousDev` | 需要用户一次性确认（脚本/试运行/风险说明已完成，见 `SCHEDULER.md`） | 等待用户确认预算档位后 `install-scheduled-task.ps1 -Enable` |
| **BL-048 产品方向：T3 Code 依赖与分发模式**（A 保持依赖 + 引导 + 远程 T3 / B 可选直连 Agent 后端 / C 独立客户端） | **用户已确认方向 A（2026-12-20）**：尽可能用 T3 Code，不自研直连 Agent 后端；复核 T3 server 能力并包装到 Obsidian（见 `DECISIONS.md` D-006、`docs/adr/0010`） | 复核完成：`research/2026-12-20/21-t3-server-capabilities.md`；已决定 loopback 默认 + 显式远程配对（方案 A，不做原生 T3 Connect / 不做直连后端）；落地任务见 BL-050～BL-054 |
| `release.yml` 发布前不跑门禁 / main 无分支保护 | 仓库设置属远端管理操作 | 先落 BL-010 脚本；分支保护/工作流变更需用户确认后 push |

## 已放弃 / 暂缓（记录理由）

- **本地 embedding / ONNX 模型（Smart Connections 式语义检索）**：违反 288 KiB 包门禁与零依赖约束，且引入模型分发/隐私复杂度；改用显式链接/元数据关系 + 标题路径增强。
- **托管 RAG 服务 / 云索引 / 遥测**：违反 Local-first 与隐私承诺（Copilot Miyo 模式不采纳）。
- **默认 YOLO / `bypassPermissions` 权限（Claudian 式）**：与“用户控制写入、绝不跳过审批”冲突。
- **自动把记忆/摘要写入 Vault**：未经显式审批不写笔记；记忆仅保存在插件数据或经用户确认插入。
- **Canvas/Bases 写入、移动端、插件内 MCP 市场、语音、Git Worktree 可视化**：PRD 明确 Out of Scope 或需更高 minAppVersion，暂缓（Bases 只读探索 BL 级以下）。
- **历史上架/0.2.2 版本回溯**：仅在 BL-032 中补齐必要元数据，不重写历史。
