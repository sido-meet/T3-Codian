> **修复后更新（最终态）**：本报告为修复前（18:23）快照；其唯一阻断项（48 报告含完整 session UUID/截断标识）及计划/报告中的 Vault 路径、截断 ID 已由协调者脱敏，报告 38 已重建；QA 复核（报告 46 §11–§13）与最终扫描确认无敏感标识/损坏残留。最终发布卫生以该复核为准——当前判定：**GO**（见 STATE/journal 迭代 7 记录）。

# 50 — R7 提交前发布检查与范围审计

- 角色/日期：`r7-release-checker`；2026-12-20（审计快照：本机约 18:22；并发子 Agent 仍在写入/编辑报告，提交前须复扫）；分支 `feat/autonomous-dev`；HEAD `48e6126`（Round 6 记录提交）。
- 范围：审计未提交的 Round 7 工作树与新增文件；只读检查，未改产品文件/配置/他人报告，未运行 live T3 或模型调用，未 `git add/commit/push`。
- 方法与来源：本仓库 `git status/diff/ls-files/check-ignore/check-attr/add --dry-run`、`node --check`、离线 `node scripts/eval/t3-eval.mjs --help|--self-test|--dry-run`、`node scripts/verify-bundle.mjs`、Python 二进制级编码与敏感模式扫描（2026-12-20 亲自执行）。无外部 URL 来源。
- 证据等级：未注明处为 `[亲自验证]`（命令输出）；`[源码确认]` 指读到具体行号；`[文档描述]` 指文档声明。

## 0. 结论

- **当前 NO-GO（1 个阻断，脱敏后可提交）**：`docs/autonomous-dev/research/2026-12-20/48-r7-cleanup-audit.md:32` 含真实 T3 会话 ID 的完整 36 字符 UUID（即任务指定待查的 sessionId；当前不在活跃列表，但属真实本机标识符）；同文件 `:24,31,34,35,46` 另有截断的 thread/session/project ID 前缀与已删除临时目录名。该文件于审计期间 18:16 到达，截至 18:22 仍未脱敏；报告 `47-r7-fact-check.md:99` 独立指出了同一问题（佐证）。须由 owner/协调者改为 `<sessionId>`/`<threadId>`/`<projectId>`/`<tempDir>` 后再提交（本检查者不改他人文件）。
- **其余范围检查全部通过**：原定 13 个新文件 + `EVALUATION.md` 新增段无真实密钥、会话 ID、完整 UUID、用户名或真实 wsTicket；审计期间到达的 47/49 亦无新增真实凭据（47 已自行把 Vault 字面量改为占位符；仅 47:99 残留 8 位截断会话前缀，见 §2）。无预期外修改；无依赖变更；编码/行尾正常；证据文件全部被 `.gitignore:73` 忽略（含审计期间出现的 `minimax-run-qa.json`）；离线自检与 `verify-bundle` 通过。
- 提交前建议脱敏（非阻断，HEAD 基线已有同类）：计划 `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:45` 的真实 Vault 路径字面量；研究 `38-r7-safety-plan.md:38` 的 `<user-home>\<vault>` 示例；研究 `39-r7-obsidian-readiness.md:5,49,66` 的本机盘符路径。基线：`GOAL.md:52`、`STATUS.md:167,174,187,189,270,289,381`、r6 计划 `…r6-onboarding-deploy-guard.md:9,57`、研究 15/20/24/29 已含同类字面量，报告 29:146 已列为开放问题；仍建议新文件改 `<real-vault>` / `<obsidian-install>` / `<repo-root>`。
- 其它 minor：计划:22 截断探针项目 ID （8 位十六进制前缀，此处不复述）；计划:40 写“提交并推送 `feat/autonomous-dev`（PR #82）”（`git push` 需用户单独授权，本轮仅本地 commit）；`t3-eval.mjs` 单文件 3,651 行；memory 文档（STATE/BACKLOG/RESEARCH/journal/STATUS）与 QA 报告 46 尚未进工作树（属协调者后续步骤）。

## 1. 工作树与范围 `[亲自验证]`

