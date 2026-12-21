# 25 — R6 贡献表面审计与修复文本（CONTRIBUTING / Issue 模板 / PR 模板 / SECURITY / 断链）

- 基线：`feat/autonomous-dev` @ `b171910`（= `origin/main`，release `0.3.2`）；只读审计，未改源码/配置，只写本报告。
- 对应：BL-005；`docs/superpowers/plans/2026-12-20-r6-onboarding-deploy-guard.md` 验收标准 3–7。
- 证据标签：`[亲自验证]` 本机命令/API 输出；`[源码确认]` 仓库 `file:line`；`[文档描述]` 官方文档；`[推测]` 推断。

## 1. 已核实事实

### 1.1 `file:///` 与本机绝对路径清单

**活跃文档（R6 范围内，共 4 处，均为 `file:///E:/…/T3-Codian/…` 形式）** `[亲自验证]`：

| 位置 | 链接文字 | 目标（仓库相对） | 替换为 |
| --- | --- | --- | --- |
| `CONTRIBUTING.md:12` | `AGENTS.md` | `AGENTS.md` | `(AGENTS.md)`（随全文重写） |
| `CONTRIBUTING.md:106` | `Architecture Decision Record (ADR)` | `docs/adr/README.md` | `(docs/adr/README.md)`（随全文重写） |
| `docs/TESTING.md:11` | `AGENTS.md` | `AGENTS.md` | `(../AGENTS.md)` |
| `docs/WORKFLOW.md:92` | `docs/STATUS.md` | `docs/STATUS.md` | `(STATUS.md)` |

- 这三份文件无其他盘符绝对路径、`/Users/` 或 `~/` 引用（`git grep` 核对）`[亲自验证]`。
- 相对路径可达性：`docs/../AGENTS.md`、`docs/STATUS.md` 均存在 `[亲自验证]`。
- **历史归档（本轮范围外，不改）**：`docs/research/claudian.md`（11 处）、`docs/research/t3-obsidian.md`（6）、`docs/research/t3code.md`（8），均指向 `.research_repos/`；`docs/superpowers/plans/2026-11-18-issue-1-plugin-scaffold.md`（1）、`docs/superpowers/plans/mvp-v0.1.md`（1）。合计 27 处 `file:///` `[亲自验证]`。
- **其他非 `file:///` 本机路径（范围外，留作后续）**：`docs/STATUS.md` 多处历史部署记录（`:167,:174,:187–190,:289,:381` 等）；`docs/releases/2026-11-28-m7-m8-acceptance-report.md:3,6,74–75,86,91,97`；`CLAUDE.md:54,68`；`scripts/autonomous-dev/{prompt.md:15,install-scheduled-task.ps1:41}`；`tests/autonomous-dev-policy.test.ts:267,274,275`；`.claude/agents/*.md`；`docs/autonomous-dev/**` 为内部记忆/今日审计报告中的引用文本。

### 1.2 CI 事实 vs 当前贡献文档 `[源码确认]`

`.github/workflows/ci.yml` 在 `ubuntu-latest` 与 `windows-latest`（`:17-18`）依次执行：stray gitlink 守卫（`:23-30`）→ `npm ci` → `npm audit --omit=dev --audit-level=high`（`:37-38`）→ `npm run typecheck` → `npm run lint` → `npm run lint:obsidian` → `npm run test:coverage` → `npm run build` → 产物存在性检查（`:49-54`）。

| 门禁 | `ci.yml` | `CONTRIBUTING.md` 现状 | PR 模板现状 | `README.md:234` |
| --- | --- | --- | --- | --- |
| `typecheck` | `:39-40` | 未提（仅 `:33` `npm test` + `npm run build`） | `:13` | 泛称 typecheck |
| `lint` | `:41-42` | 未提 | `:14` | 泛称 lint |
| `lint:obsidian` | `:43-44` | 未提 | **缺失** | 缺失 |
| `test:coverage` | `:45-46` | `:33` 写 `npm test`（仅 `vitest run`） | `:15` 写 `npm test` | 泛称 test |
| `build` | `:47-48` | `:33` 有 | `:16` 有 | 泛称 build |

