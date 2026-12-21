# 29 — Round 6 仓库卫生审计：file:///、E:\ 路径、占位符、链接/YAML 与密钥快扫

- **日期**：2026-12-20 · 迭代 6 准备 · 审计者：`r6-repo-hygiene-auditor`
- **基线**：`feat/autonomous-dev` @ `b171910`；仅 `git ls-files` 跟踪文件（198 个）
- **边界**：只读审计；未改任何跟踪文件（仅新增本报告）；未读写真实 Vault。
- **证据分级**：`[亲自验证]`（本轮命令输出）· `[源码确认]`（file:line）· `[文档描述]` · `[推测]`

## 1. `file:///` 全量清单（48 处 / 40 行 / 13 文件）`[亲自验证]`

统计命令：`git grep -oI 'file:///'`、`git grep -cI`（仅跟踪文件）。

### (a) 本轮（R6）必须修复：活跃文档 4 处 / 4 行 / 3 文件

| 文件:行 | 当前链接 | 本地目标存在 | 建议相对链接 |
| --- | --- | --- | --- |
| `CONTRIBUTING.md:12` | `file:///E:/Projects/T3-Codian/AGENTS.md` | 是 | `AGENTS.md` |
| `CONTRIBUTING.md:106` | `file:///E:/Projects/T3-Codian/docs/adr/README.md` | 是 | `docs/adr/README.md` |
| `docs/TESTING.md:11` | `file:///E:/Projects/T3-Codian/AGENTS.md` | 是 | `../AGENTS.md` |
| `docs/WORKFLOW.md:92` | `file:///E:/Projects/T3-Codian/docs/STATUS.md` | 是 | `STATUS.md`（或 `./STATUS.md`） |

以上 4 处在 GitHub 及其他机器上均失效（仅维护者本机可解析）`[亲自验证]`。

### (b) 历史文档（R6 范围外）：33 处 / 27 行 / 5 文件

| 范围 | 文件 | 行 / 处数 | 备注 |
| --- | --- | --- | --- |
| `docs/research/` | `claudian.md` | 11 行 / 11 处（50–55, 81, 82, 123, 132, 133） | 全部指向 `.research_repos/...` |
| | `t3-obsidian.md` | 6 行 / 6 处（50–55） | 同上 |
| | `t3code.md` | 8 行 / 8 处（53–57, 98, 105, 133） | 同上 |
| `docs/superpowers/plans/` | `2026-11-18-issue-1-plugin-scaffold.md` | 1 行 / 4 处（第 11 行） | 同一行 4 个绝对链接 |
| | `mvp-v0.1.md` | 1 行 / 4 处（第 11 行） | 同一行 4 个绝对链接 |

- `docs/research/` 合计 25 处 / 25 行 / 3 文件；`docs/superpowers/plans/` 合计 8 处 / 2 行 / 2 文件。
- `.research_repos/` 被 `.gitignore:48` 忽略、未跟踪，故即使相对化在 GitHub 仍不可达（见开放问题 2）`[亲自验证]`。
- 计划验收 #7 明确排除这些历史归档文档。

### (c) 自主研发记忆/报告中的文本引用（非链接，建议原样保留）：11 处 / 10 行 / 5 文件

`docs/autonomous-dev/BACKLOG.md:31`（1）、`RESEARCH.md:38,61`（2）、`STATE.md:62`（1）、
`research/2026-12-20/02-docs-consistency.md:9,29,30,46`（4）、`research/2026-12-20/20-oss-maturity-onboarding-i18n.md:51`（2）+ `:80`（1）。
核对：4 + 33 + 11 = 48 处，与全仓总数一致 `[亲自验证]`。

## 2. `E:\Documents` / `E:/Documents` / `E:\Projects` 路径审计

### 2.1 本轮必须修复（默认值泄露）— 2 文件 / 2 行

