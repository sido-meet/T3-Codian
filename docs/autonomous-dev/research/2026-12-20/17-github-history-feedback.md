# GitHub 历史与用户反馈挖掘（第 1 轮 · 2026-12-20）

> 范围：仓库 `sido-meet/T3-Codian` 自 2026-11-18 初始化至 2026-12-20 的 Issues / PR / Releases / CI runs。
> 标注约定：**[亲自验证]** 本次 gh 只读查询或本地命令直接输出；**[文档描述]** Issue/PR/Release 原文声称；**[推测]** 基于事实的推断。

## 1. 数据范围与命令

- [亲自验证] `gh issue list --state all --limit 200 --json number,title,state,labels,createdAt,closedAt,body,comments`：共 **61** 条 Issue（60 CLOSED，1 OPEN = #60）；创建月份 2026-11 12 条、2026-12 49 条。
- [亲自验证] `gh issue list --json author`：61 条 Issue 作者全部为 `sido-meet`；全部 Issue 评论亦为 `sido-meet` 的修复说明。**不存在外部社区用户反馈**，所谓“用户反馈”实为维护者实测 / agent-browser 验收记录（见 #43–#77 的“实测背景”“实机复现”）。
- [亲自验证] `gh pr list --state all --limit 200 --json ...`：共 **20** 个 PR（19 MERGED，1 OPEN = #67），作者全部 `sido-meet`；PR 均无 labels（#67 亦无）。
- [亲自验证] `gh release list`：已发布 **5** 个 release：`0.2.0`（12-17）、`0.2.1`（12-17）、`0.3.0`（12-19）、`0.3.1`（12-20 02:46）、`0.3.2`（12-20 03:02）。[文档描述] 0.3.0 notes 明确 `0.2.2` 从未单独发布。
- [亲自验证] `gh run list --limit 60`：共 56 条 CI/Release runs；`CI` 49 条（39 success，10 failure），`Release` 7 条全部 success。
- [亲自验证] `git log origin/main` 提交日期分布：11-18(16)、11-26(2)、11-27(5)、11-28(13)、12-07(17)、12-17(20)、12-19(18)、12-20(11)；提交类型词频 `docs` 27、`fix` 22、`Merge` 19、`feat` 16、`chore` 12、`test` 3、`refactor` 2。
- 数据源仅为公开 GitHub 元数据，未读取真实 Vault，未做任何写操作。

## 2. 主题分布与时间线

### 2.1 标签统计（[亲自验证]，多标签重复计数）
- `area:ui` 40、`type:feature` 31、`type:bug` 26、`area:context` 17、`bug:ui` 14、`testing:integration` 11。
- `obsidian-native` 8、`vault-safety` 7、`area:connection` 7、`bug:connection` 7、`area:protocol` 5、`protocol:v2` 5、`area:streaming` 5、`accessibility` 3、`area:settings` 4、`area:adoption` 3、`area:core` 3、`area:docs` 1、`type:tech-debt` 1、`type:documentation` 1、`agent:codex` 1、`streaming` 1、`stage:scaffold` 1。
- 解读：[推测] UI 与上下文是绝对主轴（两者合计覆盖近半 Issue）；`obsidian-native` 标签直到 #50–#63 才出现，说明原生知识能力起步较晚。

### 2.2 时间线
- **11-18**：脚手架 + MVP 计划 #1–#12（[亲自验证] Issue 创建日期）。
- **11-26 → 11-28**：MVP 落地（PR #13、#14），V2 侧栏 + RPC-first 重构（PR #15、#16）。
- **12-07**：集中整顿 #9/#11/#12/#17–#26（PR #27，+2528/-82，22 文件）。
- **12-17**：UI 审计批次 #28–#43（PR #33 → #44 → #45 堆叠合并）、Vault 权限显式开关（PR #46）、README/0.2.1（PR #47–#48）、社区目录合规准备 0.2.2（PR #49）。
- **12-18 → 12-19**：知识工作会战 #50–#63（PR #64，+6583/-147，62 文件）；修复 main 上 worktree gitlink 导致的 CI 长红（PR #65）；发布 0.3.0（PR #66）；secret scan gate PR #67 提出但未合并。
- **12-19 晚 → 12-20**：基于 0.3.0 隔离 Vault 实测提出 UI 问题 #68–#77，经 PR #78（+1099/-131）与 #79 修复；随后为 Obsidian 社区目录 review 连续补丁 0.3.1（#80）、0.3.2（#81）。

## 3. 反复痛点与残留风险

