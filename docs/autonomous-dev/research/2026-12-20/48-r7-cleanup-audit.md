# 48 — Round 7 评测残留清理独立审计（minimax-run-1 / minimax-run-qa）

- 日期：2026-12-20；审计者：`r7-cleanup-auditor`；工作树 `feat/autonomous-dev`（基线 `48e6126` + Round 7 未提交文件）。
- 问题：Round 7 评测运行是否在 T3 server 与本机临时目录留下项目、会话、临时目录或凭据文件残留？
- 方法：只读检查 `.autonomous-dev/eval/`、`os.tmpdir()`、`t3 auth session list --json`（只输出匹配 `^t3-codian-(eval|cleanup-audit)` 的条目/计数，不展示其他客户端元数据）、`GET /api/projects`（回环 `http://127.0.0.1:3773`，短时 `--scope orchestration:read --ttl 5m --label t3-codian-cleanup-audit` 会话，`finally` 中按 id 撤销）。未改源码/配置，未读写真实 Vault，未打印 token。
- 证据等级：`[亲自验证]` 本机实测；`[源码确认]` 文件行号；`[文档描述]`；`[推测]`。

## 1. 结论

**Verdict：`clean`（QA 完成后最终态）**。两份报告 `cleanup` 五项全 `true`、`errors: []`；独立复查 0 个 eval/audit 标签活跃会话、0 个 `t3-codian-eval-*` 临时目录、`/api/projects` 10 个项目中 0 个匹配 `t3-codian-eval`/`t3-codian-cleanup-audit`/`eval probe`；`.autonomous-dev/eval/` 仅 2 份报告 + 5 个探针脚本，无凭据文件。

> 时效说明：首次探测恰逢 QA 评测运行中（`minimax-run-qa.json` 起始 `09:11:28.205Z`，写盘 `09:11:48.710Z`），瞬时观测到项目 `<transient-project-title>`（id 前缀 `<transient-project-id>`）与 1 个 eval 标签会话；QA 结束后复查（`09:13:02Z`）均为 0。结论以 QA 完成后复查为准。

## 2. 逐项检查

### 2.1 报告 cleanup 字段（`.autonomous-dev/eval/*.json`）

| 报告 | generatedAt（= 评测开始，`t3-eval.mjs:2872`） | durationMs | ok | cleanup | errors |
| --- | --- | ---: | --- | --- | --- |
| `minimax-run-1.json` | 2026-12-20T09:00:12.108Z | 22417 | true | 五项全 `true` | `[]` |
| `minimax-run-qa.json` | 2026-12-20T09:11:28.205Z | 20493 | true | 五项全 `true` | `[]` |

- cleanup 五项：`projectRemoved`、`projectVerified`、`sessionRevoked`、`sessionVerified`、`tempDirRemoved`。[亲自验证]
- 两份 JSON 均**不含** `sessionId`、`projectId`、临时目录路径；仅含场景 `threadId`（run-1：`<run1-thread-id>`、`<run1-tool-thread-id>`；qa：`<qa-kv-thread-id>`、`<qa-tool-thread-id>`）及 provider/run 标识。[亲自验证]
- `minimax-run-qa.json` 于审计期间出现（写盘 mtime `18:11:48.710 +0900` = `09:11:48.710Z`，约 = 起始 + 20.5s）；内容为独立 QA 运行（sha256 与 run-1 不同），非 run-1 副本。[亲自验证 + 源码确认 `t3-eval.mjs:3631`]
- 报告在清理完成后才组装并写盘（`report.cleanup` 于 `t3-eval.mjs:3119-3125` 赋值，`:3631` `writeFileSync`），故 `generatedAt` 为开始时刻、文件 mtime 晚约 20s（`09:11:28.205Z + 20493ms = 09:11:48.698Z`，与 mtime 09:11:48.710Z 相差 12ms 为写盘耗时）。[源码确认 + 亲自验证]

### 2.2 会话（`t3 auth session list --json`，返回数组）