| 文件:行 | 内容 | 判定 |
| --- | --- | --- |
| `scripts/deploy-obsidian.ps1:3` | `[string]$VaultPath = 'E:\Documents\Obsidian-Vault'` | **必须修复**：删除默认值，缺失/空白 `-VaultPath` 时明确失败 `[源码确认]` |
| `scripts/rollback-obsidian.ps1:3` | 同上 | **必须修复**：同上 `[源码确认]` |

`CONTRIBUTING.md:12,106`、`docs/TESTING.md:11`、`docs/WORKFLOW.md:92` 的 `E:/Projects` 仅经 `file:///` 出现，随第 1(a) 节修复一并消除。

### 2.2 有意保留（安全边界守卫/提示，不属于 R6 修改面）

- 守卫与测试：`scripts/autonomous-dev/policy.mjs:435`（拦截原因字符串，`E:\\Documents\\Obsidian-Vault`）；`tests/autonomous-dev-policy.test.ts:265,267,272,273,274,275,276,277,281,312`（10 行，含 `E:\Documents`、`E:/Documents` 及 `repoRoot: 'E:\\Projects\\T3-Codian'`）`[源码确认]`。
- 自主运行提示/文档：`scripts/autonomous-dev/install-scheduled-task.ps1:41`、`scripts/autonomous-dev/prompt.md:15`、`docs/autonomous-dev/SCHEDULER.md:68,108`、`docs/autonomous-dev/GOAL.md:52`、`CLAUDE.md:54`、`.claude/agents/qa.md:14`、`.claude/agents/researcher.md:13`、`docs/autonomous-dev/BACKLOG.md:24,31`、`STATE.md:62`、`RESEARCH.md:38,61`、`docs/autonomous-dev/LESSONS.md:52`（仅 `E:\...` 泛称）`[源码确认]`。
- 自主研发报告：`docs/autonomous-dev/research/2026-12-20/` 的 `02:30`、`03:7`、`15:4,20,36`、`16:3`、`20:5,51,54`（共 6 文件 8 行）— 内部记录，R6 不改 `[源码确认]`。

### 2.3 历史公开文档（R6 范围外，建议入 BACKLOG）

- `docs/STATUS.md:167,174,187,189,270,289,381`（7 行）：部署日志含 `E:\Documents\Obsidian-Vault\.obsidian\plugins\t3-codian`（备份路径已用 `C:\Users\<user>` 匿名化）。
- `docs/releases/2026-11-28-m7-m8-acceptance-report.md:6,74,75,86,91,97`（6 行）：DryRun/部署/回滚命令及 worktree 路径。
- `docs/research/*.md`：经 `file:///` 含 `E:/Projects` 25 处（见 1(b)）。

### 2.4 已检查且干净

`.github/**`（模板与 `ci.yml`/`release.yml`）、`README.md`、`README.zh-CN.md`、`package.json`、`manifest.json`、`versions.json`、`CHANGELOG.md`、`AGENTS.md`、`LICENSE`、`docs/ARCHITECTURE.md`、`docs/PRD.md`、`docs/adr/*.md`、`src/**`、除政策测试外的 `tests/**` 均无 `E:\Documents`/`E:\Projects`（也无其他未匿名化 `C:\Users\<name>` 路径）`[亲自验证]`。`SECURITY.md` **不存在**（`ls` 报错；`git ls-files` 无），活跃文档中目前无任何 `SECURITY` 引用 `[亲自验证]`。

## 3. 过时版本占位符与口径不一致