| 项 | 结果 |
| --- | --- |
| 已跟踪修改 | 仅 ` M docs/autonomous-dev/EVALUATION.md`（`git diff --stat`：+76 行；`git diff --check` 无空白错误） |
| 未跟踪新文件（17） | 研究 34–42、44、47、48、49、50（14 份；47/48/49 为审计期间到达，50 为本报告）；`docs/superpowers/plans/2026-12-20-r7-minimax-eval.md`；`scripts/eval/t3-eval.mjs`；`tests/t3-eval.test.ts` — 均为预期类别，无其他路径（46 截至 18:22 尚未出现） |
| 暂存区 | 空（`git diff --cached --name-only` 0 行）；`git add --dry-run` 对 14 个原定路径仅输出 `add '…'`，无 CRLF/LF 警告，结束后暂存区仍空 |
| 预期外修改 | 无。对 `src main.js README* CONTRIBUTING.md SECURITY.md package.json package-lock.json manifest.json versions.json styles.css .github scripts/autonomous-dev .claude tests STATE/BACKLOG/RESEARCH/LESSONS/DECISIONS/STATUS/journal/GOAL` 的 `git status --short` 仅返回 `?? tests/t3-eval.test.ts` |
| 子模块/gitlink | `git ls-files -s \| grep 160000` 为空 |
| 待补齐 | QA 报告 46 截至 18:22 尚未出现；47/48/49 审计期间到达：48 带来阻断项（§2），47 佐证并已自行脱敏 Vault 字面量，49 仅含仓库路径；若 46 随后到达需重跑本检查 |
| 证据文件 | `.autonomous-dev/eval/` 含 `minimax-run-1.json`（8,041 B）、`minimax-run-qa.json`（8,041 B，QA 独立运行）、5 个探针脚本，均被忽略（`git check-ignore -v` 对两份 JSON 均为 `.gitignore:73:/.autonomous-dev/`）；`git ls-files .autonomous-dev` = 0；无预期外未跟踪 |

## 2. 密钥、个人路径与标识符扫描 `[亲自验证]` + `[源码确认]`

- 覆盖全部 17 个未跟踪新文件（34–42、44、47、48、49、50 + 计划 + 脚本 + 测试）+ `EVALUATION.md` 新增段：除 48 的下列命中与 47:99 截断前缀外，真实密钥模式（`sk-`/`ghp_`/`gho_`/`github_pat_`/`eyJ`/`AKIA`/`xox`）0 命中；真实 `wsTicket` 值 0 命中；带真实用户名的 `C:\Users\<name>` 0 命中；完整 UUID 仅 48:32 命中（证据 JSON 中 6 个完整 UUID 均未出现在任何新文件）；任务指定 sessionId 仅在 48 命中（47:99 仅 8 位截断前缀）。
- 仅测试占位符（可接受）：`tests/t3-eval.test.ts:337-358` 与 `scripts/eval/t3-eval.mjs:3332-3355` 的脱敏单测使用短合成占位串与回环 URL；`tests/t3-eval.test.ts:192,406-412`、脚本 3314-3315,3417 为负向夹具（`example.com`/`example.invalid`/`http://x`），不是外部端点。
- 命中项与判定：

