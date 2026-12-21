# LESSONS — 失败经验与反复出现的问题

> 只记录真实发生过的教训、被证伪的假设和可复用的规避方法。新教训追加在末尾。

## 来自项目历史（2026-11 至 2026-12-20，初始化时整理）

### L-001 敏感导出物进入公开仓库（Lark Base token）
- **事实**：`t.manifest.json` / `t.ndjson` 曾被提交进 `main`（PR #49 带入），含 27 字符 `base_token` 与个人记录；2026-12-19 仓库历史被重写才清除。配套 PR #67（secret scanning gate）仍开放待合并。
- **规避**：提交前跑 `git status` 与 `git diff --cached` 检查未知文件；`.gitignore` 已忽略本地导出物；`scripts/secret-scan.mjs`（PR #67）合入后每次门禁执行；任何 token/路径不进日志、文档、提交信息。

### L-002 嵌套 worktree 被当成 gitlink 纳入索引导致 CI 红灯
- **事实**：`.claude/worktrees/docs-readme-refresh` 作为 mode 160000 gitlink 进入 `main`（无 `.gitmodules`），`actions/checkout` 的 submodule 清理直接失败（退出码 128），CI 红了多天。
- **规避**：worktree 一律建在仓库之外（如 `%USERPROFILE%/.t3/worktrees/...`）；`.gitignore` 保留 `/.claude/worktrees/`；CI 有 stray-gitlink 守卫；提交前 `git ls-files -s | awk '$1 == 160000'` 必须为空。

### L-003 CRLF/LF 行尾导致产物校验值不一致
- **事实**：仓库固定 `eol=lf`，Windows 工作区检出为 CRLF；直接对工作区 `styles.css` 算 SHA-256 得到的值与 CI 上传的 LF 版本不同。
- **规避**：记录发布产物校验值时以 git 对象/CI 产物为准并注明行尾陷阱；不要用工作区哈希替代。

### L-004 文档声称“已上架社区插件市场”但实际不在目录
- **事实**：README/README.zh-CN 曾写“已上架 / Listed as”，实际 `t-three-codian` 不在 `obsidian-releases` 的 `community-plugins.json` 中且从未提交 PR。2026-12-19 已修正为“尚未上架”。
- **规避**：文档只写经过核验的状态；发布/上架状态以 `gh`/目录文件/Release 实测为准；每轮评估检查文档与代码/远端一致性。

### L-005 版本号、CHANGELOG 与真实发布状态漂移
- **事实**：`0.2.2` 从未打 tag 却存在 `[0.2.2] - Unreleased` 小节；`[0.3.0]` 日期写成开发日；CHANGELOG 里的测试数落后于实际。
- **规避**：版本三处同步（`manifest.json`、`package.json`、`package-lock.json`、`versions.json`）；CHANGELOG 日期/数字仅填真实发布/实测值；`scripts/releasePolicy.mjs` 拒绝 Unreleased/Not published 小节作为 Release 正文。

### L-006 本地分支在远端历史重写后与 origin 分叉
- **事实**：2026-12-19 重写公开历史后，本地 `chore/release-0.3.0` 与 `origin/chore/release-0.3.0` 各有 73/72 个不同提交，本地 `main` 停在 `1254dd7`，落后于 `origin/main`（`510c56c`，含 0.3.1/0.3.2）。
- **规避**：每轮先 `git fetch origin`；新分支一律从 `origin/main` 切出；不对比旧哈希；不 force push。

### L-007 Obsidian 目录 Scanner 比本地 `eslint-plugin-obsidianmd@0.6.0` 更严格
- **事实**：本地 `lint:obsidian` 通过后，目录审核仍两次失败于 `obsidianmd/no-static-styles-assignment`（`setCssProps({height, 'overflow-y'})` 条件写入、以及 `panel.style.maxHeight = ''`）。0.3.1/0.3.2 才移除全部直接 `.style` 赋值。
- **规避**：源码中禁止直接 `.style.*` 与 `setCssProps` 静态样式；只用 CSS 自定义属性（`--t3c-*`）与类切换；每轮跑 `npm run lint:obsidian`（0 errors）+ 检索 `.style.`。