| 位置 | 现状 | 要求 / 判定 |
| --- | --- | --- |
| `.github/ISSUE_TEMPLATE/bug_report.yml:40` | Obsidian 占位 `1.8.10` | 改为 `1.15.1`（计划验收 #3）；**勿遗漏** `[源码确认]` |
| `bug_report.yml:47` | T3 Code 占位 `0.6.2` | 改为 `0.1.18-nightly.20261219.6491`，并加 `t3 --version` 提示 `[源码确认]` |
| `bug_report.yml:54` | 插件占位 `0.1.0` | 改为 `0.3.2`（与 `manifest.json:3`、`package.json:3` 一致）`[亲自验证]` |
| `bug_report.yml:1-3,6-9,…` | 全中文文案 | 按计划英文化；`labels: ["type:bug"]` 存在（见 §4）`[亲自验证]` |
| `.github/ISSUE_TEMPLATE/feature_request.yml:26-32` | `prd-reference` 在 `:32` 为 `required: true`；`:2` 描述“并关联对应的 PRD 需求” | 改 `required: false` 并同步描述；`:37` `placeholder: MVP v0.1` 过时（可选字段），建议一并改为非 MVP 文案 `[源码确认]` |
| `.github/PULL_REQUEST_TEMPLATE.md:11,13-16` | 注释“四条门禁命令”；仅 `typecheck`、`lint`、`npm test`、`build` | 缺 `lint:obsidian` 与 `test:coverage`；`:15` 用 `npm test`；全中文 —— 改为英文 5 条 CI 命令 `[源码确认]` |
| `.github/workflows/ci.yml:39-48` | 实际运行 `typecheck`/`lint`/`lint:obsidian`/`test:coverage`/`build`（5 条） | 作为口径基准 `[亲自验证]` |
| `CONTRIBUTING.md:33` | `npm test` 与 `npm run build` | 与 CI 不一致（缺 5 条命令）；英文重写时对齐 `[源码确认]` |
| `README.md:207`、`README.zh-CN.md:207` | `http://127.0.0.1:3425` | 改为 `<port>` 形式（计划验收 #2）`[源码确认]` |
| `README.md:215-221`、`README.zh-CN.md:215-221` | Development 仅列 4 条命令（缺 `npm run lint:obsidian`） | 计划未明列，但建议 R6 同步补齐以免与新契约不一致 `[源码确认]` |
| `README.md:234`、`README.zh-CN.md:234` | 链接 `[CONTRIBUTING.md](CONTRIBUTING.md)`（目标存在）；文案只提 “typecheck, lint, test, and build”；均未链接 `SECURITY.md` | 保留链接有效；按计划补 `SECURITY.md` 链接并核对命令口径 `[亲自验证]` |
| `README.md:102`、`README.zh-CN.md:102` | 部署脚本文案未提显式 `-VaultPath` | 按计划验收 #2 更新 `[源码确认]` |

**范围外（R6 不改，记入 BACKLOG）**：`3425` 仍见 `docs/ARCHITECTURE.md:61,160`、`docs/PRD.md:60,152`、`docs/TESTING.md:86`、`docs/adr/0001-integration-architecture.md:21`，以及源码错误提示 `src/t3/connection.ts:8`（“例如 http://127.0.0.1:3425”；研究 15 已证 3425 并非 T3，R6 禁改 `src/**`）；`npm test` 仍见 `docs/TESTING.md:101,110`、`docs/WORKFLOW.md:74`、`docs/PRD.md:144`；`docs/TESTING.md:3` 版本 `v1.0.0` 与全文测试体系过时（见研究 02 #11）；`tests/connection.test.ts` 的 3425 为测试夹具（无需改）。

## 4. 链接完整性与 YAML 校验

### 4.1 相对链接（Node 脚本：解析内联 Markdown 链接 + HTML `src`/`srcset`，按仓库根解析存在性）`[亲自验证]`

| 文件 | 本地相对链接 | 损坏 | 页内锚点 | 说明 |
| --- | ---: | ---: | ---: | --- |
| `README.md` | 18 全存在 | 0 | 6 全匹配 | 含 `docs/images/*.svg`、`scripts/*.ps1`、`docs/*.md`、`LICENSE`、`CONTRIBUTING.md` |
| `README.zh-CN.md` | 18 全存在 | 0 | 6 全匹配 | 锚点按 GitHub slug 规则计算（CJK 保留） |
| `CONTRIBUTING.md` | 1 存在（`:97` `docs/releases`） | **2** | 0 | `:12`、`:106` 为 `file:///`（Windows 专属，远程坏链） |
| `docs/TESTING.md` | 0 | **1** | 0 | 仅 1 条链接即 `:11` `file:///` |
| `docs/WORKFLOW.md` | 0 | **1** | 0 | 仅 1 条链接即 `:92` `file:///` |