其他不一致：`CONTRIBUTING.md:28-32` 分支类型缺 `refactor/<short-description>`（`AGENTS.md:30-35` 有五类）；`feature_request.yml:25-32` 的 `prd-reference` 为必填、`:37` 占位符 `MVP v0.1` 已过时；`bug_report.yml:40,47,54` 占位符为 `1.8.10` / `0.6.2` / `0.1.0`；`CONTRIBUTING.md:97` 要求核对 `docs/releases/` 对应版本报告，但该目录目前只有 `2026-11-28-m7-m8-acceptance-report.md` 与 `2026-12-19-v0.3.0-release-report.md`（0.3.1/0.3.2 缺失）`[亲自验证]`。`AGENTS.md` 全文中文且含 15 条铁律、分支规范、ADR 要求（`AGENTS.md:7-59`）。

### 1.3 Issue Forms 语法与仓库元数据

- GitHub 官方 schema：顶层 `name`、`description`、`body` 必填，`title`、`labels`、`assignees` 可选；`body` 元素 `type` ∈ `checkboxes|dropdown|input|markdown|textarea`（`upload` 视功能开关），`id` 除 `markdown` 外必填且唯一，`attributes` 必填，`validations.required` 为布尔；`markdown` 的 `attributes.value` 必填；`checkboxes` 的 `attributes.options` 每项含 `label`（`required` 可选）。（来源：<https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-issue-forms> 与 `…/syntax-for-githubs-form-schema`，经 `gh api repos/github/docs` 读取，访问 2026-12-20）`[文档描述]`。
- 仓库标签 `type:bug`、`type:feature` 均已存在（`gh label list`，2026-12-20）`[亲自验证]`，模板默认标签保持不变。
- `t3 --version` 实跑输出 `t3 v0.1.18-nightly.20261219.6491`（`cmd /c %USERPROFILE%\.t3\bin\t3.cmd --version`）`[亲自验证]`；Obsidian 版本基线 `1.15.1` 见本计划「已核实事实」与 `docs/STATUS.md:174`；插件版本 `manifest.json:4` = `0.3.2` `[源码确认]`。
- `node_modules` 无 `yaml` / `js-yaml` 可解析；本机 Python 有 PyYAML `6.0.3`（仅用于本轮验证，测试不得依赖 Python 或新增依赖）`[亲自验证]`。

### 1.4 SECURITY.md 事实约束

- `gh api repos/sido-meet/T3-Codian/private-vulnerability-reporting` → `{"enabled":false}`；`community/profile` → `security: null`、`contributing` 已指向 `blob/main/CONTRIBUTING.md`（当前仍是中文版）`[亲自验证]`（访问 2026-12-20）。
- 上游 `gh api repos/pingdotgg/t3code/private-vulnerability-reporting` → `{"enabled":true}`；上游无 SECURITY 文件（`community/profile` `files.security: null`）`[亲自验证]`（访问 2026-12-20）。
- 维护者：`manifest.json:8` `authorUrl` = `https://github.com/sido-meet`；`gh api users/sido-meet` 仅有 `login: sido-meet`、`name: sido`，无公开 email/blog/twitter `[亲自验证]`。**不得写任何邮箱、SLA、赏金或“Security 标签页可私密报告”。**

### 1.5 语言决定

英文用于 `CONTRIBUTING.md`、`SECURITY.md`、两个 issue 表单、PR 模板：仓库主 README、CHANGELOG、Release 报告/说明与近期提交均为英文，外部贡献者面向 GitHub 英文界面。`AGENTS.md`（`AGENTS.md:1-59`）与 `docs/{TESTING,WORKFLOW,STATUS}.md`、`docs/adr/README.md` 保持中文；CONTRIBUTING 链接 `AGENTS.md` 时用一句英文说明“written in Chinese, the repository's normative 15-rule engineering guide”。`README.zh-CN.md:234` 已链接英文 CONTRIBUTING，可接受（非本文件所有权）。

