# 测试套件质量与覆盖缺口审计（第 1 轮，2026-12-20）

## 1. 范围与方法 / 实测结果

- 基线：`origin/main` `510c56c`，分支 `feat/autonomous-dev`；审查 `tests/` 全部 35 个测试文件、`vitest.config.mts`、`tests/setup.ts`、`tests/__mocks__/obsidian.ts` 及相关 `src/` 契约；未修改源码/测试/配置，未提交。
- 亲自验证（PowerShell 7）：`npm run test:coverage` → 35 文件 / 263 用例全过，22.57s；总覆盖 87.25% Stmts / 79.63% Branch / 89.86% Funcs / 87.25% Lines；`sidebar-view.test.ts` 单文件 8.49s（占测试时间主要部分）。与主协调者基线一致。
- 亲自验证（Git Bash）：`cd /e/Projects/T3-Codian && npm run test:coverage` 可稳定复现阈值失败（退出非 0）。coverage JSON 中同一文件出现双条目，如 `E:\Projects\T3-Codian\src\context\context-pack.ts` 与 `e:\Projects\T3-Codian\src\context\context-pack.ts`（后者 0%），导致 `src/context.ts` 统计降至 35.84% 并触发 100% 阈值错误。根因（源码确认 + 机制推测）：Git Bash 的 cwd `/e/...` 与 Node/V8 脚本 URL 的真实盘符 `E:\` 大小写不一致，vitest coverage 路径归一化未统一盘符大小写，产生 0% 重复条目；未能进一步定位 vitest 内部具体函数。
- 文档对照：`docs/autonomous-dev/GOAL.md:30` 要求总覆盖 ≥86% Stmts / ≥80% Branch；实测 Branch 79.63% 已低于目标，但 `vitest.config.mts:18-21` 只配置了 2 条 per-file 100% 阈值，未设全局阈值，因而 `test:coverage` 仍绿灯（亲自验证 + 文档描述）。
- 未跟踪文件 `tests/autonomous-dev-policy.test.ts` 在本审计期间由其他 Agent 并发出现，未纳入上述 35/263 基线，也未读取/修改。

## 2. 覆盖缺口表（数据来自 PowerShell v8 coverage 报告）

| 模块 | Stmts / Branch / Funcs | 主要未覆盖行为（file:line） | 证据等级 |
|---|---|---|---|
| `src/ui/confirm-modal.ts` | 6.38 / 100 / 0 | `open/onOpen/onClose/finish`（12-20,23-61）全部未执行；`confirmWithModal` 在测试中被整体 mock | 亲自验证 |
| `src/ui/edit-audit-modal.ts` | 6.45 / 100 / 0 | 整个模态框（6-36）：空态、审计行渲染、关闭 | 亲自验证 |
| `src/t3/connection.ts` | 66.66 / 65 / 81.81 | URL 回环校验（3-11）、HTTP 错码/网络异常（36-42）、discover 协议版本（48-49）、pair 凭据校验（67-68）、`projects()`（96-107）、`open()` 超时/中断（109-121）；`src/` 内无其他模块引用（疑似遗留死代码） | 亲自验证 + 源码确认 |
| `src/ui/ObsidianT3CodeView.ts` | 82.07 / 73.65 / 85.25 | 编辑审批 UI 闭环 `openEditReview`/审计写入/离线写锁（4775-4850）、消息行 copy/insert 操作（4754-4772）、mention 锚点（3243-3252）、knowledge binding 与上下文刷新（3534-3900）、历史/回放相关（1207-1328,1905-1999,4905-4973） | 亲自验证 |
| `src/main.ts` | 75.62 / 88 / 70.83 | `sanitizeEditAuditLog`（26-44）、`getEditAuditLog/appendEditAudit`（126-133）、`view-edit-audit` 命令（182）、持久化串行链（65-68,113-124,131-133）、unload/reveal 错误分支（203-243） | 亲自验证 |
| `src/editing/apply.ts` | 87.56 / 75.32 / 100 | 非 FileSystemAdapter 拒绝（30-31）、目标缺失（65-66）、`replace-selection` 全部守卫与写入（91-93,140-149）、`create-note` 已存在（124-125）、回滚失败提示（190-191）、未知 kind（198）、父路径被文件占用（212-213） | 亲自验证 |
| `src/editing/proposals.ts` | 92.69 / 76.29 / 94.73 | 57-64,73,117-118,148-149,274-275,314-321；`tests/editing.test.ts` 无 `replace-selection`/`complete-section` 用例（grep 仅 update-properties/create/insert） | 亲自验证 + 源码确认 |
| `src/skills/install.ts` | 78.88 / 63.15 / 100 | 23-24,31-32,35-36,39-40,63-64,75-76,82-86,95-97；4 个符号链接安全测试遇 EPERM/EACCES 直接 `return` 通过（`tests/skill-install.test.ts:33-37,46-50,61-65,78-83`） | 亲自验证 + 源码确认 |
| `src/t3/rpc-backend.ts` | 88.06 / 74.32 / 96.87 | 重同步中 snapshot-required/迟到快照（625-660）、连接被替代/清理（733-824）、server/project 增量事件（435-493）、`onThreadReady` 失败吞掉（1034）、无 runId 停止报错（1067-1068）、多个边界（176-315,864-1004） | 亲自验证 |
| `src/settings-tab.ts` | 92.17 / 85.71 / 100 | 31,77-79,96-98,113-114（保存/配对/状态文案分支） | 亲自验证 |
| `src/t3/auth.ts` | 87.5 / 79.38 / 88.23 | 46-47,70-86,92-102,107-108,120,163-168,215-216（缓存/吊销/错误分支） | 亲自验证 |
| `src/t3/cli.ts` | 82.09 / 83.13 / 80 | 36-74,133,194-195（CLI 命令封装错误路径） | 亲自验证 |
| `src/context/obsidian-index.ts` | 85.4 / 76.25 / 95 | 36-40,75-77,134,178,214,251-273,313-314,360-371 | 亲自验证 |
| `src/t3/protocol-v2.ts` | 95.11 / 77.31 / 94.28 | 574-594,655-661,834-867,999 等异常/未知事件分支 | 亲自验证 |
| `src/ui/edit-review-modal.ts` | 89.85 / 62.16 / 80 | onClose（49-50）、update-properties 属性渲染（62-66）、create-note 链接提示（68-72）、失败提示（141,143） | 亲自验证 |

## 3. 发现的薄弱点与风险（按严重度）

**High**

1. **编辑审批与审计的 UI 闭环完全未测（数据安全核心承诺）**：`openEditReview`（`src/ui/ObsidianT3CodeView.ts:4775-4840`）包含 prepare/apply/reject/fail、审计日志、知识产出、离线写锁（4842-4850）均 0 覆盖；`EditAuditModal` 与 `main.ts` 审计清洗/追加 0 覆盖；`confirm-modal.ts` Funcs 0%。`GOAL.md:17-18` 的“知情审批/不静默改写”缺少可执行回归网。证据：亲自验证。
2. **核心编辑类型 `replace-selection` / `complete-section` 无任何测试**：`applyPreparedEdit` 选区替换分支（`src/editing/apply.ts:139-149`）及「Ctrl+Z 可撤销」承诺（`src/ui/edit-review-modal.ts:141`）只有文案，未验证选区变化中止、编辑器缺失拒绝、成功替换路径。证据：亲自验证 + 源码确认。
3. **覆盖门禁与目标不一致且可被环境误报**：实测 Branch 79.63% < `GOAL.md:30` 的 80% 目标；`vitest.config.mts:18-21` 无全局阈值，只守 3 个文件；Git Bash 盘符大小写重复条目导致合法的 100% 文件报 35.84%/44.97% 失败（亲自验证）。本地与 CI（`ci.yml:46`）使用不同 shell 会得到相反结论。
4. **Obsidian mock 与实现契约缺口，使模态框“不可测”**：`tests/__mocks__/obsidian.ts:292-307` 的 `Setting` 无 `setCta()`，但 `src/ui/confirm-modal.ts:42` 调用它；`Modal` 在无 `document` 时的回退 `contentEl`（`tests/__mocks__/obsidian.ts:83`）只有 `empty/addClass`，缺少 `edit-audit-modal.ts:13,15,18,23-29` 使用的 `addClass/createEl/createDiv/createSpan`。证据：源码确认 + 亲自验证（0% 覆盖）。

**Medium**

5. **Windows 路径与安全测试存在静默跳过与空白**：`tests/skill-install.test.ts:33-37,46-50,61-65,78-83` 在无法创建符号链接时 `return`，测试仍显示绿色；`tests/workspace.test.ts:4-9` 仅测 POSIX 路径，未测 Windows 盘符大小写、混合分隔符、UNC、尾部斜杠、`..` 段；`apply.ts` 的 `assertVaultTarget`（27-33）无 symlink 越界测试。证据：源码确认。
6. **真实计时器等待带来 flaky 风险**：`tests/sidebar-view.test.ts:2172`（80ms）、`:2411`（420ms，且依赖快照节流定时器）、`:2898`（20ms），`waitUntil` 轮询 60×5ms（498-504）；`tests/cli-backend.test.ts:138` 在 `pollIntervalMs:500` 下用默认 1s 的 `vi.waitFor`；`tests/rpc-backend.test.ts:866,900,924,926` 用 30/5/1/15ms 真实 sleep 驱动并发竞态；`tests/mock-server-e2e.test.ts:379-408` 服务端 `setTimeout(i*5)` 流式分片配合 4s `vi.waitFor`。证据：源码确认（未做多轮压力复跑）。
7. **性能基准阈值宽松且依赖机器负载**：`tests/obsidian-index.test.ts:176-219` 5000 笔记仅用极简 frontmatter/空链接，p95 阈值 500/1000ms；`tests/retrieval.test.ts:98-117` 5000 条合成 metadata 记录 p95 <200ms。未包含大正文、反链密度、长会话（数百消息/多标签页）场景。证据：源码确认。
8. **偏弱断言与过度 mock**：`tests/auth.test.ts:198-202` 末尾 `.catch(() => 'checked')` 无任何断言，等价冒烟；`tests/sidebar-view.test.ts:21-27` 将 `confirmWithModal` 固定为 `true` 且全文件无覆盖取消/关闭路径，确认框用户拒绝分支未测；`tests/sidebar-view.test.ts` 3464 行、90 处 `as unknown as` 访问私有字段/内部实现，且与 `edit-review-modal.test.ts:12-72`、`markdown.test.ts` 各自维护 3 套 Fake DOM，重构脆弱、维护成本高。证据：亲自验证（grep）+ 源码确认。
9. **遗留模块消耗信任**：`src/t3/connection.ts` 未被 `src/` 引用（grep），其回环 URL 校验与 401/403 映射失败路径大多未测（66.66%）；要么补测要么删除/标注 deprecated。证据：亲自验证 + 源码确认。

**Low**

10. `src/t3/rpc-backend.ts` 重同步/连接替代/停止无 runId 等失败分支未覆盖（88.06% / Branch 74.32%，清单见上表）；`settings-tab.ts` 保存失败/配对失败反馈未测。证据：亲自验证。
11. `tests/setup.ts:8-11` 全局 `window.confirm = () => true`，可能掩盖对宿主原生确认框的依赖；`tests/__mocks__/obsidian.ts:105-118` 的 `MarkdownRenderer` 只模拟标题/段落，真实渲染安全只能靠 `sanitizeUntrustedMarkdown/hardenRenderedMarkdown` 单元测试间接保证。证据：源码确认。

## 4. 建议 BACKLOG 任务（评分 1–5；Priority = 用户价值 × 影响范围 × 证据可信度 × 定位契合度 / (开发成本 + 维护成本 + 风险)）

| # | 任务 | 用户价值 | 影响范围 | 证据可信度 | 定位契合度 | 开发成本 | 维护成本 | 风险 | Priority |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 统一覆盖门禁：`vitest.config.mts` 增加全局 ≥86% Stmts/≥80% Branch 阈值并修复/文档化 Git Bash 盘符大小写问题（或固定 PowerShell/CI 命令），同步修正 `GOAL.md` 指标口径 | 4 | 5 | 5 | 5 | 2 | 1 | 1 | **125.0** |
| 2 | 直接测试 `confirm-modal.ts` 与 `edit-audit-modal.ts`（确认/取消/关闭/异常/空态与行渲染），补齐 `obsidian.ts` mock 的 `setCta()` 与 DOM 契约 | 5 | 3 | 5 | 5 | 3 | 1 | 1 | **75.0** |
| 3 | 补全编辑写入闭环：`replace-selection`/`complete-section` 正常与中止路径、`applyPreparedEdit` 未覆盖分支、`openEditReview` UI 接线/离线写锁/审计失败提示、`main.ts` 审计清洗与持久化 | 5 | 4 | 5 | 5 | 4 | 1 | 1 | **83.3** |
| 4 | 补全 Windows 路径安全测试：`workspace.ts` 盘符大小写/UNC/混合分隔符，`apply.ts` 符号链接越界，取消 `skill-install` 测试静默早退（显式 skip 标注或平台可控 fixture） | 5 | 3 | 4 | 5 | 3 | 1 | 1 | **60.0** |
| 5 | 去 flaky：用 fake timers/显式事件栅栏替换真实 sleep 与 1s `waitFor`；性能断言改为多轮取中位/Warmup 或标注 perf 专用脚本，避免普通单测受负载抖动 | 4 | 4 | 5 | 4 | 3 | 1 | 2 | **53.3** |
| 6 | 补测 `rpc-backend.ts` 重同步/连接替代/停止失败分支与 `connection.ts` 失败路径；确认 `T3Connection` 去留（删除或补全并标注） | 4 | 3 | 5 | 5 | 4 | 2 | 2 | **37.5** |
| 7 | 增加长会话（数百消息/多标签）与真实大 Vault（含正文/反链密度）基准守卫，并随 `sidebar-view` 拆分评估是否降低 8.5s 单文件耗时 | 3 | 4 | 4 | 4 | 3 | 2 | 2 | **27.4** |

建议顺序：1（门禁先可信）→ 3（数据安全最高价值）→ 2 → 4 → 5 → 6 → 7；其中 #3/#4 的失败用例遵循 AGENTS.md 铁律 6 先红后绿。

## 5. 未验证问题

- 未在 Ubuntu CI 或多次重复/高负载下运行套件，flaky 频率与性能阈值稳定性仅为源码静态判断（未实测）。
- 未在无符号链接权限的 Windows 账号下复跑 `skill-install.test.ts`，无法确认本机 4 个安全用例实际执行还是 EPERM 早退。
- Git Bash 盘符重复条目的 vitest 内部触发点未逐行调试确认，仅实测 JSON 双条目与阈值错误。
- 未查证 `T3Connection` 是否存在外部/历史兼容用途，仅确认当前 `src/` 无引用。
- 未在真实 Obsidian 桌面环境手动验证编辑审批/审计模态框行为；本审计只做静态与自动化测试审查。
- 未评估并发出现的 `tests/autonomous-dev-policy.test.ts` 内容与归属，不纳入本次结论。