- 5 个文件中无引用式链接定义（`^\[x\]:`）`[亲自验证]`。
- 当前唯一损坏的链接就是 1(a) 的 4 处 `file:///`；相对化后目标全部存在 `[亲自验证]`。
- 可复用于 `tests/onboarding-surface.test.ts` 的规则：提取 `\[[^\]]*\]\(([^)\s]+)\)`、`(?:src|srcset)="([^"]+)"`（`srcset` 含逗号时需拆分），跳过 `http(s):`/`mailto:`/`#`，按所在文件目录 `path.resolve` 后 `fs.existsSync`；锚点用 GitHub slug 规则比对标题。

### 4.2 YAML（PyYAML 6.0.3 `yaml.safe_load`；Node 无 `yaml`/`js-yaml` 包，未安装任何依赖）`[亲自验证]`

- `.github/ISSUE_TEMPLATE/bug_report.yml`：解析 OK；键 `name/description/title/labels/body`；`body` 10 项，类型 `markdown×1, textarea×5, input×3, checkboxes×1`；`required: true` 为 `reproduction, expected, actual, obsidian-version, t3code-version, plugin-version`，`data-loss` 为 false。
- `.github/ISSUE_TEMPLATE/feature_request.yml`：解析 OK；`body` 5 项（`textarea×3, input×2`）；必填为 `problem, proposal, prd-reference`（后者本轮应改可选）；`milestone` 无 `validations`（可选）。
- `.github/workflows/ci.yml`、`.github/workflows/release.yml`：均解析 OK。
- 只读 `gh label list -R sido-meet/T3-Codian`：`type:bug`、`type:feature` 标签均存在，模板 `labels` 有效 `[亲自验证]`。
- 无 `.github/ISSUE_TEMPLATE/config.yml`（空 Issue 保持默认启用），非缺陷。

## 5. 密钥 / 敏感信息快扫（仅跟踪文件）

- 文件名扫描 `secret|token|credential|\.env|\.pem|\.key|id_rsa|\.p12|\.pfx`：0 个命中；`git ls-files` 无 `.env*`/密钥文件 `[亲自验证]`。
- 内容模式扫描（排除 `package-lock.json`）：AWS `AKIA…`、GitHub `ghp_/gho_/github_pat_`、`sk-…`、Slack `xox…`、Google `AIza…`、私有密钥头、Lark `tenant_access_token`/`app_secret`/`cli_<hex>`：0 命中 `[亲自验证]`。
- 泛化赋值正则仅命中测试假值：`tests/auth.test.ts:217`（`token: 'tok-sh…'`）、`tests/mock-server-e2e.test.ts:488`（`token: 'e2e-se…'`），明显为夹具，非真实凭据（值已脱敏）`[亲自验证]`。
- `lark/feishu` 文本仅出现在历史说明：`CLAUDE.md:70`、`docs/STATUS.md:391`、`docs/autonomous-dev/LESSONS.md:7-8`、`docs/releases/2026-12-19-v0.3.0-release-report.md:68`、`.gitignore:50-53`；无 token 值。历史重写已清除（2026-12-19），当前跟踪树按上述模式**未发现明显密钥**（不等于密码学证明）`[亲自验证]`。
- `.claude/settings.json`、`scripts/autonomous-dev/config.json`：仅 Hooks 与参数配置，无凭据 `[亲自验证]`。

## 6. 关键结论