## 2. 建议精确内容

### 2.1 `CONTRIBUTING.md`（英文重写，章节大纲 + 必须出现的原句/命令）

1. `# Contributing to T3-Codian`；开头说明仓库/插件定位并加安全提示：`> **Security issues:** do not open a public issue with exploit details. Follow [SECURITY.md](SECURITY.md) instead.`
2. `## Ground rules`（6 条）：不直接推 `main`、禁止 `--force`、不提交真实 Vault 内容/令牌/配对码（用隔离 test vault）、先验收标准与计划、AI Agent 同时遵守 `[AGENTS.md](AGENTS.md)`（written in Chinese, 15 non-negotiable rules；Agent 不得合并 PR/发布）、独立审查。
3. `## Branching and workflow`：trunk-based 短分支，从最新 `main` 切；五类命名 `feat/<issue-id>-<short-description>`、`fix/<issue-id>-<short-description>`、`refactor/<short-description>`、`docs/<short-description>`、`chore/<short-description>`；流程：issue → branch → tests first → 跑全 5 门禁 → PR（含真实输出）→ owner 审阅合并。
4. `## Development setup`：Prerequisites: Node.js 22 (the version used by CI) and npm；`npm ci`。
5. `## Testing and quality gates`：表格列出全部 5 条命令（`npm run typecheck`、`npm run lint`、`npm run lint:obsidian`、`npm run test:coverage`、`npm run build`），逐条说明；再说明 CI 额外步骤（`ubuntu-latest` + `windows-latest`、`npm audit --omit=dev --audit-level=high`、产物存在性、stray gitlink 守卫）；规则：新行为/修 Bug 须有测试且先红后绿、禁止跳过/假测试、未实跑不得宣称完成（PR 贴真实输出）、不新增运行时依赖、bundle 硬上限 288 KiB（链接 `docs/adr/0009-bundle-budget-288kib.md`）、Windows 下 coverage 用 PowerShell（Git Bash 盘符大小写会触发重复条目阈值失败，见 `docs/autonomous-dev/LESSONS.md:52`）。
6. `## Commit messages`：Conventional Commits `<type>(<scope>): <short description>` + 可选 body/footer（如 `Closes #123`）；types：`feat`、`fix`、`docs`、`refactor`、`test`、`chore`。
7. `## Pull requests`：聚焦单一 issue；填 `[pull request template](.github/PULL_REQUEST_TEMPLATE.md)` 并附 5 条命令真实输出；`Closes #N` / `Related #N`；完成阶段/里程碑/关键任务时更新 `[docs/STATUS.md](docs/STATUS.md)`；可能写入 Vault 的行为只可在用户显式操作后发生；CI 双平台绿；AI Agent 不得合并。
8. `## Releases (maintainers only)`：仅仓库所有者打 tag/发布；贡献者与 AI Agent 不得创建 tag、发布 GitHub Release 或发布到 npm/社区目录。步骤：
   - 1) 已批准 PR 合入 `main`，确认 CI 绿；
   - 2) `manifest.json` 与 `package.json` 版本一致并升至 `x.y.z`，更新 `versions.json`（`tests/manifest.test.ts:35-38` 要求当前版本映射 `minAppVersion`），在 `CHANGELOG.md` 写 `## [x.y.z] - <date>`；标题与日期会原样进入 Release 正文，日期不符先改；`scripts/release-notes.mjs` 拒绝 `Unreleased` / `Not published`、缺节、空节、只有标题的节（`scripts/releasePolicy.mjs:7,92-94,101-103`）；
   - 3) 本地预检（与 `.github/workflows/release.yml:24-31` 同源）：`npm ci` → `npm run build` → `node scripts/verify-bundle.mjs x.y.z`（`main.js` 存在且 <294,912 B、`obsidian` external、manifest/package 版本一致、tag 等于 manifest 且为 `x.y.z`，`scripts/bundlePolicy.mjs:15-40`）→ `node scripts/release-notes.mjs x.y.z`（不带输出路径写入系统临时目录，不在仓库根留文件；Git Bash 与 PowerShell 命令一致）；
   - 4) `git tag -a x.y.z -m "T3-Codian x.y.z - <one-line summary>"` 与 `git push origin x.y.z`；工作流重建、校验 tag、生成正文、创建 Release 并上传 `main.js`/`manifest.json`/`styles.css`（`.github/workflows/release.yml:32-40`）；
   - 5) 在 `[docs/releases/](docs/releases/)` 新增或更新该版本发布报告，产物字节数与 SHA-256 须与 Release 页面资产一致（沿用 `2026-12-19-v0.3.0-release-report.md:11-23` 的写法）。
   - 末尾 gitlink 警告：`main` 上存在无 `.gitmodules` 的 mode `160000` 条目会使 `actions/checkout` 以 128 失败、Release 工作流中止；检查命令 `git ls-files -s | awk '$1 == 160000'`（Git Bash）/ `git ls-files -s | Where-Object { $_ -match '^160000' }`（PowerShell），打 tag 前修复。