| 位置 | 内容 | 判定 |
| --- | --- | --- |
| `docs/autonomous-dev/research/2026-12-20/48-r7-cleanup-audit.md:32`（另 `:24,31,34,35,46`） | 真实会话 ID 完整 UUID（与任务指定 sessionId 一致）；同文件含 QA/审计会话、线程、项目 ID 的 8 位截断前缀与已删除临时目录名 | **阻断（提交前必须脱敏）**：改 `<sessionId>`/`<threadId>`/`<projectId>`/`<tempDir>`，保留时间戳与“不在列表/0 残留”结论；18:16 到达、截至 18:22 未脱敏；47:99 独立指出并佐证（其引用的 48 行号略早于当前快照） |
| `docs/autonomous-dev/research/2026-12-20/47-r7-fact-check.md:99`（另 `:100,101`） | 会话 ID 8 位截断前缀；`:100` 已自行把 Vault 路径改为 `E:\Documents\<vault>` 占位；`:101` 为仓库路径与 `<name>` 占位文字 | minor：建议 :99 前缀改 `<sessionId>`；Vault 字面量已脱敏，通过 |
| `docs/autonomous-dev/research/2026-12-20/49-r7-metrics-audit.md:59` | `E:\Projects\T3-Codian` 仓库路径（PowerShell 复跑命令） | 可接受：仓库自身路径，无用户名/Vault；与基线同类 |
| `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:45` | 真实 Vault 完整路径字面量 | 提交前建议脱敏：新文件新增；HEAD 基线已有同类；脚本/测试/EVALUATION 0 命中 |
| `docs/autonomous-dev/research/2026-12-20/38-r7-safety-plan.md:38` | `<user-home>\<vault>`（用户名已省略，作拒绝用例夹具） | minor：内部报告；建议改 `<user-home>\<vault>` |
| `docs/autonomous-dev/research/2026-12-20/39-r7-obsidian-readiness.md:5,49,66` | `D:\Windows\…\Obsidian…`、`E:\Projects\…\verify\r7-obsidian` | minor：内部报告本机盘符路径，无用户名/Vault；与已提交研究 03/15/16 同类 |
| `docs/superpowers/plans/2026-12-20-r7-minimax-eval.md:22` | 截断探针项目 ID （8 位十六进制前缀，此处不复述） | minor：建议改 `<projectId>`；非完整 UUID，证据 JSON 无此 ID |
| `docs/autonomous-dev/EVALUATION.md:172`；研究 35:79,81、38:33、42:77、44:49 | `C:\Program Files\PowerShell\7\pwsh.exe` 观测命令 | 可接受：通用系统路径，无用户名，是白名单规范命令所需 |
| `docs/autonomous-dev/EVALUATION.md:149` | `http://127.0.0.1:3773`（回环） | 可接受 |
| 临时目录名 | 除 48:46 的已删除 QA 运行目录 basename 外，仅 `t3-codian-eval-<ts>` 模式与 `tempDirRemoved` 布尔；无实际 mkdtemp 绝对路径或随机后缀 | 通过（48:46 随阻断项一并处理） |

- 报告 44 与 EVALUATION 仅复现数值与布尔，未带 project/session/thread ID 或 token，符合 `44-r7-minimax-eval-run.md:5` 的数据卫生声明。47:99 与 48:32 相互印证：48 脱敏前不可提交；本检查者未复跑 47/48 的清理/事实核验结论（协调者终审即可）。

## 3. `scripts/eval/t3-eval.mjs` 静态与离线审计