- R6 必须修复的卫生问题集中在 4 个文件：`CONTRIBUTING.md`（`:12,106` 绝对链接 + 中文/`npm test`）、`docs/TESTING.md:11`、`docs/WORKFLOW.md:92`、两个 PowerShell 脚本的 `-VaultPath` 默认值（`deploy:3`、`rollback:3`）。
- `file:///` 共 48 处，本轮仅需处理 4 处；33 处在历史归档（范围外），11 处是自主研发记录里的文本引用（保留）。
- 模板占位符实际有 3 个过期值（Obsidian `1.8.10`、T3 Code `0.6.2`、插件 `0.1.0`），并非只有 `0.6.2`/`0.1.0`；`feature_request.yml` 另有 `MVP v0.1` 占位与 PRD 必填。
- 5 个活跃文档现有相对链接全部可达；4 处 `file:///` 是仅有的坏链；两份 Issue 模板与两份工作流 YAML 均合法，标签存在。
- 跟踪树未发现密钥；唯一"疑似"命中是测试夹具；`.github`/README/package/manifest 无个人绝对路径。

## 7. 建议 BACKLOG 任务（7 项评分）

评分 1–5；`Priority = V × S × E × F / (Dev + Maint + Risk)`。

| # | 任务 | V | S | E | F | Dev | Maint | Risk | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| H1 | 历史公开文档路径清理与脱敏：`docs/research/*` 25 处、`docs/superpowers/plans/*` 8 处 `file:///`；`docs/STATUS.md` 7 行、`docs/releases/2026-11-28` 6 行 `E:\Documents` | 2 | 3 | 5 | 4 | 2 | 1 | 1 | 30.0 | 公开仓库残留维护者路径；低成本低风险，但链接指向未跟踪 `.research_repos`，宜标注归档而非仅改相对路径 |
| H2 | `docs/TESTING.md`/`docs/WORKFLOW.md` 按 0.3.x 重写：测试文件清单、5 条 CI 命令、覆盖率阈值、端口示例、版本头 | 3 | 4 | 5 | 4 | 3 | 1 | 1 | 48.0 | R6 只修 2 处链接；两文其余内容仍停留在 MVP 时代，会误导贡献者 |
| H3 | 活跃架构文档与端口示例统一：`docs/ARCHITECTURE.md:61,160`、`docs/PRD.md:60,152`、`docs/adr/0001:21`、`docs/TESTING.md:86`，并移除 `src/t3/connection.ts:8` 错误提示里的 `3425` | 2 | 3 | 4 | 4 | 2 | 1 | 1 | 19.2 | 3425 非 T3 服务（研究 15）；错误提示会误导排障；涉及 `src/` 需单独一轮 |
| H4 | 安全边界字符串去个人路径：`policy.mjs:435`、`install-scheduled-task.ps1:41`、`prompt.md:15`、`CLAUDE.md:54`、`GOAL.md:52`、`.claude/agents/*`、`SCHEDULER.md`、`tests/autonomous-dev-policy.test.ts` 改用通用示例路径 | 2 | 2 | 5 | 3 | 2 | 1 | 2 | 10.0 | 公开仓库暴露维护者本机路径；但属自主运行安全边界，改动需主循环/用户确认，收益有限 |

## 8. 待验证问题

1. R6 契约测试是否要求 README（en/zh）Development 段也列全 5 条 CI 命令？计划只明确 CONTRIBUTING 与 PR 模板；当前两份 README 仅 4 条（`:215-221`）。
2. `docs/research/*.md` 历史链接相对化后仍指向 `.gitignore:48` 忽略的 `.research_repos/`，在 GitHub 仍不可达 —— 应改链接还是改标注？
3. `bug_report.yml:40` Obsidian 占位 `1.8.10` 也应改 `1.15.1`（计划验收 #3 已含），实施时请一并断言。
4. 页内锚点结果基于 GitHub slug 算法本地计算，未在 GitHub 网页实测（预期一致）。
5. 公开仓库中 `CLAUDE.md`/`GOAL.md`/`.claude/agents/*`/`SCHEDULER.md`/`policy.mjs` 及测试含维护者本机真实路径（`E:\Documents\Obsidian-Vault`、`E:\Projects\T3-Codian`）—— 是否接受公开，或列后续脱敏？