9. `## Issues and feature requests`：用 issue 模板；安全漏洞走 `[SECURITY.md](SECURITY.md)`；重大架构/协议决策写 ADR，见 `[docs/adr/README.md](docs/adr/README.md)`。
10. 全文禁止出现：`file:///`、盘符路径、`npm test`（避免与 CI 口径混淆）、任何真实 Vault 路径；链接只用仓库相对路径。

### 2.2 `.github/ISSUE_TEMPLATE/bug_report.yml`（全文；PyYAML 6.0.3 解析与本文件 schema 校验通过）

```yaml
name: Bug report
description: Report a defect in T3-Codian with steps to reproduce and environment details
title: "[Bug] "
labels: ["type:bug"]
body:
  - type: markdown
    attributes:
      value: |
        Thanks for reporting a problem. Please provide the smallest steps that reproduce it, and redact any secrets or private note content.

        **Security issues:** do not post exploit details in a public issue. Follow [SECURITY.md](https://github.com/sido-meet/T3-Codian/blob/main/SECURITY.md) instead.
  - type: textarea
    id: reproduction
    attributes:
      label: Steps to reproduce
      description: List the actions that trigger the bug, in order.
      placeholder: |
        1. Open Obsidian with T3-Codian installed in a test vault
        2. ...
        3. ...
    validations:
      required: true
  - type: textarea
    id: expected
    attributes:
      label: Expected behavior
      description: What did you expect to happen?
    validations:
      required: true
  - type: textarea
    id: actual
    attributes:
      label: Actual behavior
      description: What happened instead? Include the exact error message or notice text.
    validations:
      required: true
  - type: textarea
    id: logs
    attributes:
      label: Relevant logs
      description: Output from the Obsidian developer console (Ctrl+Shift+I) or the T3 Code server log. Redact tokens, pairing codes, and vault content.
    validations:
      required: false
  - type: input
    id: obsidian-version
    attributes:
      label: Obsidian version
      description: Shown in Obsidian under Settings → About → Current version.
      placeholder: "1.15.1"
    validations:
      required: true
  - type: input
    id: t3code-version
    attributes:
      label: T3 Code version
      description: "Output of `t3 --version` (or the version shown in T3 Code under Settings → About)."
      placeholder: "0.1.18-nightly.20261219.6491"
    validations:
      required: true
  - type: input
    id: plugin-version
    attributes:
      label: T3-Codian version
      description: "Shown for T3-Codian in Obsidian under Settings → Community plugins, or as `version` in the plugin's manifest.json."
      placeholder: "0.3.2"
    validations:
      required: true
  - type: checkboxes
    id: vault-safety
    attributes:
      label: Vault safety
      description: Confirm that you reproduced the issue in an isolated test vault.
      options:
        - label: I reproduced this using a test vault (for example `test-vault`), not my real vault, and no real notes were damaged.
          required: false
  - type: textarea
    id: data-loss
    attributes:
      label: Did any notes get lost or modified?
      description: If yes, describe the affected notes and what you expected instead. Do not paste private note content.
    validations:
      required: false
```