| 检查 | 结果 |
| --- | --- |
| 大小/行数 | 137,799 B / 3,651 行（测试 23,802 B / 650 行）；单文件偏大（minor） |
| 编码/行尾 | 纯 ASCII（非 ASCII 字节 0）；LF（CRLF 0、裸 CR 0）；无 BOM；末尾换行；`#!/usr/bin/env node`（第 1 行） |
| 语法 | `node --check scripts/eval/t3-eval.mjs` 通过 |
| 离线模式 | `--help` exit 0；`--self-test` exit 0（`101 passed, 0 failed`）；`--dry-run` exit 0 并打印计划步骤、不写文件（运行后 `git status` 不变） |
| 依赖 | 仅 `node:child_process/crypto/fs/os/path/url`（5-17 行）；测试仅 node 内建 + vitest（`tests/t3-eval.test.ts:1-6`）；`package.json`/`package-lock.json` 无 diff，运行时依赖 0 |
| 子进程 | `spawn` 仅 878 行（`runT3`：`windowsHide`/`windowsVerbatimArguments`/`stdio`，无 `shell` 选项）；`spawnSync` 仅 898 行（`taskkill.exe /PID … /T /F`）。Windows `.cmd/.bat` 经 `cliInvocation`（828-844 行）转 `cmd.exe /d /v:off /s /c`，带引号并拒绝 `" % & \| < > ^ ! CR LF`；无 `shell: true`、无 `exec`/`execSync` |
| t3 子命令 | 仅：`auth session issue`（1117-1122：`--scope orchestration:read`、`--scope orchestration:operate`、`--ttl 15m`、`--json`）、`auth session list --json`（1155、2984）、`auth session revoke`（1166、2969）、`project add --title … <tmpdir>`（3051）、`project remove <id> --force`（2926）；`--base-dir` 仅在 `T3CODE_HOME` 为绝对路径时追加（956-967、864） |
| scope | `REQUIRED_SCOPES=['orchestration:read','orchestration:operate']`（28 行）；签发后精确匹配校验（3035-3038），多/少即 `unexpected-scopes`；脚本/测试/计划/EVALUATION 无 `settings:write`/`providers:manage`（仅研究 38:13 说明无需） |
| 网络 | 仅回环派生 origin：`discoverRuntimeOrigin` 读 `server-runtime.json` 后先 `isLoopbackOrigin`（1011-1016）；`httpFetch`（980-991，`credentials:'omit'`、`redirect:'error'`）与 `buildWsUrl`（1229-1236，`ctx.origin` 1515）只用该 origin。URL 字面量仅 `127.0.0.1`/`localhost`/`[::1]` 与负向测试 `example.com`/`example.invalid`/`http://x` |
| 写入/清理 | 仅临时夹具 `mkdtempSync(join(tmpdir(),'t3-codian-eval-'))/notes/eval-note.md`（3042-3046）与 `--out`（3627-3631）；清理顺序 project remove→校验→session revoke→校验→rm 临时目录（2918-3018）；错误/摘要经脱敏，token 仅在内存 |
| 观察项 | 研究 38:45 建议的“`--out` 指向真实 Vault 前缀则拒绝”未实现（`--out` 仅校验非空/控制字符，约 344-350 行，由操作者显式传入）；脚本无相关字面量，属可选加固，非提交阻断 |
| 测试计数 | 静态 47 个 `it(`/`test(` + 7 个 `it.each` 表共 59 行（182/190/222/336/383/397/405）= **106**，与 `EVALUATION.md` 宣称一致；未在本次运行 vitest（QA 负责） |

## 4. `.gitignore` 与证据隔离 `[亲自验证]`

- `.gitignore:73` 为 `/.autonomous-dev/`；`git check-ignore -v .autonomous-dev/eval/minimax-run-1.json` 与 `…minimax-run-qa.json` 均输出 `.gitignore:73:/.autonomous-dev/	…`。
- `git status --short --ignored .autonomous-dev/eval/minimax-run-1.json` → `!! .autonomous-dev/`；`git ls-files .autonomous-dev | wc -l` = 0；证据目录的 2 份 JSON 与 5 个探针脚本均被忽略，无跟踪/无预期外未跟踪；`docs/` 下未复制证据 JSON。（48:32 的 session ID 来源是 T3 活跃会话列表查询输出而非证据 JSON。）

## 5. `src/**`、`main.js` 与包体指标 `[亲自验证]` + `[源码确认]`

- `git diff --name-only HEAD` 仅 `docs/autonomous-dev/EVALUATION.md`；`git status --short -- src main.js styles.css manifest.json package.json package-lock.json versions.json esbuild.config.mjs tsconfig.json eslint.config.* eslint.obsidian.config.mjs vitest.config.*` 为空；无未跟踪 `src` 文件。
- 注意：`main.js` 是构建产物且被 `.gitignore:10` 忽略，`git diff HEAD -- main.js` 为空不能单独证明未变；合并证据为 `src/**` 与构建配置 0 改动 + `node scripts/verify-bundle.mjs` 输出 `[verify-bundle] OK: main.js 282801 bytes (< 294912), obsidian external, version 0.3.2.`（exit 0），与 `EVALUATION.md` 的 282,801 B / 余量 12,111 B（4.11%）一致 → 包体指标未变。

## 6. 编码、行尾与 CRLF 警告 `[亲自验证]`