### L-008 包体积余量很小，新增依赖几乎不可行
- **事实**：`main.js` 273,020 字节，门禁 288 KiB = 294,912 字节（ADR-0009），余量约 21.9 KB；历史上引入 `markdown-it` + `highlight.js` 曾占 136 KB 后被移除。
- **规避**：零新增运行时依赖；改动涉及 UI 文案/功能时关注 `node scripts/verify-bundle.mjs`；优先原生 API/CSS。

### L-009 环境工具调用细节
- **事实**：Git Bash 中直接 `t3` 找不到（只有 `~/.t3/bin/t3.cmd`），需 `cmd //c "t3.cmd ..."` 或绝对路径；`claude --help` 没有 `--max-turns`，非交互控制依赖 `--max-budget-usd` + 外部超时 + 策略状态；本 harness 没有 `TeamCreate`/`TaskCreate`，agent team 以具名子 Agent + `SendMessage`/`ListAgents` 实现；没有 `/goal` 斜杠指令。
- **规避**：调度脚本用 `--max-budget-usd` + 进程超时；文档不虚构工具能力。

### L-010 `claude agents` 不接受额外子命令参数
- **事实**：初始化审计时 `claude agents list` 报错 `too many arguments for 'agents'`。
- **规避**：管理后台 agent 用 `claude agents`（无参数）或 `claude --bg`/`logs`/`stop`/`rm`。

---

## 本计划执行中新增的教训（第 1 轮起）

### L-011 Windows 盘符大小写会让 `test:coverage` 误报阈值失败（2026-12-20，亲自验证 + 源码确认）
- **事实**：从 Git Bash 运行 `npm run test:coverage` 时 `process.cwd()` 为 `e:\Projects\T3-Codian`（小写盘符），v8 coverage 同时记录 `E:\...` 与 `e:\...` 两份条目（后者 0%），触发 `src/context.ts`（35.84%）与 `src/t3/{rpc,transcript}.ts`（44.97%）的 100% 阈值失败；同样命令在 PowerShell（`E:\...`）下通过（35 文件 / 263 用例，87.25% Stmts）。CI 在 `D:\a\...` 不受影响。
- **规避**：门禁在 PowerShell 下运行；`runner.mjs` 对子进程 cwd 做盘符大写归一化；BL-008 计划统一修复脚本/配置并补全局阈值。不要把该现象误判为代码覆盖率真的下降。

### L-012 `claude -p` 的成本口径与预算校准（2026-12-20，亲自验证）
- **事实**：`claude -p --output-format json --permission-mode dontAsk --max-budget-usd 0.05 "Reply OK"` 以 `error_max_budget_usd` 结束（`total_cost_usd=0.147555`，首轮约 29,446 输入 token）；提高到 `0.40` 后成功（`is_error=false`、`result="OK"`、`num_turns=1`、`total_cost_usd=0.116545`），stdout 为干净 JSON，stderr 仅有 `[claude-code:unrecognized_model]` 警告。当前自定义模型 `commandcode/deepseek/deepseek-v4.1-flash[1m]` 未在 CLI 定价表中，按约 $5/M token 回退计价；20 子 Agent 波次可能很快触顶。
- **规避**：调度器 `maxBudgetUsdPerRun` / `maxDailyBudgetUsd` 需先由用户按真实消耗确认；达到预算会记失败并进入退避/熔断（保护有效但可能截断未提交的一轮）；提示词要求“预算不足时先保存 checkpoint”。不要把 `--max-budget-usd` 设得低于单轮首请求成本，否则每轮必失败。