### 2.3 `.github/ISSUE_TEMPLATE/feature_request.yml`（全文；已解析校验）

```yaml
name: Feature request
description: Propose a new feature or an improvement to a T3-Codian workflow
title: "[Feature] "
labels: ["type:feature"]
body:
  - type: markdown
    attributes:
      value: |
        Thanks for suggesting an improvement. Please describe the workflow or problem first, then the change you would like to see. Search existing issues before opening a new one.
  - type: textarea
    id: problem
    attributes:
      label: Problem or workflow
      description: What are you trying to do in Obsidian, and what gets in the way today?
    validations:
      required: true
  - type: textarea
    id: proposal
    attributes:
      label: Proposed change and expected benefit
      description: What should T3-Codian do instead, and how would that improve your workflow?
    validations:
      required: true
  - type: textarea
    id: alternatives
    attributes:
      label: Alternatives considered
      description: Other approaches you considered and why they fall short.
    validations:
      required: false
  - type: input
    id: prd-reference
    attributes:
      label: Related PRD requirement (optional)
      description: Internal tracking ID from docs/PRD.md, for example F-04. Leave blank if you do not know it.
      placeholder: F-04
    validations:
      required: false
  - type: input
    id: milestone
    attributes:
      label: Target milestone (optional)
      description: Optional. Leave blank if you are unsure.
    validations:
      required: false
```

### 2.4 `.github/PULL_REQUEST_TEMPLATE.md`（全文）

```markdown
## Related issue

<!-- Closes #N or Related #N -->

## What changed and why

<!-- Describe what this PR does and why. Keep it focused on one issue or closely related change. -->

## Verification evidence

<!-- Paste the real output of all five CI gate commands. "Passed" or similar claims without output are not accepted. -->

- `npm run typecheck`:
- `npm run lint`:
- `npm run lint:obsidian`:
- `npm run test:coverage`:
- `npm run build`:

## Checklist

- [ ] New or changed behavior is covered by tests, and bug fixes include a test that failed before the fix (TDD).
- [ ] An independent review was completed before opening this PR (required for AI-agent contributions).
- [ ] `docs/STATUS.md` was updated if this change completes a stage, milestone, or key task.
- [ ] Behavior that can write to a vault happens only after explicit user action; the diff contains no real vault content, tokens, or pairing codes.
- [ ] No new runtime dependency was added (explain in the issue if one is required).

## Merge

This PR is reviewed and merged by the repository maintainer. AI agents must not merge pull requests.
```

### 2.5 `SECURITY.md`（新文件全文）