- Python 二进制检查（权威；Git Bash 的 `grep -c $'\r'` 参数被吞导致假计数，已弃用）：全部未跟踪新文件（含 47、48、49、50）+ EVALUATION 均 UTF-8（无 BOM）、仅 LF（CRLF=0、裸 CR=0）、末尾有换行；`t3-eval.mjs` 与 `t3-eval.test.ts` 纯 ASCII；其余为中文 UTF-8。
- 行数：34=171、35=150、36=94、37=108、38=80、39=130、40=78、41=150、42=106、44=101、47=131、48=85、49=110、计划=54、EVALUATION=217（22,228 B）、脚本=3,651（137,799 B）、测试=650（23,802 B）；本报告 50 略。
- `.gitattributes` 为 `* text=auto eol=lf`；`git check-attr text eol`（抽样脚本/测试/EVALUATION/44/计划）均为 `text: auto`、`eol: lf`；`git add --dry-run` 无 CRLF 警告 → 无行尾问题。

## 7. 流程提醒（非卫生缺陷，提交前请确认）

- Memory 文档仍停在迭代 6：`STATE.md:8`“迭代 6 完成；下一轮 = 迭代 7”；`BACKLOG.md:73` BL-061 仍为“迭代 7 已选定”；`journal/2026-12-20.md` 最后提交于 `48e6126`，未见 Round 7 记录；`RESEARCH.md` 无 r7 摘要；`docs/STATUS.md:533` 下一步仍为迭代 7。计划 `…r7-minimax-eval.md:40` 与 CLAUDE.md 主循环要求提交前更新这些文件（当前工作树尚未包含）。
- 计划:40 含“提交并推送 `feat/autonomous-dev`（PR #82）”；按 CLAUDE.md/AGENTS.md，`git push` 需用户单独授权，本轮若仅本地 commit 请在记录中注明未推送。
- 审计期间有新报告到达（47@18:20、48@18:16、49@18:20；`minimax-run-qa.json`@18:11），owner 可能仍在编辑（47 已被其作者自行脱敏一次）；QA 报告 46 到达后须重跑 `git status --short` 与 §2 扫描并把新文件纳入同一 commit。

## 8. 待提交清单（ready-to-commit checklist）

- [ ] **阻断修复**：48-r7-cleanup-audit.md:32 的完整会话 UUID 与 `:24,31,34,35,46` 的截断 ID/临时目录名改为通用占位符（截至 18:22 未修复；由 owner 或协调者修改）。若 48 由他人代改，改后复跑 §2 扫描确认无残留。
- [ ] 建议脱敏 `plans/2026-12-20-r7-minimax-eval.md:45`（真实 Vault 路径）与 `:22`（探针项目 ID），可选 `38:38`、`39:5,49,66`、`47:99`。
- [ ] 确认 QA 报告 46（如已产出）与 `STATE.md`/`BACKLOG.md`/`RESEARCH.md`/`journal/2026-12-20.md`/`docs/STATUS.md` 更新已写入工作树。
- [ ] `git add` 仅显式列举：`docs/autonomous-dev/EVALUATION.md`、研究 34–42/44/46/47/48/49、`docs/superpowers/plans/2026-12-20-r7-minimax-eval.md`、`scripts/eval/t3-eval.mjs`、`tests/t3-eval.test.ts`、memory 更新文件、本报告 50；`git add` 前对全部待提交文件（含最晚到达的 46）复跑 §2 扫描。
- [ ] 提交前复核：`git diff --cached --name-only` 无 `src/**`/`main.js`/`package*.json`/`.github/**`/`scripts/autonomous-dev/**`；`git diff --cached --stat` 与敏感模式复核（真实 Vault 路径、`C:\Users\<name>`、长 token、完整 UUID/会话 ID，排除本报告）为空。
- [ ] Conventional Commits 本地 commit（如 `feat(eval): add minimax-m3.1-flash eval harness and round 7 results`），不 push。

## 关键结论与启示（Takeaways）