### L-013 语义相近的失败原因不能合并计数（2026-12-20，源码确认 + 测试验证）
- **事实**：`buildContextPack` 原实现把 `unavailable: true` 与“预算耗尽 take=0”都记成 `omitted`，视图据此禁用发送并提示“超出 8,000 字预算”。附件被删除/重命名/读取失败时会误导用户去删别的笔记，且永远无法通过“清理预算”解决。
- **规避**：失败状态分开建模（`unavailable` 独立状态/计数，不计预算）；UI 文案、芯片、检查器、摘要、发送按钮禁用原因、用户消息摘要都要同步映射；测试覆盖“unavailable 不消耗预算”“unavailable + omitted 并存”“信封往返”。

### L-014 ESLint 会扫描 gitignored 的 `.autonomous-dev/`，破坏 `npm run lint`（2026-12-20，亲自验证）
- **事实**：性能审计 Agent 在 `.autonomous-dev/perf/` 生成 bench 脚本后，`eslint . --max-warnings=0` 报 709 个错误（来自 `.autonomous-dev/perf/*` 与未用函数），因为根 `eslint.config.mjs` 的 ignores 不含该目录。`.gitignore` 不会自动被 flat config 采用。
- **规避**：在 `eslint.config.mjs` 与 `eslint.obsidian.config.mjs` 的 ignores 中加入 `.claude/**`、`.autonomous-dev/**`；运行时临时文件统一放 `.autonomous-dev/`，不污染被 lint 的路径。

### L-015 测试 @ 提及弹层时必须分两步输入（2026-12-20，测试调试）
- **事实**：`keydown '@'` 设置 `pendingMentionAt`，下一次 input 会走 `openMention(start)` 并以空查询打开；若在同一次 input 里直接写 `@mis`，会显示全部笔记（当前笔记排第一），Enter 会挂载当前笔记而非目标笔记。
- **规避**：测试先 `keydown '@'` + value `'@'` + input 打开，再改值为 `@mis` + input，并断言 `data-path` 再按 Enter（参考 `tests/sidebar-view.test.ts` #40 与新用例）。

### L-016 `claude --help` 中没有 `--max-turns`，也没有 TeamCreate/TaskCreate 工具（2026-12-20，环境审计）
- **事实**：非交互控制只能靠 `--max-budget-usd` + 外部超时 + 策略状态；本 harness 的 agent team 以具名子 Agent + `SendMessage`/`ListAgents` 体现；`/goal` 不存在。
- **规避**：调度器用进程超时 + `taskkill /T` + 预算参数；文档不声称不存在的工具。

### L-019 Tailscale“状态里看到节点”不代表跨 tailnet 可达（2026-12-20，亲自验证）
- **事实**：BL-050 spike 中，T3 主机的 `tailscale status` 列出了第二台 Ubuntu 节点，但两台机器分属不同 tailnet（不同账号/尾网后缀）；Ubuntu 侧无法解析 T3 主机的 MagicDNS 名、无法连接其 Tailscale IP，T3 主机 `tailscale ping` 也超时。`t3 pair --tailscale` 生成的配对 URL 使用 MagicDNS 主机名，跨 tailnet 客户端会直接 DNS 失败。
- **规避**：远程模式必须把“同 tailnet / 双向共享 + MagicDNS 可解析”作为前置条件并在错误提示中区分 DNS/TLS/连通故障；验证远程链路时可用 SSH 反向隧道 + 正确 SNI/Host（校验证书）做协议级验证，但须在报告中明确它与真实 tailnet 路由验证的差别。临时 `tailscale serve --https=<port> off` 可精确移除映射而不影响其他端口映射（清理后对比 status JSON）。