```markdown
# Security Policy

T3-Codian (`t-three-codian`) is an Obsidian desktop plugin that connects to a local or explicitly configured remote T3 Code server. It can read vault content that the user attaches as context, and it can propose note edits through the native edit protocol (`t3c-edit`), which require explicit user approval. We take reports about the plugin's security boundaries seriously.

## Supported versions

Security fixes are made on the latest release on `main` only.

| Version | Supported |
| --- | --- |
| `0.3.2` (latest release) | Yes |
| Earlier versions (`0.3.1`, `0.3.0`, `0.2.x`, and older) | No |

T3-Codian requires Obsidian desktop 1.7.2 or newer (`minAppVersion`) and is desktop-only (`isDesktopOnly: true`).

## Reporting a vulnerability

**GitHub private vulnerability reporting is currently not enabled for this repository**, so there is no "Report a vulnerability" button under the Security tab. Please do not open a public issue that contains exploit details, proof-of-concept code, logs with secrets, or private note content.

Instead:

1. Contact the maintainer [@sido-meet](https://github.com/sido-meet) on GitHub to arrange a private channel. If you must open a public issue to make contact, keep it to a short request for a private channel with no vulnerability details.
2. Share the details privately once the channel is arranged.

Include as much of the following as you can:

- The affected T3-Codian version (`manifest.json` `version`), Obsidian version, and T3 Code version (`t3 --version`).
- Whether the connection is local or the experimental remote T3 Code connection.
- The plugin-specific security boundary you believe is broken, with impact and minimal reproduction steps using an isolated test vault.
- Any relevant logs or screenshots with tokens, pairing codes, API keys, personal paths, and real note content removed.
- Whether you plan to disclose publicly, and whether you would like credit.

**Never include real vault content, note text, API tokens, bearer tokens, or T3 pairing codes** in issues, pull requests, logs, screenshots, or reproduction files. Use an isolated test vault and synthetic fixtures.

This project is maintained through the `sido-meet` GitHub account on a best-effort basis. There is no bug bounty and no guaranteed response time or disclosure deadline.

## Scope

### In scope (T3-Codian plugin)

- Bypassing the vault safety guard, the overlapping-vault protection, or the approval-required send rules (for example, a send or CLI fallback that should have been blocked).
- Path traversal or symlink/junction escapes in the native edit protocol, note creation, Skills installation, or any other write path.
- Persistence or leakage of secrets: T3 API/bearer tokens, one-time pairing codes, or pairing URLs written to `data.json`, logs, exports, screenshots, or sent to an unintended origin (remote tokens are intended to be memory-only).
- Remote connection validation flaws: accepting plain `http://` origins, downgrade or non-TLS WebSocket connections, connecting to an unintended host, or sending the local workspace `cwd` to a remote host.
- Markdown/HTML sanitization escapes that allow script execution or data exfiltration through rendered chat or note content.
- Unsafe defaults or failures in the deployment and rollback scripts (`scripts/deploy-obsidian.ps1`, `scripts/rollback-obsidian.ps1`), such as writing without an explicit `-VaultPath` or mishandling backups.
- Supply-chain or release-pipeline weaknesses in this repository (workflows, tag/bundle verification, release notes generation).

### Out of scope