### 3.1 反复出现的痛点类型（均来自 Issue 原文 [文档描述]）
1. **上下文静默丢失 / 预算不一致 / 重复注入**：#50（多附件静默丢弃，8,000 字符双预算）、#53（原始上下文标记污染气泡与线程标题，长消息 ~7900px）、#58（无来源审计/预算预览）、#71（`@` 重复挂载已包含的当前笔记）、#74（300px 下上下文卡片叠层过密）。
2. **审批不可知情 / 权限不可见**：#54（审批卡不显示实际命令/工具/参数）、#62（Agent 可 shell 直接改 Vault，需要 Diff 逐块审批）、#76（权限弹层重复“知识库锁定”且设置不可点）。
3. **窄侧栏与弹层布局**：#37（模型选择器三列挤压，筛选框 8px）、#68（800px 限高下 Skills/能力边界弹层被视口裁切，P1）、#72（多标签均叫“新会话”且截断）、#74、#77（能力边界平铺 9 个绝对路径、无搜索/当前工作区聚焦）。
4. **Vault 路径与安全边界**：#51（关闭“附带当前笔记”仍可读整个 Vault，工作区边界不可见）、#52（笔记正文无不可信内容边界，可 Prompt Injection）、#60（原生工具桥缺失，Agent 只能 shell 扫盘）、#55（`@` 仅路径匹配，不用 alias/tag/heading/backlink）。
5. **会话 / 草稿 / 模型状态丢失**：#17（重试清空新编辑草稿）、#18（恢复会话带错默认模型）、#28（打开历史会话丢弃草稿）、#31（重载不恢复标签与草稿，PR #33 已做）、#35（会话列表不随 store 刷新）、#36（仅显示最近 1 条历史会话）、#42（非活动标签只显示序号）。
6. **连接 / 协议健壮性**：#9（断线 UI 不更新）、#20/#21（CLI 轮询停更）、#22/#23/#24（RPC snapshot-required、序列回退、订阅拒绝无提示）、#25（后台标签重试后不恢复轮询）、#34（增量 shell 快照被当全量覆盖，P1 级连接问题）、#39（Ctrl/Cmd+K 被 Obsidian 占用）。
7. **可访问性与键盘**：#30（笔记引用开关无 aria-pressed）、#38（权限按钮无可访问名）、#70（上下文 4 模式盲切、无键盘菜单）、#43（输入区无快捷键提示）。
8. **Markdown / 流式展示**：#10（未闭合 Markdown 围栏卡顿）、#41（工具调用与思考过程不可展开）、#53（长消息撑爆视图）、#69（模型显示内部标识 `claudeAgent`）。
9. **Skills / 知识工作流 UI**：#63（3 个知识 Skills）、#73（完整规格平铺、安装状态不清晰）、#77（slash commands 英文原文混排）。

### 3.2 已解决但可能残留的风险
- **“批量修复 → 下一批实测暴露新问题”的循环明显** [推测]：#34–#43 → #44 修复后，12-19 又提出 #68–#77；#78 大规模 UI 改动后又因 lint 红 CI（#79）和社区 review 失败连续发 0.3.1/0.3.2。依据为 Issue 创建日期与 PR 合并时间线。
- **Obsidian 目录 review 合规是当前活跃风险** [亲自验证 + 文档描述]：0.3.1（PR #80）修复 `no-static-styles-assignment`，0.3.2（PR #81）又修同规则残余 `ObsidianT3CodeView.ts:1559`；[推测] 后续 UI 内联样式改动仍可能触发该规则。0.3.2 是否通过官方目录 review 本报告未验证。
- **#50–#63 大改后的回归面尚未经外部验证** [推测]：0.3.0 单 PR +6583/-147、62 文件；#78 单 PR +1099/-131 覆盖 10 个 Issue；虽然均有单测与隔离实机验收声明 [文档描述]，但无社区使用数据。
- **CI 门禁缺口** [亲自验证]：`origin/main` 的 `.github/workflows/ci.yml` 仅有 `validate` job，工作树搜索无 `secret-scan` 相关内容；`lint:obsidian` 是否纳入 CI 仍未确认（10 次失败中 2 次正是该步骤在 PR/main 上失败后被 #79 修复）。
- **历史重写后分支哈希与 PR 冲突** [亲自验证]：PR #67 状态 `OPEN / CONFLICTING / DIRTY`（mergeable=CONFLICTING），创建于 12-19 16:01，早于 #66/#78/#79/#80/#81 合并；检查项 validate×2、secret-scan 均 SUCCESS，但无 reviewDecision。任何基于重写前 commit 的分支都有 rebase 冲突风险（CLAUDE.md 亦记载）。

### 3.3 CI 失败归因（[亲自验证]，10 条）
- `Lint` 失败 2 条：50038035346、50038009814（12-17）。
- `actions/checkout` 失败 6 条：50062236126、50061728915（12-17）、50456120671、50480035990、50489410133、50506956918（12-19），根因 PR #49 引入的 worktree gitlink，由 PR #65 移除并加 stray-gitlink guard。
- `Obsidian plugin lint` 失败 2 条：50567648129、50567877573（12-20），由 PR #79 修复。

## 4. 开放诉求与搁置项