- 探测前：总数 2，eval/audit 标签 0。[亲自验证]
- QA 运行中（首次探测）：总数 3，eval/audit 标签 1；`<redacted-session-id>…` 不在列表；本次审计会话 `<audit-session-1>` 已撤销且不在列表。[亲自验证]
- `09:12:09Z`、`09:13:02–09:13:28Z` 与最终复查 `09:16:35Z`：总数 2，`^t3-codian-(eval|cleanup-audit)` = 0；`<redacted-session-id>` 不在列表。[亲自验证]
- QA 运行中看到的 1 个 eval 标签会话属运行期的**预期瞬态**（评测开始即签发会话、结束即撤销），非泄漏；QA 运行自身的 sessionId/projectId 无落盘记录，只能以「QA 完成后 0 个 eval 标签会话 + 0 个 eval 项目 + 报告 `sessionVerified: true`」三方佐证，属间接证据。[亲自验证 + 源码确认]
- 审计自身会话 `<audit-session-1>`、`<audit-session-2>` 均在 `finally` 中按 id 撤销（`t3 auth session revoke`）并在 list 中确认不存在；剩余 2 个会话 label 非 `t3-codian` 前缀（长度 15/7），未触碰、未进一步查看。[亲自验证]
- 特定 sessionId 可提取性：harness 仅在 stderr 打印 `cleanup-hint: projectId=… sessionId=… tempDir=…`（`t3-eval.mjs:3084-3086`）；`.autonomous-dev` 内无保存的 runner stdout/stderr（`grep -rIl` 仅命中脚本/报告）。故 `<redacted-session-id>…` 只能以「当前活跃列表不含该 id」+ 报告 `sessionVerified: true` 佐证。[源码确认 + 亲自验证]

### 2.3 临时目录

- `os.tmpdir()`（`%TEMP%`）共 1872 项，`^t3-codian-eval-` = 0（审计开始与 `09:13:02Z` 两次均 0；`C:/Temp` 0；`C:/Windows/Temp` 读取 EPERM 未验证）。[亲自验证]
- 唯一 `t3-codian*` 项为 `t3-codian-issues`（目录，6 项，mtime 2026-12-18T08:27:39Z），早于 Round 7，非评测残留（harness 固定前缀 `t3-codian-eval-`，`t3-eval.mjs:3042`）。[亲自验证 + 源码确认]

### 2.4 / 2.5 `/api/projects` 与探针项目

- 短时会话：`/api/auth/session` 200；`/api/projects` 200 `application/json`，shape `{projects, updatedAt}`；entry 外层 16 键，含 `id,title,workspaceRoot,…`。[亲自验证]
- 最终 `09:13:02.603Z`：10 项；原始响应文本正则计数 `t3-codian-eval`=0、`t3-codian-cleanup-audit`=0、`eval[\s_.-]*probe`=0；结构化字段（`title/name/path/workspaceRoot` 等，外层与嵌套 `project`）0 匹配 → 无评测项目，也无 `T3-Codian Eval Probe` / `eval probe` 项目。[亲自验证]
- QA 运行中快照：11 项，1 匹配 `{idPrefix: <transient-project-id>, title: <transient-project-title>, pathBasename: <transient-temp-dir>}`；时间戳 `1797757888932` = `09:11:28.932Z`，与 QA 运行窗口一致，QA 结束后消失。[亲自验证]
- 探针脚本 `probe-tool.mjs:112-117` 仅在既有项目下创建标题 `eval tool probe` 的线程；5 个探针脚本均未调用 `project add`/`project remove`。[源码确认]

### 2.6 `.autonomous-dev/eval/` 与 git 忽略