### L-020 用 `t3 pair --tailscale` 做 spike 的安全清理清单（2026-12-20，亲自验证）
- **事实**：`t3 pair --tailscale` 会新增持久化 Tailscale Serve 映射并签发 30 天 Bearer 会话（`t3 auth session list` 中可见 `client_label`）；若用默认端口可能覆盖已有 8443 映射。
- **规避**：显式指定未占用端口（如 10000）；结束后依次 `tailscale serve --https=<port> off`（核对前后 status JSON 一致）、`t3 auth session revoke <id>`（只撤销本次 label 的会话）、删除所有含配对码/token 的 `.autonomous-dev/` 临时文件；任何配对码/URL 不进入日志、报告或仓库。
- **事实**：`threadBlocksSending` 对空 `projectPath` 有单独的 early return，未检查 `allowVaultNonApproval`；因此设置说明与 README 宣称“高风险开关解锁非审批模式”，但在默认空目录（Vault 根）下已有非审批线程第二次发送仍被阻止。QA 对照源码抽查文档声明时发现了这个 Medium 问题，第 2 轮顺带用 TDD 修复（`3c8d93a`）。
- **规避**：修正文档声明前必须 grep/读完所有条件分支与 early return；文档任务中发现代码不一致时，优先以 TDD 修代码（若符合既有设置语义），而不是把 bug 写进文档；同时在 BACKLOG 登记未修的既有缺口（如 CLI 重叠守卫 BL-049）。

### L-018 隐私/安全披露要覆盖“读”和“写”两侧，措辞避免绝对化（2026-12-20，研究员/审查员两轮复核）
- **事实**：首版修正把“只读访问”改成“只有批准的 `t3c-edit` 才写笔记”，但穷尽式措辞被 reviewer 证伪——用户主动“插入回复/历史回复”也写笔记；Skills 面板打开时还会 `lstat` 检查 `SKILL.md`（读取库外文件）后才写入；data.json 字段列举漏项（快照键含 Vault/项目路径、`selectionExplicit` 等）。改用“Agent 写入仅限…；用户主动插入…”与完整字段/读写双侧描述后通过。
- **规避**：披露类文案逐条对照读写路径与持久化字段，少用 only/no other 的绝对化措辞，或确保穷尽；英中同步；由未参与实现的 agent 对照源码复核。

### L-021 测试不能依赖被 gitignore 的构建产物；动态 PowerShell 测试有平台/超时陷阱（2026-12-20，Reviewer/QA 实证）
- **事实**：`main.js` 被 `.gitignore:10` 忽略且未跟踪，CI 在 `test:coverage` 之后才 `build`；本地工作区有 `main.js` 掩盖了缺失，干净 checkout 上 `deploy-obsidian.ps1` 会抛 `Missing candidate build artifact`。同时 6 次串行冷启动 `pwsh` 的测试在整套 coverage 负载下耗时 7.6–10.6 s，超过 Vitest 默认 5,000 ms；脚本用 Windows 反斜杠拼路径，在 ubuntu-latest 的 `pwsh` 上不成立。
- **规避**：脚本动态测试在 `mkdtemp` 临时目录搭 fixture 仓库（复制脚本 + `manifest.json`/`styles.css` + 合成 `main.js`）并运行副本；每个动态用例显式设置长超时（如 90s）；平台门控 `process.platform === 'win32' && hasPwsh`；静态契约测试保留在全部平台。先静态断言脚本无真实 Vault 字面量且含守卫，再允许 spawn 省略 `-VaultPath` 的负向用例。

### L-022 发布/上架类外部事实会随时间变化，不能沿用旧审计快照（2026-12-20，亲自验证）
- **事实**：09 号报告（`community-plugins.json@48767e87e2`，03:22Z）结论为“未列入目录”；同日 04:21Z 的镜像提交 `6262d93b10` 已加入 `t-three-codian`，目录页返回 200 且 0.3.2 可见。若只沿用旧报告，README 的“尚未上架”会在公开目录页继续展示并与事实矛盾。
- **规避**：每轮/每次发布前重新核查上架、Release、CI 等外部状态；文档中的“尚未/已”状态声明附日期与证据；提及人工审核状态时以 registry 条目为准，不夸大；合并后再复查目录页渲染的 README（目录页读默认分支）。