- **#60 OPEN（P1）**：验证 Obsidian 原生工具桥（`search_notes`、`get_backlinks` 等 9 个只读工具，含路径越界/符号链接/5000 笔记 p95 验收标准）。[文档描述] 0.3.0 release notes 标注 “Known blocker”：未发现公开 T3 Code API 支持插件注册 per-thread 工具，指向 `docs/adr/0006-native-tool-bridge-blocker.md`；Issue 明确要求“无可行路径则记录阻塞停止，不得用模拟工具卡片冒充”。[亲自验证] 无评论、无后续引用 PR；最新状态未复核。
- **PR #67 OPEN**：`fix(security): add secret scanning gate and record Base token incident resolution`，+815/-2，8 文件；[文档描述] 含 `scripts/secret-scan.mjs`、`scripts/secretScanPolicy.mjs`、`secret-scan` CI job、基线文件与测试；PR 正文声称历史重写后 `--worktree --history` 0 violations / 11 warnings；但 [亲自验证] main 上尚无该 job/脚本，且 PR 与 main 冲突。
- **#60 明确非目标**（[文档描述] Issue 原文）：不做 MCP 市场/插件内 MCP 配置后台；不做写工具（由 #62 Diff/审批协议接管）；Canvas/Bases 写入后续独立评估；不替换 T3 MCP 管理。
- [亲自验证] 除 #60 外无其他开放 Issue；除 #67 外无其他开放 PR。
- 已关闭事项中未见“明确放弃”记录；#31/#32 由 PR #33 body 的 `Closes #31, #32` 覆盖（[亲自验证]），不存在状态-证据不一致。

## 5. 建议 BACKLOG 任务（7 项评分）

评分口径：V 用户价值、I 影响范围、E 证据可信度、F 定位契合度、D 开发成本、M 维护成本、R 风险，均 1–5；`Priority = V×I×E×F / (D+M+R)`；安全问题不受公式约束优先。

| # | 任务 | V | I | E | F | D | M | R | Priority | 依据 |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 重整并推动合入 PR #67（secret-scan gate），并复核历史重写后 0 残留 | 5 | 5 | 5 | 5 | 2 | 1 | 2 | 125（安全豁免，P0） | main 无 secret-scan [亲自验证]；PR #67 CONFLICTING [亲自验证] |
| 2 | 将 `lint:obsidian` 纳入 `validate` CI job，避免 review lint 失败后才补丁发版 | 4 | 5 | 5 | 4 | 1 | 1 | 1 | 133（P1） | #79/#80/#81 连续修复同一规则 [亲自验证] |
| 3 | 为本地导出文件（`t.manifest.json`/`t.ndjson`/worktree）加 `.gitignore` + pre-commit/stray-gitlink 双保险 | 4 | 5 | 4 | 4 | 2 | 1 | 1 | 80（P1） | PR #65 移除 gitlink，历史重写事故 [文档描述] |
| 4 | 固化上下文预算/去重/不可信边界回归测试（#50/#53/#71 场景） | 4 | 4 | 4 | 4 | 2 | 1 | 1 | 64（P2） | 同类 Issue 反复出现 [文档描述] |
| 5 | 复核 T3 最新版本原生工具桥可行性并更新 ADR-0006 / #60 阻塞结论 | 5 | 5 | 3 | 5 | 3 | 1 | 2 | 62.5（P2） | #60 阻塞基于 0.1.17-nightly 观察 [文档描述] |
| 6 | 将 #68/#72/#74/#77 的 300px/240px 窄栏场景固化为自动布局回归检查 | 4 | 4 | 4 | 4 | 2 | 2 | 1 | 51.2（P2） | #68 P1 裁切、多轮窄栏问题 [文档描述] |
| 7 | 补 PR/Issue 模板规范：添加 `type:*`/`area:*` label、控制巨型 PR、记录独立 review | 2 | 2 | 3 | 2 | 1 | 1 | 1 | 8（P3） | 20 PR 均无 label、无 reviewDecision [亲自验证] |

## 6. 未验证问题

- T3 Code 最新 nightly 是否已提供 per-thread 插件工具/MCP 注册能力（#60 是否仍阻塞）。
- 0.3.1 / 0.3.2 提交后的进程：Community plugin directory review 结果与是否已进入目录（本任务仅查 GitHub，未查外部审核平台）。
- PR #67 的 secret-scan 自检结果（0 violations / 11 warnings）仅来自 PR 正文 [文档描述]，未在本地检出该分支实跑验证。
- 12-17 合并的 PR #33 与 #45 使用同一分支 `feat/ui-interaction-ux` 且统计完全相同（+1725/-133），其合并语义与是否存在重复记录未进一步核对。
- 0.3.0 以后是否仍有未在 Issue 中体现的真实使用反馈：仓库无 Discussion、无外部 Issue 数据可查。