- 7 个文件：`minimax-run-1.json` 8,041 B、`minimax-run-qa.json` 8,041 B、`probe-config.mjs` 4,380 B、`probe-thread.mjs` 1,899 B、`probe-tool.mjs` 8,989 B、`respond.mjs` 6,312 B、`show-thread.mjs` 2,239 B；无子目录、无 token/ticket/secret 命名文件。[亲自验证]
- 凭据模式扫描（`Bearer …`、`sk-…`、`token=…`、`wsTicket=…`、JWT、`-----BEGIN`）：7 个文件均 0 行；JSON 长字符串仅为 `prompt/id/requestId/command/quotaNotice`。[亲自验证]
- `.gitignore:73` `/.autonomous-dev/`；`git check-ignore -v` 命中 `.autonomous-dev`、`.autonomous-dev/eval` 及两份 JSON；`git status --short` 无 `.autonomous-dev` 条目（仅 Round 7 文档/脚本/测试）。[亲自验证]

## 3. 手动清理命令（本次无需执行）

若复查发现残留，按 harness 清理顺序（`t3-eval.mjs:2921-3015`）手工处理（`t3` CLI 位于 `~/.t3/bin/t3.cmd`，Git Bash 用 `cmd //c`）：

```powershell
t3 project remove <projectId> --force
t3 auth session revoke <sessionId>
Remove-Item -Recurse -Force (Join-Path $env:TEMP '<t3-codian-eval-…>')
```

## 4. 关键结论

- QA 完成后最终态 `clean`：报告 cleanup 全 `true` + 会话/项目/临时目录三项独立实测均 0 残留。[亲自验证]
- 审计曾与 QA 运行重叠：`09:11:28–09:11:48Z` 窗口内存在瞬时项目 `<transient-project-title>` 与 1 个 eval 会话，结束后被 harness 自行清除；残留审计必须在 QA 报告落盘后进行，否则会误报 `residue-found`。[亲自验证]
- `cleanup-hint` 只写 stderr、不落盘，报告 JSON 不含 session/project/temp 标识；独立审计只能以「活跃列表/项目中不存在」对账，无法按 id 精确核对。[源码确认 + 亲自验证]
- 审计自身两个短时会话均已撤销并验证不在列表；剩余 2 个非 eval 标签会话未触碰。[亲自验证]
- 评测目录仅报告 + 探针脚本、无凭据文件；`.autonomous-dev` 已被 `.gitignore:73` 忽略。[亲自验证]

## 5. 候选 BACKLOG（7 项 1–5 分；Priority = U×I×E×F / (D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-C1 | `t3-eval` 报告（或 sidecar）持久化非敏感清理标识：`sessionId`、`projectId`、临时目录 basename（token 仍脱敏/不落盘），供独立审计按 id 对账 | 2 | 1 | 4 | 2 | 1 | 1 | 1 | **5.33** | 仅改输出与测试；消除「id 只在 stderr」的审计盲区 |
| BL-C2 | `EVALUATION.md` 清理清单补一条：残留审计须在 QA 评测报告落盘后执行，并附只读审计命令片段（label 正则过滤会话 + `os.tmpdir()` + `/api/projects` 正则） | 2 | 1 | 5 | 2 | 1 | 1 | 1 | **6.67** | 本次实测并发 QA 导致瞬时误报；纯文档改动、零运行时代价 |

## 6. 待验证问题

1. 剩余 2 个非 `t3-codian` 标签活跃会话（前缀 `<session-x>`、`<session-y>`）来源与是否预期保留？（本审计未查看其详情；如属陈旧会话，需用户/协调者确认后再撤销。）
2. `minimax-run-qa.json` 未落盘 QA 会话/项目 id：其会话仅以「结束后 0 个 eval 标签会话 + 0 个 eval 项目」佐证已清理，是否接受该口径，或由 BL-C1 补齐 id 级对账？
3. `%TEMP%\t3-codian-issues`（2026-12-18，6 项）是否为更早轮次遗留、需另行清理？（超出 Round 7 评测前缀范围，本次未触碰。）
4. 是否在流程上要求 QA 评测与清理审计串行（先等 QA 报告落盘）？本次首次探测即因重叠而短暂看到瞬态残留。
