# STATE — 当前研发状态

> 新会话从这里恢复，不要依赖旧对话。最后更新：2026-12-20（第 1 天，迭代 5 完成）

## 概览

- 计划：100 天自主研发（2026-12-20 → 2027-03-29），当前 **第 1 / 100 天**
- 阶段：**迭代 5 完成**；下一轮 = 迭代 6（从第 2 天起）
- 分支：`feat/autonomous-dev`（从 `origin/main` @ `510c56c` 切出，无 upstream 跟踪）
- 产品方向（2026-12-20 用户确认）：**方向 A —— 尽可能使用 T3 Code 作为 Agent 后端，不自研直连 Agent 后端；插件专注 T3 Code 到 Obsidian 的适配层**（详见 `docs/adr/0010`、`DECISIONS.md` D-006）
- 提交（已推送至 **PR #82** https://github.com/sido-meet/T3-Codian/pull/82 ，`feat/autonomous-dev` → `main`，用户 2026-12-20 授权；未合并）：
  - `73a7dfc` `fix(context): report unreadable sources as unavailable`（迭代 1）
  - `76d9c67` `chore(autonomous-dev): bootstrap 100-day autonomous development system`（迭代 1）
  - `3c8d93a` `fix(vault): honor the high-risk toggle when the project path is empty`（迭代 2）
  - `0cb3f17` `docs(readme): correct vault guard, edit, and privacy claims`（迭代 2，BL-001）
  - `4d73a2c` `fix(vault): fail closed for new CLI-fallback threads on overlapping vaults`（迭代 3，BL-049）
  - `06d017b` `feat(remote): add experimental remote T3 Code pairing and RPC connection`（迭代 5，BL-052 phase 1）
  - 迭代 2 的文档/ADR/研究记录提交 `b5df62f`；迭代 3 文档提交 `9e4a979`；迭代 4 文档提交 `ca20fc3`；迭代 5 文档提交见 `git log -1`