### L-023 文档里的命令/行为声明必须对照 CLI help 与源码（2026-12-20，事实核查实证）
- **事实**：`t3 app <path>` 只是在运行中的桌面端打开项目，注册项目是 `t3 project add <path>`；本机 RPC 按目录精确匹配（不存在“建议填 ID 避免匹配父项目”），父项目解析只在 CLI 模式；`t3 update` 只更新 CLI/已安装后台服务，不更新桌面应用；桌面端 `t3` 命令在 Settings → About → t3 command。
- **规避**：新增/修改排障与配置说明时，用本机 `--help`、对应用户可见报错字符串（源码常量）与上游文档三处交叉核对；安排未参与实现的子 Agent 做事实核查，并对每条新声明给出“确认/不准确/缺口”结论。

### L-024 PowerShell 单元素嵌套数组会被展开，`Patch` 式替换可逐字符损坏文件（2026-12-20，亲自踩坑并修复）
- **事实**：用 `Patch 'file' @(@('old-value','new-value'))` 只含一个替换对时，PowerShell 将外层单元素数组展开为字符串数组，`$pair[0]`/`$pair[1]` 变成字符串首/次字符（例如 `O`→`b`、`<`→`r`、`a`→`b`），导致报告 38/47 被逐字符污染（多个常见词与占位符整体错字）。多替换对时未展开故正常。
- **规避**：批量替换不要用单元素嵌套数组；用 `[regex]` 或显式变量/逐项脚本；写入后立即做控制字符与异常词扫描及 `git diff` 抽查；重要报告保留原文以便重建。

### L-025 实机评测指标的口径与波动（2026-12-20，亲自实跑 3 次）
- **事实**：`minimax-cn/MiniMax-M3.1-Flash` 经 `codex` provider 的所有轮次 `streamed=false`（`assistant_message` 仅一次性到达），因此 `ttftMs`（6111/2302/7515ms 等）≈响应到达延迟而非 token 级首字；`cachedInputTokens` 是提示缓存命中 token（计入 `inputTokens`），不是内部 KV cache 的直接测量；单样本波动明显（Turn 2 命中率 99.89% / 99.89% / 81.98%；聚合 62.39% / 50.24% / 50.42%）；`turnTokenUsage` 是整轮累计（工具轮含 2 次模型响应），`providerTurn.tokenUsage` 是最后响应快照；JSON `durationMs`（22417/23938）与进程 wall time（约 22.6s/24.1s）不同。
- **规避**：报告永远标明口径与局限（streamed、单样本、非 UI）；不要把 `cachedInputTokens` 说成“KV cache 命中率”；不要混用两个 usage 作用域；记录 `--out` JSON 为唯一数字来源并保留探针值隔离说明；需要趋势时增加重复样本（BL-064）。

### L-026 自动化审批白名单必须 allowlist-first 且不在校验前规范化原始命令（2026-12-20，Reviewer 实证）
- **事实**：若在校验前剥离原始命令尾随的 `\ncwd ...` 行，`canonical + "\ncwd & del ..."` 会被误判为无害；若 `approval_request` 存在但无唯一 `nativeItemRef` 关联命令时回退到 `providerTurnId/nodeId` 或“最后一个命令”启发式，可能批准另一条命令。真实 run-2 证明 T3 事件流会给出 `approval_request.nativeItemRef` 与 `command_execution.nativeItemRef` 的精确关联。
- **规避**：对原始命令串不做剥离/trim 后校验；CR/LF 与控制字符直接拒绝；只允许精确规范形态（大小写敏感）；命令关联只用 `nativeItemRef` 唯一匹配（无 approval 时仅当整轮唯一 command item 才回退），其余一律 decline + 失败；用 live 复跑验证严格路径确实生效。