- Vulnerabilities in **T3 Code** itself (server, CLI, desktop app, agents): report them to the upstream project [pingdotgg/t3code](https://github.com/pingdotgg/t3code) (private vulnerability reporting is enabled there).
- Vulnerabilities in **Obsidian** desktop or its plugin sandbox: report them to Obsidian.
- Vulnerabilities in model providers or agent CLIs (for example Codex, Claude, Antigravity, or other providers): report them to the respective provider.
- Malicious or vulnerable third-party vault plugins, themes, or snippets, or a host that is already compromised (an attacker who controls the operating system, the vault files, or the T3 Code server).
- The documented, user-initiated behavior of reading selected vault notes, sending attached context to the configured local T3 Code server/provider, or writing notes after explicit Diff approval.
- Hardening suggestions without a concrete attack scenario; these are welcome as normal feature or documentation issues.

## Good-faith research

We welcome good-faith security research that respects user privacy and does not damage data or disrupt services. Test only against your own isolated test vault and local T3 Code instance; do not access other users' vaults, accounts, or servers. Do not use the experimental remote connection against servers you do not own or operate.
```

### 2.6 两处断链替换（各只改 1 行，保持中文原文与 CRLF 工作区/`i/lf` 索引不变，`.gitattributes` `* text=auto eol=lf`）

- `docs/TESTING.md:11`：`[AGENTS.md](file:///…/AGENTS.md)` → `[AGENTS.md](../AGENTS.md)`（整行其余文字不变）。
- `docs/WORKFLOW.md:92`：`[docs/STATUS.md](file:///…/docs/STATUS.md)` → `[docs/STATUS.md](STATUS.md)`（整行其余文字不变）。

## 3. 静态测试清单（`tests/onboarding-surface.test.ts`；无 YAML 依赖）

- 读文件用 `new URL('../<path>', import.meta.url)`；正则统一容忍 CRLF（先 `text.replace(/\r\n/g, '\n')`）。
- `file:///` 与本地路径：`CONTRIBUTING.md`、`SECURITY.md`、`docs/TESTING.md`、`docs/WORKFLOW.md`、`.github/ISSUE_TEMPLATE/*.yml`、`.github/PULL_REQUEST_TEMPLATE.md` 均不含 `file:///`、`/(^|[^A-Za-z0-9])[A-Za-z]:[\\/]/m`、`/Users/`、`~/`。
- 断链（正向）：`docs/TESTING.md` 含 `](../AGENTS.md)`；`docs/WORKFLOW.md` 含 `](STATUS.md)`；目标存在。
- 门禁一致性：从 `package.json.scripts` 取 `typecheck`、`lint`、`lint:obsidian`、`test:coverage`、`build`，断言 `CONTRIBUTING.md` 与 PR 模板都含每条 `npm run <name>`，并断言 `.github/workflows/ci.yml` 含每条 `npm run <name>`；可选断言这两份文档不含 `npm test`。
- CONTRIBUTING 链接：含 `](AGENTS.md)`、`](SECURITY.md)`、`](docs/adr/README.md)`、`](docs/releases/)` 且目标存在；另对所有 `](...)` 非 `http(s)/#` 相对链接做 `existsSync(fileURLToPath(new URL(link, fileUrl)))`（去掉 `#anchor`）。
- CONTRIBUTING 规则关键字：5 个分支前缀 `feat/` `fix/` `refactor/` `docs/` `chore/`；Conventional Commits 占位 `<type>(<scope>):`；types `feat/fix/docs/refactor/test/chore`；`verify-bundle.mjs x.y.z`、`release-notes.mjs x.y.z`、`git tag -a x.y.z`、`git push origin x.y.z`、`Unreleased`、`Not published`、`160000`、`git ls-files -s`、`docs/STATUS.md`、`AGENTS.md`、`SECURITY.md`、`288 KiB`。
- Issue 表单结构：顶层含 `^name:`、`^description:`、`^title:`、`^labels:`、`^body:`；对每个 `^  - type: (\w+)` 块断言 type 属于 `markdown|textarea|input|dropdown|checkboxes`；块内 `id:` 唯一（markdown 可无）；`textarea|input` 块必须有 `validations:` 与 `required:` 布尔；`checkboxes` 块含 `options:` 且每项含 `label:`。
- bug 模板值：`obsidian-version` 块 `placeholder: "1.15.1"`；`t3code-version` 块 `placeholder: "0.1.18-nightly.20261219.6491"` 且 description 含 `t3 --version`；`plugin-version` 块 `placeholder: "0.3.2"`；labels 为 `["type:bug"]`；无旧值 `1.8.10`/`0.6.2`（全局）且旧占位符正则不应命中；含 `SECURITY.md`。
- feature 模板：`prd-reference` 块内 `required: false` 且无 `required: true`；`problem`、`proposal` 为 `required: true`；`milestone` 块存在且无 `MVP v0.1`。
- PR 模板：含五条命令（含 `npm run lint:obsidian`）；含 TDD、独立审查、`docs/STATUS.md`、vault、AI agents 不合并的清单项；无 `npm test`。
- SECURITY：含 `sido-meet`、`https://github.com/sido-meet`；匹配 `/private vulnerability reporting[^.\n]*not enabled/i`；含 `pingdotgg/t3code`、`0.3.2`（建议读 `manifest.json` 的 `version` 动态断言）；含 `pairing code`、`token`、`symlink`、`http://`、`cwd`、`sanitiz`、`deploy-obsidian.ps1`、`rollback-obsidian.ps1`、`real vault content`、`isolated test vault`；不含邮箱正则 `/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/`；不含 `SLA`、`we offer a bounty`；含 `no bug bounty`。
- 英文断言：CONTRIBUTING、SECURITY、PR 模板、两份 issue 模板均不含 CJK（`[\u4e00-\u9fff]`）；`docs/TESTING.md`、`docs/WORKFLOW.md` 保持中文（可选断言仍含中文）。
- 版本占位符权衡：`0.3.2` 硬编码会在下次发版时失败；若希望发版即提醒，断言 `plugin-version` 占位符 === `manifest.version`（当前即 0.3.2）；若不想耦合，退化为 `/^\d+\.\d+\.\d+$/`。建议前者并在测试注释说明“发版时同步更新模板”。
- 其他：不要 `import 'yaml'`；不要 `execFile('python')`（CI runner 不保证有 Python）。

## 4. 关键结论

- 活跃文档共 4 处 `file:///` 断链（CONTRIBUTING 2、TESTING 1、WORKFLOW 1），历史归档另有 27 处（5 个文件），本轮只修前者，且测试只扫描活跃文件。
- CI 真相是 5 条命令 + `npm ci`、`npm audit --omit=dev --audit-level=high`、产物检查、gitlink 守卫与双 OS 矩阵；CONTRIBUTING/PR 模板/`README.md:234` 仍停留在 4 条或 `npm test` 口径，PR 模板缺 `lint:obsidian`。
- Issue Forms schema 与标签均已核实，`prd-reference` 改可选、占位符改为真实版本线并提示 `t3 --version`；两份 YAML 已用 PyYAML 解析并通过字段校验。
- SECURITY 只能写“私密漏洞报告当前未启用 → 联系 GitHub `@sido-meet`”，不得承诺 Security 标签页/邮箱/SLA/赏金；上游 `pingdotgg/t3code` 已启用私密报告，作为越界路由。
- 贡献表面四件套统一英文，`AGENTS.md` 与中文文档保持中文并以一句话说明；所有链接使用仓库相对路径。

## 5. 候选 Backlog（7 项评分；Priority = U×S×E×F / (Dc+Mc+Rk)）

| 任务 | U | S | E | F | Dc | Mc | Rk | Priority | 理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-005 完成：英文 CONTRIBUTING + SECURITY.md + 两份 issue 模板 + PR 模板 + 2 处断链（本报告第 2 节） | 4 | 4 | 5 | 5 | 1 | 1 | 1 | **133.3** | 公开贡献面中文化+坏链+门禁口径错误，实测证据充分、纯文档低风险 |
| 启用 GitHub 私密漏洞报告并补 `.github/ISSUE_TEMPLATE/config.yml`（链接 SECURITY/讨论区） | 3 | 3 | 5 | 4 | 1 | 1 | 1 | **60.0** | 当前 `enabled:false` 已核实；启用仓库设置需用户授权，属维护者动作 |
| 清理 `docs/STATUS.md` / `docs/releases/2026-11-28-*` 历史本机路径并回写 0.3.1/0.3.2 发布报告 | 2 | 2 | 5 | 4 | 1 | 1 | 1 | **26.7** | 政策要求 `docs/releases/` 报告但两版缺失；历史记录含本机路径，纯文档 |
| 历史归档 `docs/research/**`、`docs/superpowers/plans/**` 的 27 处 `file:///` 批量修复或加“历史快照”声明 | 2 | 2 | 5 | 3 | 2 | 1 | 1 | **15.0** | 仅影响归档可读性，涉及 `.research_repos` 已不存在的路径，优先级低 |

## 6. 待验证问题

1. GitHub 对两份 issue 表单的实际渲染与提交只能在分支推到 GitHub 后由维护者确认（本地仅 PyYAML 解析 + schema 校验）。
2. 插件版本占位符 `0.3.2` 会随发版过期：静态测试要绑定 `manifest.version`（发版提醒更新）还是仅校验 semver 形状？请测试所有者定夺。
3. 是否请用户授权启用本仓库的 GitHub 私密漏洞报告，使 SECURITY.md 未来可指向真实的 “Report a vulnerability” 表单？
4. `CONTRIBUTING.md:97` 的发布报告要求与 `docs/releases/` 缺 0.3.1/0.3.2 报告不一致：是历史豁免还是补报告（B5）？
5. 跨所有权协调：`README.md:234` / `README.zh-CN.md:234` 的 “typecheck, lint, test, and build” 与新增 5 门禁表述不一致，需 README 所有者同步为五条；`README.zh-CN.md` 是否注明 CONTRIBUTING 为英文版。
6. `AGENTS.md`、`docs/TESTING.md`、`docs/WORKFLOW.md`、`docs/STATUS.md`、`docs/adr/README.md` 保持中文，本轮仅改链接/新增英文表面——是否符合“国际化”后续预期？