- 远程/PR：已创建 [PR #82](https://github.com/sido-meet/T3-Codian/pull/82)（2026-12-20，用户授权推送与建 PR；未合并）；`01c8e80` 时 CI 双平台（ubuntu-latest / windows-latest）已通过；后续文档提交会再次触发 CI

## Checkpoint（均已验证）

### 迭代 1（已完成）
- [x] 环境与仓库审计；从 `origin/main` 切出 `feat/autonomous-dev` 并取消 upstream
- [x] 建立 `CLAUDE.md`、3 个 Skills、4 个 Subagent 定义、Hooks、`docs/autonomous-dev/` 持久化记忆、调度器脚本（计划任务**未注册、未启用**）
- [x] 20 个具名子 Agent 调研波次 → 20 份报告（`research/2026-12-20/01–20`）；R1-02 Context Pack `unavailable` 修复 + 独立审查/QA 复核

### 迭代 2（已完成）
- [x] **BL-001 README/zh-CN 真相修正**（`0cb3f17`）：重叠 Vault 阻止规则、解锁路径（仅 Vault 根重叠 + 高风险插件开关）、Agent 写入 vs 用户主动插入、`data.json` 持久化字段（含路径键/`selectionExplicit`）、Skills 面板 lstat 检查与写入披露、移除 `decisions/openQuestions` 宣称、RPC/CLI 默认权限差异、FAQ 步骤与术语；英中各 8 处一致
- [x] **高风险开关空路径修复**（`3c8d93a`）：`threadBlocksSending` 空 `projectPath`（默认 Vault 根）分支遵守 `allowVaultNonApproval`；新增 sidebar-view 锁定/解锁回归测试（先红后绿）
- [x] 独立复核：研究员对照源码两轮复核（P0 = 5→0）、Reviewer **approve**、QA **pass**（Medium 关闭）
- [x] 最终门禁（PowerShell，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **36 文件 / 299 用例全过**，**87.32% Stmts / 79.96% Branch / 89.86% Funcs / 87.32% Lines**；build 通过 `main.js` **274,387 B** < 294,912 B（余量 20,525 B）；version 0.3.2
- [x] **T3 Code server 能力复核**（响应用户方向确认）：`research/2026-12-20/21-t3-server-capabilities.md`（131 行，来源为上游 `main@5a7fa2fb`、官方文档、本机 t3 0.1.18-nightly 只读实测）；写入 `docs/adr/0010-t3-code-backend-adaptation-direction.md`（Accepted）与 `BACKLOG.md` BL-050～BL-054
- [x] 本地 commit（未 push）；工作区干净

### 迭代 3（已完成）
- [x] **BL-049 修复**（`4d73a2c`）：CLI 降级 + 重叠 Vault + 非高风险时，新会话 fail-closed（视图禁用发送 + 准确横幅/按钮 title/权限 Chip「受限」/弹层/工作区标签；`T3BackendManager.executeSend` 抛出 `VaultSecurityError` 第二道防线）；已有 `approval-required` CLI 线程仍可发送；高风险开关可解锁；`resolveStatusBanner` 支持 `blocksVaultMessage` 并在 `fallback-cli` 保留重试
- [x] 独立 Reviewer 首轮 approve-with-fixes（fallback-cli 重试回归、权限 Chip/弹层展示失真、测试缺口、私有主机/IP 脱敏、文档同步）→ 全部修复；QA 复核未在提交前返回（主协调者已独立复跑门禁）
- [x] 最终门禁（PowerShell，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **36 文件 / 300 用例全过**，**87.40% Stmts / 80.15% Branch / 89.89% Funcs / 87.40% Lines**；build 通过 `main.js` **276,413 B** < 294,912 B（余量 18,499 B）；version 0.3.2
- [x] README/zh、CHANGELOG `[Unreleased]` 同步；`SCHEDULER.md` 增加预算档位表（保守 $1.5/$4、标准 $4/$10、积极 $8/$20）
- [x] 本地 commit（`4d73a2c` + 文档提交）；用户已授权推送与创建 PR

### 迭代 5（已完成）
- [x] **BL-052 phase 1 远程连接 MVP**（`06d017b`）：`src/t3/remote.ts`（回环或显式 https origin 校验、`isLoopbackOrigin`/`isRemoteServerUrl`、配对 URL/t3code 链接/12 位码解析、远程错误分类）；discovery 远端 descriptor（5s 超时、无本机 runtime 文件）；auth 远端禁本机 CLI 签发/续期、配对码 4xx 可诊断文案；backend-manager 远端 RPC 失败/重连耗尽不降级 CLI、CLI-only 拒绝远端、远端 workspaceRoot 不入本机路径逻辑、配对 URL origin 覆盖流；rpc-backend 跳过本机 CLI 上下文/撤销、provider refresh 不带 cwd、要求显式 projectId；settings UI https 地址与配对 URL/码入口、配对后刷新表单；view 远程配对状态重置与严格成功判定；README/zh 远程（实验性）章节与隐私披露、CHANGELOG `[Unreleased]`
- [x] 独立复核：QA **pass-with-gaps**（低项：畸形 `%` 解码已修；补远程 401 续期单测；远程文案本地→远程；真实 HTTPS/WSS/Obsidian 未实测）；Reviewer 首轮 **approve-with-fixes**（F1–F8：瞬时断线保留内存会话、设置页陈旧回写、隐私披露矛盾、远程错误分类、远端 workspaceRoot 隔离、回环覆盖流、配对状态重置、解析/边界）→ 全部修复，复审 **approve**（残余低风险见迭代 5 遗留观察）
- [x] 最终门禁（PowerShell，2026-12-20）：typecheck 0；lint 0；lint:obsidian 0 errors / 1 既有 warning；test:coverage **37 文件 / 316 用例全过**，**87.39% Stmts / 80.50% Branch / 90.07% Funcs / 87.39% Lines**；build 通过 `main.js` **282,801 B** < 294,912 B（余量 12,111 B，4.1%）；version 0.3.2
- [x] 本地 commit（`06d017b` + 文档提交）；待推送 PR #82

## 迭代 4（已完成）
- [x] **BL-050 双机远程连接 spike**（`research/2026-12-20/22-t3-remote-spike.md`）：`t3 pair --tailscale --tailscale-serve-port 10000 --ttl 5m --scope orchestration:read --scope orchestration:operate` 起临时 Tailscale Serve；从 Ubuntu 第二机实测 descriptor（协议 2）→ `/oauth/token`（200，Bearer，scope 收窄为 `orchestration:read orchestration:operate`，expires_in≈30 天）→ `/api/auth/session`（authenticated/scopes 一致）→ `websocket-ticket/rpc` → `wss /ws` 101（TLSv1.3）
- [x] 关键发现：两台机器分属不同 tailnet（MagicDNS 不可解析、tailnet 双向不可达），真实 tailnet 直连未验证；改用 SSH 反向隧道 + 正确 SNI/Host 完成跨机 TLS/协议验证；同 tailnet/双向共享 + MagicDNS 是 BL-052 前置条件
- [x] 清理完成：`tailscale serve --https=10000 off` 后 status JSON 与操作前逐字节一致；`t3 auth session revoke` 撤销 `T3-Codian-spike` 会话并复查；删除含配对码/token 的临时文件；未改源码/测试
- [x] PR #82 CI（ubuntu-latest / windows-latest）通过（head `01c8e80` 时）；本轮文档提交后再次触发 CI

## 下一步操作（供下一会话直接执行）

1. `git fetch origin`，确认 PR #82 最新提交的 CI 状态（`pull_request_read` include checks / `gh pr checks 82`）；`node scripts/autonomous-dev/runner.mjs status`；检查 `origin/main` 是否有新提交。
2. **迭代 6 候选**：
   - **BL-002（33.33）**：`deploy-obsidian.ps1` 默认拒绝真实 Vault，要求显式 `-AllowRealVault`（或强制 `-VaultPath`）。
   - **BL-003（30.00）**：上手文档补全（T3 Code 获取/Agent 登录/协议 v2 版本要求/自检清单/issue 模板版本 `0.6.2`）。
   - **BL-051（10.80）**：只读服务状态检测与引导（`t3 status --json`、`server-runtime.json` 的 `serviceManaged`/`connectTunnel`），只给可复制命令、不代管安装/启动。
   - **BL-004/BL-005（各 25.33）**：配置错误横幅“打开设置”；贡献表面修复（英文 CONTRIBUTING、去 `file:///`、SECURITY.md、PR 模板补 `lint:obsidian`）。
   - **BL-055（10.80）**：远程模式实机验证与偏好收尾（同 tailnet/双向共享 + 隔离 Obsidian 验证 https/wss；依赖用户调整 Tailscale 共享）。
   - 之后：BL-006 Plan 模式入口、BL-012 标题祖先链、BL-022 只读检索契约、BL-049 已修等。
3. 每轮流程严格按 `.claude/skills/autonomous-dev/SKILL.md`：20 子 Agent（按任务规模调整波次）+ 独立 Reviewer/QA + 门禁 + 更新 STATE/journal/BACKLOG/EVALUATION + 本地 commit + 推送到 `feat/autonomous-dev`（PR #82）。
4. 第 7 天（2026-12-26）生成周报 `weekly/2026-W52.md` 并重新审视方向；第 100 天（2027-03-29）写 `FINAL.md` 并停止调度。

## 阻塞事项

- Issue #60（原生工具桥）：上游 `thread.create` 仍不能内联外部 MCP / toolProvider；路径 2（项目级 `mcpServers` + `tools.list` 可用，插件随包只读 stdio MCP server，由用户显式登记）见 BL-026，尚未 spike。
- PR #67（secret scanning gate）与 `main` 冲突（CONFLICTING/DIRTY）；`main` 无 secret-scan/分支保护；`release.yml` 发布前不跑门禁（BL-010 待做）。
- 桌面实机验证缺口（隔离 Vault playbook 见 `research/2026-12-20/15-runtime-verification-capability.md`，尚未执行）；仓库无 `test-vault/` 模板；`docs/images/` 无真实截图。
- 社区插件目录：`t-three-codian` 草稿等待审核方重新扫描，提交动作归用户。

## 待用户授权 / 待确认（不要自行执行）

| 事项 | 需要的授权 | 状态 |
| --- | --- | --- |
| 推送 `feat/autonomous-dev` 分支 / 创建 PR | 推送远程与 PR 操作 | **已完成（用户授权后）**：分支已推送，PR [#82](https://github.com/sido-meet/T3-Codian/pull/82) 已创建（未合并） |
| 合并开放 PR #67 | 用户独占的 PR 合并权 | 待用户处理；与 main 有冲突 |
| 启用 Windows 计划任务 `T3-Codian-AutonomousDev` | 安装并启用长期后台调度任务 + 预算档位确认 | 脚本/单测/试运行/风险说明已完成（`SCHEDULER.md` §8 列出三档）；等待用户选择档位并确认启用 |
| 提交 Obsidian 社区插件目录审核 | 用户 Obsidian 账号 + 发布权限 | 待用户处理 |
| 打 tag / 发布新版本 | 用户独占发布权（AGENTS.md §12） | 未计划；当前为 0.3.2 + `[Unreleased]` |
| BL-050 双机/Tailscale 实机 spike | 真实 tailnet 直连需用户把两台设备加入同一 tailnet 或双向共享并启用 MagicDNS | **spike 已完成（R4-01）**：经 SSH 隧道验证协议链路；临时 Serve 映射/会话/临时文件已清理；同 tailnet 验证留待用户调整 Tailscale 共享后再做 |
| 产品方向：T3 Code 依赖 | **已确认方向 A（2026-12-20）**：坚持 T3 Code 后端 + Obsidian 适配层，不自研直连后端 | 已决；记录在 `docs/adr/0010` 与 `DECISIONS.md` D-006 |

## 团队与工具

- 迭代 1：20 个具名子 Agent 调研波次 + 独立 reviewer/qa；迭代 2：3 个具名子 Agent（researcher 事实核查、reviewer、qa）+ 1 个 researcher（T3 server 能力复核），全部经 `SendMessage` 复核 delta。
- 报告归档：`docs/autonomous-dev/research/2026-12-20/`（01–21）。
- 调度器：`scripts/autonomous-dev/`；操作手册与风险说明：`docs/autonomous-dev/SCHEDULER.md`。
- 运行时状态：`.autonomous-dev/`（gitignored）；基线日志已移至 `.autonomous-dev/baseline/`。

## 迭代 5 遗留观察（非阻塞）

- **远程模式验证缺口**：单元测试/mock 覆盖了 origin 校验、配对 URL 解析、远程禁本机 CLI/降级、显式 projectId、错误分类；真实同 tailnet HTTPS/WSS 与 Obsidian Electron 渲染层的 CORS/证书/混合内容行为尚未实测（BL-055）。真实 tailnet 直连仍需用户把两台设备放入同一 tailnet 或双向共享并启用 MagicDNS。
- **包体余量**：`main.js` 282,801 B，余量 12,111 B（4.1%）；后续功能需继续控制体积（ADR-0009 门禁 288 KiB）。
- Branch 覆盖率 80.50%（已达标）；BL-008（统一覆盖率门禁 + 基准输出 p95）仍待做。
- 调度预算三档仍待用户确认并启用计划任务（计划任务未注册）。
- PR #82 未合并；合并前建议完整分支 QA 与用户审阅。
- 远端 Bearer 会话约 30 天且仅内存；重载 Obsidian 需重新配对；401/续期失败会要求重新配对（不回落本机 CLI）。
- 复审残余低风险：远端重连耗尽尚未区分 401 提示重新配对；`view.pairWithCode` 远端 success/failure 缺专门测试；首次远端发现失败且 remote 尚未置位时的清理/文案走本地分支；Electron `ERR_CONNECTION_REFUSED` 落兜底分类。归入 BL-055/后续小修。

## 迭代 4 遗留观察（非阻塞）

- **Tailscale 拓扑**：T3 主机与 Ubuntu 第二机不在同一 tailnet（仅单向共享可见）；`t3 pair --tailscale` 的配对 URL 依赖 MagicDNS，跨 tailnet 客户端会 DNS 失败。BL-052 要实现明确错误提示；真实 tailnet 直连需用户在 Tailscale 管理端调整共享/同尾网。
- T3 Code 协议 v2 是第三方客户端“事实可用但无官方兼容承诺”（`@t3tools/contracts` private；nightly 会漂移）；远程连接须按 ADR-0010 与 22 报告实施。
- 跨机模式（远程 T3 Code）下 Agent 只能访问主机文件系统，本地 Vault 只能通过 Context Pack 文本与本地 `t3c-edit` 审批交互——必须在远程 MVP 文档/设置中明示。
- Branch 覆盖率 80.15%（已达标）；BL-008（统一覆盖率门禁 + 基准输出 p95）仍待做。
- `main.js` 余量 18,499 B（6.3%）；调度预算仍待用户确认三档并启用计划任务。
- 迭代 3 的 QA 代理被停止（超时未返回）；PR #82 合并前建议做一次覆盖整分支的独立 QA/审查（下一轮安排）。