### L-027 错误横幅动作要“分类先于显示”，并保留既有 DOM/断言契约（2026-12-20，迭代 8）
- **事实**：给横幅加「打开设置」若对所有 `!ready`/连接错误一律显示，会把“T3 Code 未启动 / 协议 v2 过旧 / 版本不匹配 / 网络 TLS 超时 / 安全守卫”等并非设置可修复的错误误导到设置；拼接错误 `协议 v2 不支持 + CLI 路径错误` 也需负向优先（主因是升级 T3 Code）；`仅允许连接本机回环地址…` 源于运行态文件而非设置，不应归配置类。同时既有 11 处视图测试以 `.t3c-banner-actions>` 第一个按钮为「重试」、14 处模型测试用精确 `toEqual`，新按钮/新字段必须追加在重试之后并仅在 `true` 时输出。
- **规避**：为真实错误消息建立矩阵与锚定正则（避免宽泛 `/插件设置/` 误匹配高风险提示），先做负向排除再做正向匹配；按分支（`!ready`、`input.error`、`threadError`、`fallback-cli` 原因）分类，守卫分支用显式布尔；测试固化真实源码字面量正/负例（含拼接串与安全/网络错误）；新增 UI 按钮保持既有 DOM 首元素与对象形状兼容，不破坏旧选择器。

### L-028 UI 可访问性小改动可顺带修正的对比度与标签语义（2026-12-20，迭代 8）
- **事实**：横幅文字原使用 `--text-error`/`--text-warning` 作为文字色，在默认浅色主题下对比度约 3.89:1/2.73:1（低于 4.5:1）；色调边框已足够表达严重级别。新按钮仅给 `title` 时读屏提示有限，`aria-label` 必须以可见文本（打开设置）为前缀以满足 label-in-name；`mod-cta` 可让配置错误的主修复入口视觉优先而不改变 DOM/Tab 顺序。
- **规避**：文字统一 `--text-normal`、色调只用于边框；`aria-label`/`title` 与可见标签一致并说明打开的是 T3-Codian 插件设置；保留原生 `<button>` 的键盘激活与 `hidden` 复位；真实主题对比度/读屏/窄栏仍应列入隔离 Obsidian 实测清单。

### L-029 上游 `turnTokenUsage` 状态语义与回退快照作用域（2026-12-20，迭代 9，Reviewer/QA 实证）
- **事实**：上游 schema 中 `partial`/`unavailable` 可只带 `usageStatus` 而无数值；把仅状态轮整体丢弃会让 UI 无法显示 `本轮累计：未上报`，且同轮既有数字与 `unavailable` 并存时显示数字会自相矛盾；`usageStatus` 缺失（旧数据）按完成计入 session，而 `''`/数字等非字符串状态应视为 `unknown` 并排除；回退快照（active 线程无对应 turn）时若不按选中 turn 的 `providerThreadId` 过滤，会把 fork/旧线程用量混入会话累计；`contextTransfers` 回退此前复用 `source:'providerTurn'`，导致误加「最近一次响应」范围词。
- **规避**：状态与数值分开建模（`hasNumber` + `rawStatus`，非空串 trim）；session 资格用原始状态（缺失或 trim 后 `'complete'`）且要求有数值；线程过滤先于 id 去重（范围外轮次不占用 id）；回退来源使用独立 `source`（`'contextTransfer'`）；为仅状态轮、空白包裹状态、跨线程重复 id、首轮去重条件写专门测试；文档逐条写清状态变体、隐藏条件与作用域。