- **唯一阻断是实名的会话 UUID 泄漏**：`48-r7-cleanup-audit.md:32` 把任务指定待查的真实 sessionId 全量写入公开报告（另有同文件截断 ID 前缀），截至 18:22 仍未修复；该文件不在首轮 `git status` 中，说明并发子 Agent 新写/续写的报告必须在提交前统一复扫（47/49 随到、47 还被其作者改过一次），脱敏后即可提交。
- 原定 13 文件 + EVALUATION 范围干净：无真实密钥/会话 ID/完整 UUID/用户名泄漏；脱敏单测夹具均为短合成占位符；证据 JSON（run-1 与 QA）均被 `.gitignore:73` 忽略且未复制进 docs；47/49 到达后复核亦无新增真实凭据（47 已自行脱敏 Vault 字面量，仅 47:99 留 8 位截断前缀）`[亲自验证]`。
- 工程边界与指标通过：`t3-eval.mjs` 纯 ASCII/LF、零新增依赖、无 `shell: true`（仅 `.cmd` 批处理包装路径经 `cmd.exe /c`）、仅回环 origin、仅 `orchestration:read`+`operate`、仅 `auth session`/`project` 子命令；离线三模式 exit 0、静态 106 用例计数与文档一致；`src/**` 未动、`verify-bundle` 复核 282,801 B 未变。
- 新文件仍有轻度本机路径带入（计划:45 真实 Vault 路径、研究 38:38、39:5/49/66）与计划:22 截断项目 ID；因 HEAD 基线已有同类，不阻断但应逐行改占位符，并用自动化卫生检查收口（报告 24/29 已多次点出同类问题）。

## 候选任务（Backlog，7 维评分）

| 建议任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R7-H1：脱敏 R7 计划/研究报告中的真实 Vault 路径、本机路径与探针项目 ID，并形成“报告不写真实 ID/路径”的脱敏约定 | 3 | 2 | 0.9 | 3 | 1 | 1 | 1 | **5.40** | 公开仓库隐私卫生，一行级文档修改；与报告 29:146 开放问题衔接 |
| R7-H2：发布卫生静态检查（扫描跟踪文件中的真实 Vault 字面量、`C:\Users\<name>`、UUID/长 token、CRLF；接入 lint 或测试） | 3 | 3 | 0.9 | 4 | 2 | 1 | 1 | **8.10** | 自动拦截本轮 48:32 会话 ID 与计划:45 这类回归，与 PR #67 secret-scan 及既有静态断言互补 |
| R7-H3：`t3-eval.mjs` 的 `--out` 拒绝真实 Vault 前缀（不写入路径字面量） | 3 | 2 | 0.8 | 3 | 1 | 1 | 1 | **4.80** | 落实研究 38:45 建议，防误写真实 Vault；仅评测工具链加固，非产品功能 |
| R7-H4：将 `scripts/eval/t3-eval.mjs`（3,651 行）按 redaction/allowlist、RPC/WS、场景、CLI/self-test 拆分 | 2 | 2 | 0.9 | 3 | 3 | 2 | 1 | **1.80** | 降低后续 `--repeat N`/真 TTFT 扩展的维护成本；非紧急 |

## 开放问题（需验证）

1. 内部研究/计划是否豁免本机路径字面量？HEAD 基线（`GOAL.md:52`、`STATUS.md` 多处、研究 15/20/24/29、r6 计划:9,57）已公开真实 Vault 路径，报告 29:146 待用户决定；若要求彻底脱敏，需单列任务并由用户决定是否处理历史（改写历史需授权）。
2. QA 报告 46 与 `STATE.md`/`BACKLOG.md`/`RESEARCH.md`/`journal/2026-12-20.md`/`docs/STATUS.md` 是否在提交前补齐；截至 18:22 仅 `EVALUATION.md` 被修改，47/48/49 已到达。
3. 清理最终复核：本次依约束未运行 T3 CLI；请协调者/QA 确认两份证据 JSON（run-1、run-qa）对应的项目/会话/线程均已清理或撤销（48 报告称活跃列表 0 个 `t3-codian-eval*` 残留，可作为依据），并确认计划:22 所列探针项目已删除。
4. 本轮 commit 是否仅本地提交而不 push（计划:40 写了“提交并推送…PR #82”，与权限边界不一致，需在提交记录中说明）。