### L-030 复审修订期间的文案漂移要以最终代码契约为准（2026-12-20，迭代 9，事实核查实证）
- **事实**：第一轮实现后 README/CHANGELOG 写的是旧 UI 文案（` · 状态 部分上报`、无数字整行省略）；第二轮修复改为 `本轮累计（部分上报）：`/`本轮累计（未知状态）：`/`本轮累计：未上报` 并改动首轮去重后，文档需二次同步；计划初稿与最终实现也存在「命中/命中率」、冒号、`思考` 位置等漂移。
- **规避**：代码复审收敛后再由文档 Agent/协调者按最终字符串同步 README/CHANGELOG，并把最终契约回写计划（「最终实现契约」节）；事实核查对最终文案逐句核对；历史章节保留时点并附注后续变更。

### L-031 渲染层净化与写入层净化不是同一件事（2026-12-21，迭代 10，竞品对照 + 协调者复核实证）
- **事实**：Obsidian Copilot、Smart Connections、Text Generator、Claudian、Khoj 都只在**渲染层**处理不可信 Markdown，
  写入笔记时原样落盘（报告 84）。T3-Codian 的回复插入路径此前也是原样 `replaceRange`，绕过了 `markdown.ts` 的全部
  处理——渲染层再安全，对已落盘的笔记也无效。Obsidian 官方会净化笔记中的 HTML，但**不会**净化 `![[嵌入]]`、
  远程图片、Dataview 行内 JS、Templater `<% %>`（报告 83）。
- **规避**：任何「把 AI/上游产出的文本写进用户文件」的路径都必须有独立的写入前净化，不依赖渲染层；
  净化内核按「渲染/插入」两种模式共享同一份规则集，避免两套实现漂移；把写入前净化列为安全类任务的前置
  （不因竞品没做而不做）。

### L-032 安全净化会引入保真回归，必须用「代码/散文两套规则」而不是同一套（2026-12-21，迭代 10，协调者探针实证）
- **事实**：为修复「容器围栏穿越」而让容器围栏内容走散文净化路径，直接把散文规则里的通用 `<`→`&lt;` 转义与
  `%%` 折叠施加到代码上，产生静默的代码损坏：`if (i<j)` → `if (i&lt;j)`、`Array<string>` → `Array&lt;string>`、
  `a % b` → `a % % b`。这类损坏不报错、只在用户复制代码时才发现，比一次明显的安全拦截更难察觉。
  同时，CommonMark 规定围栏最多缩进 3 个空格，缩进 4 空格或一个 Tab 的是缩进代码块——把深缩进当真围栏会留下
  `![[嵌入]]` 原样通过的绕过。
- **规避**：
  - 为代码上下文单独定义规则集：只转义真正会激活的标签，不做通用 `<` 转义、不折叠 `%%`；安全资产（嵌入、图片、
    不安全链接、`<%`、Dataview 行内、危险数学命令）在代码上下文照常处理。
  - 「容器」判定不要只看「前缀含非空白」：纯空白但 ≥4 空格或含 Tab 的前缀同样是容器（CommonMark 缩进语义）。
  - 任何安全规则改动后，除了攻击面探针，**必须同时跑保真探针**（典型代码片段逐字节不变），否则会用一个
    安全缺陷换掉一个保真缺陷。
  - 优先用变异测试（逐条禁用防御，断言该防御可观测）替代「看起来在做事」的规则，并用它证明新加的防御是承重墙。

### L-033 子 Agent 配额中断时，协调者替代验证要如实标注自审偏差（2026-12-21，迭代 10）
- **事实**：第 10 轮 Wave C 的 8 个独立审查子 Agent 因 OpenCode Go 周用量上限（HTTP 429）中断，只有 release-check
  产出结论。若由协调者默默补做而不标注，读者会误以为仍有独立审查背书。
- **规避**：替代验证单独成文（报告 95），首节即写明「为什么没有 Wave C 结论」「本文件是协调者自审替代物」；
  验证缺口单列一节；EVALUATION 快照增加「独立验证强度」对比表，让独立结论的缺失在指标表里可见；
  恢复后第一件事是补一次真正的独立 Reviewer/QA，而不是把替代验证当成等价物。
