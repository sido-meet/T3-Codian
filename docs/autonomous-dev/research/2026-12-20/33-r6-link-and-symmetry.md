# 33 — Round 6 链接完整性、README 英中对称性与模板/文档卫生复检

- 日期：2026-12-20；分支 `feat/autonomous-dev`（未提交工作树，基于 `HEAD` b171910 + 本轮改动）
- 方法：Python 3.11.9 + PyYAML 6.0.3（`python -I`，脚本位于系统临时目录）逐链接/标题/代码块/表格解析；`git`、`rg`、`gh api`（只读）；curl 可达性抽查。全部为公开只读来源。
- 结论：**无阻塞项**。相对链接 0 断链、页内锚点 0 失配、EN/ZH 结构完全对称、issue YAML 合法、SECURITY 如实。首轮发现 1 处 `CONTRIBUTING.md` 与 CI 的表述矛盾 + 1 处 README 加粗标签小不一致 + 2 处范围外旧文档卫生项；**文档更新后复检（16:59 TST）为 PASS：前两项均已修复，无回归，详见 §8**。

## 1. 相对链接与锚点 `[亲自验证]`

| 文件 | 相对链接 | 页内锚点 | 结果 |
| --- | --- | --- | --- |
| `README.md` | 20（7 SVG 图 + `README.zh-CN.md` + 2 scripts + 5 `docs/*.md` + `LICENSE` + `CONTRIBUTING.md` + 2 `SECURITY.md`） | 7（导航 6 + L16 徽章 `#requirements`） | 全部目标存在；锚点全部命中 slug |
| `README.zh-CN.md` | 20（同上，互换 `README.md`） | 7（导航 6 + L16 `#系统要求`） | 全部目标存在；锚点全部命中 |
| `CONTRIBUTING.md` | 8（`SECURITY.md`×2、`AGENTS.md`、`docs/adr/0009-bundle-budget-288kib.md`、`.github/PULL_REQUEST_TEMPLATE.md`、`docs/STATUS.md`、`docs/releases/` 目录、`docs/adr/README.md`） | 1（`#releases-maintainers-only`） | 全部存在；锚点命中 `## Releases (maintainers only)` |
| `SECURITY.md` | 0 | 0 | — |
| `.github/PULL_REQUEST_TEMPLATE.md` | 0 | 0 | — |
| `.github/ISSUE_TEMPLATE/bug_report.yml` | 0（1 条外链 `.../blob/main/SECURITY.md`） | 0 | 见 §7-4（合并前 404，属预期） |
| `docs/TESTING.md:11` | `../AGENTS.md` | — | 存在（仓库根 `AGENTS.md`） |
| `docs/WORKFLOW.md:92` | `STATUS.md` | — | 存在（`docs/STATUS.md`） |

- 顶部导航 EN：`#quick-start`、`#installation`、`#usage`、`#configuration`、`#privacy--security`（`Privacy & security` → `privacy--security`）、`#troubleshooting` 全部匹配；ZH：`#快速开始`、`#安装`、`#使用`、`#配置`、`#隐私与安全`、`#常见问题` 全部匹配。
- 徽章锚点（嵌套链接，正则未捕获，已人工核对 L16）：EN `#requirements` → slug `requirements` ✓；ZH `#系统要求` → slug `系统要求` ✓。
- 外链：EN/ZH 各 14 个唯一目标（相同）；CONTRIBUTING 1 个；SECURITY 2 个；bug 模板 1 个。URL 语法全部合法（scheme + host，无空格）。
- 可达性（2026-12-20）：curl 对 `github.com` 直连多返回 000（环境网络限制，不判为文档失败），改用 `gh api`：`repos/pingdotgg/t3code`（MIT，默认 `main`）、`contents/docs/user/install.md`（9,912 B）、`repos/sido-meet/T3-Codian`（默认 `main`）、`releases/latest`=`0.3.2`（2026-12-20T03:02:04Z）均存在。curl 200：`t3.codes/download`、`t3.codes/install.ps1`、`t3.codes/install.sh`、`community.obsidian.md/plugins/t-three-codian`、`obsidian.md`、`conventionalcommits.org`、GitHub `actions/workflows/ci.yml`、shields.io 徽章。

## 2. README EN/ZH 结构对称 `[亲自验证]`

- 行数：EN 289 / ZH 289（以 `\n` 计数；均以换行结尾、LF、无 BOM）。`git diff --numstat -- README.md README.zh-CN.md` 输出两行，均为 `70 19`（新增 70 / 删除 19），增删规模一致。
- 标题：各 26 个 = h1×1 + h2×13 + h3×12（符合任务期望）；26 个标题的行号与级别逐一相同：

| 行 | 级别 | EN | ZH |
| --- | --- | --- | --- |
| 5 | h1 | T3-Codian | T3-Codian |
| 29 | h2 | Why T3-Codian | 为什么选择 T3-Codian |
| 38 | h2 | Features | 功能特性 |
| 62 | h2 | Requirements | 系统要求 |
| 69 | h3 | Before you start: T3 Code self-check | 开始之前：T3 Code 自检 |
| 96 | h2 | Installation | 安装 |
| 100 | h3 | Option A — Community plugins (recommended) | 方式 A —— 社区插件（推荐） |
| 107 | h3 | Option B — BRAT | 方式 B —— BRAT |
| 116 | h3 | Option C — Manual install | 方式 C —— 手动安装 |
| 125 | h3 | Option D — From source | 方式 D —— 从源码构建 |
| 146 | h2 | Quick start | 快速开始 |
| 155 | h3 | First-run checklist | 安装后自检清单 |
| 162 | h2 | Usage | 使用 |
| 164 | h3 | Layout and sessions | 布局与会话 |
| 174 | h3 | Context from your notes | 笔记上下文 |
| 181 | h3 | Agents, models, and permissions | Agent、模型与权限 |
| 188 | h3 | Streaming, approvals, and replies | 流式、审批与回复 |
| 197 | h3 | History and drafts | 历史与草稿 |
| 204 | h2 | Configuration | 配置 |
| 221 | h3 | Remote T3 Code (experimental) | 远程 T3 Code（实验性） |
| 230 | h2 | Privacy & security | 隐私与安全 |
| 250 | h2 | Troubleshooting | 常见问题 |
| 263 | h2 | Development | 开发 |
| 278 | h2 | Roadmap | 路线图 |
| 283 | h2 | Contributing | 贡献 |
| 287 | h2 | License | 许可证 |

- 与 `HEAD` 对比：h2 13 个文本与顺序完全一致（未新增/改名/移位）；h3 10 → 12（新增 L69 自检、L155 安装后自检清单；Installation 重组为 A–D，删除原 `### Community Plugins`，均在计划内）。
- 代码块：各 4 个，顺序、语言与内容逐字节一致：powershell 自检 L81–91（723 B）；bash clone/build L127–131（86 B）；powershell deploy/rollback L138–141（272 B）；bash 开发命令 L265–271（95 B）。
- 表格数据行：Configuration 10/10（首列 10 个加粗 UI 标签逐字相同、行序相同）；Troubleshooting 8/8（EN/ZH 逐行对应：无服务 / 协议过旧 / 无 Agent 或模型 / `t3` 命令缺失 / 仅 CLI 配对 / 发送禁用 / 项目未登记 / 目录解析到其他项目；均 2 列）。
- 加粗 UI 标签：`Settings → Providers` EN 3 / ZH 3；`Settings → About → t3 command` 3/3；`保存设置` 2/2（ZH L236 的“保存设置”为普通行文，非标签）；EN `Settings → Community plugins` 5 处 ↔ ZH `设置 → 第三方插件` 5 处（EN 描述英文 Obsidian UI、ZH 描述本地化 UI，属合理本地化）；`<port>` 1/1、`-VaultPath` 4/4、`-MigrateLegacy` 1/1；双方均无 `3425`。唯一小不一致：EN L157 `click **Retry**`，而同文件 L254 与 ZH L157 用 `**重试**`（源码实际标签为 `重试`，`src/ui/ObsidianT3CodeView.ts:777`）。
- Illustration 标记：EN 3 处（L27、L60、L248）↔ ZH 3 处（L27 `示意图，非产品截图。`、L60 `布局示意，非产品截图。`、L248 `示意图，非产品截图。...`）；alt 文本中的“示意/Illustrative”不计入。

## 3. 禁用/过时字符串（活跃文档：README×2、CONTRIBUTING、SECURITY、PR/Issue 模板、`docs/TESTING.md`、`docs/WORKFLOW.md`、`CHANGELOG.md`）`[亲自验证]`

| 模式 | 命中 | 判定 |
| --- | --- | --- |
| `not listed` / `尚未上架` / `未上架` | 0 / 0 / 0 | 通过 |
| `3425` | `docs/TESTING.md:86`（“绑定端口 `3425`”，旧文，非本轮改动）；`CHANGELOG.md:15`（叙述“移除 3425 示例”） | README/zh 0；TESTING 为范围外遗留（§7-3） |
| `file:///` | `CHANGELOG.md:16`（叙述“替换 4 处 `file:///` 链接”） | 活跃文档 0 处实际链接 |
| `E:\Documents` / `Obsidian-Vault` / `C:/Users` / `Administrator` | 0 | 通过 |
| 盘符绝对路径 | README L139–141 / ZH L139–141 的 `C:\path\to\test-vault`（通用占位示例） | 非个人路径，通过 |
| `0.6.2` / `1.8.10` / `MVP v0.1` | 0 / 0 / 0 | 通过（旧占位 `0.6.2`/`1.8.10`/`0.1.0` 已换为 `1.15.1`/`0.1.18-nightly.20261219.6491`/`0.3.2`） |
| `0.1.0` | `CHANGELOG.md:133` 历史条目 `## [0.1.0] - 2026-11-28` | 历史记录，合理 |
| `npm test` | CONTRIBUTING / PR 模板 / README 均 0；`docs/TESTING.md:101,110`、`docs/WORKFLOW.md:74` 各 1（范围外旧文；`package.json` 有 `test: vitest run`，但 CI 口径为 `test:coverage`） | 本轮目标文件通过 |
| `127.0.0.1:3773` / `localhost:3773` | 0 | 通过 |

- `file:///` 全仓：跟踪文件计数来自 `git grep -I -c/-o 'file:///'`，含被忽略目录的清单来自 `rg --hidden --no-ignore`（排除 `.git/node_modules/dist/coverage/.autonomous-dev`）：
  - 历史归档 5 文件 27 行 / 33 处（`git grep -I -o -- docs/research docs/superpowers/plans | wc -l` = 33）：`docs/research/claudian.md`（11 行）、`t3-obsidian.md`（6）、`t3code.md`（8）、`docs/superpowers/plans/mvp-v0.1.md`（1 行 4 链接）、`2026-11-18-issue-1-plugin-scaffold.md`（1 行 4 链接）——均指向不存在的 `.research_repos`，属计划范围外。
  - 新 R6 计划 `docs/superpowers/plans/2026-12-20-r6-onboarding-deploy-guard.md`（5 行，均为“禁止 `file:///`”等内容本身，非链接）。
  - 内部记忆/审计：`docs/autonomous-dev/{STATE,RESEARCH,BACKLOG}.md` 与 `research/2026-12-20/{02,20,25,29}*.md`（文本引用，保留）；`tests/onboarding-surface.test.ts` 3 行（测试断言）。
  - 未跟踪且被忽略：`.research_repos/**`（上游克隆仓库的测试固件）与 `.claude/worktrees/docs-readme-refresh/node_modules/**`，不属仓库文档。
  - 结论：活跃产品文档（除 CHANGELOG 叙述句）已无任何 `file:///` 链接；其余仅历史归档、内部记忆或文本引用。

## 4. Issue 表单与 PR 模板 `[亲自验证]`

- PyYAML 6.0.3 `safe_load` 两份均解析通过；无 `config.yml`（不需要）。
- `bug_report.yml`：`name: Bug report`、`title: "[Bug] "`、`labels: ["type:bug"]`；10 个 body 项：markdown（含 SECURITY 外链）＋`reproduction`/textarea/必填、`expected`/textarea/必填、`actual`/textarea/必填、`logs`/textarea/可选、`obsidian-version`/input/必填/`"1.15.1"`、`t3code-version`/input/必填/`"0.1.18-nightly.20261219.6491"`（描述含 `t3 --version`）、`plugin-version`/input/必填/`"0.3.2"`（`== manifest.version`）、`vault-safety`/checkboxes/选项 `required: false`、`data-loss`/textarea/可选。
- `feature_request.yml`：`name: Feature request`、`title: "[Feature] "`、`labels: ["type:feature"]`；6 个 body 项：markdown ＋ `problem` 必填、`proposal` 必填、`alternatives` 可选、`prd-reference` input **`required: false`**（placeholder `F-04`，标签含 “(optional)”）、`milestone` 可选。
- 标签存在：`gh label list` 含 `type:bug`、`type:feature`（2026-12-20）。
- `.github/PULL_REQUEST_TEMPLATE.md`：5 个 `##`（Related issue / What changed and why / Verification evidence / Checklist / Merge）；Verification evidence 含全部 5 条门禁（`npm run typecheck`、`lint`、`lint:obsidian`、`test:coverage`、`build`）；5 个 `- [ ]`；无 `npm test`。
- 英文检查（CJK 范围 `U+3000–303F/3400–4DBF/4E00–9FFF/F900–FAFF/FF00–FFEF`）：CONTRIBUTING、SECURITY、PR 模板、两份 issue 模板 0 命中（非 ASCII 仅 `→`，在 CONTRIBUTING 与 bug 模板）。README EN 有 28 行含 CJK，均为刻意引用的中文 UI 标签/错误原文（L151、L159、L172、L186、L199、L206、L210–219 及排障表），符合“插件 UI 目前为中文”的说明。

## 5. SECURITY.md 如实性 `[亲自验证]`

- `gh api repos/sido-meet/T3-Codian/private-vulnerability-reporting` → `{"enabled":false}`，与 `SECURITY.md:18` “currently not enabled … no 'Report a vulnerability' button under the Security tab” 一致。
- 上游：`gh api repos/pingdotgg/t3code/private-vulnerability-reporting` → `{"enabled":true}`，与 `SECURITY.md:51` “(private vulnerability reporting is enabled there)” 一致。
- 版本：`manifest.json` version `0.3.2`（与 `SECURITY.md:11` 支持表、`bug_report.yml:65` 占位符一致）、`minAppVersion 1.7.2`（`SECURITY.md:14`）；`gh api releases/latest` → `0.3.2`（2026-12-20T03:02:04Z）。
- 维护者 `@sido-meet`（`SECURITY.md:22`）链接有效；无邮箱（正则 0 命中）、无 `SLA` 字样；L35 明确 “no bug bounty and no guaranteed response time or disclosure deadline”；无“本仓库已启用私密报告”的虚假表述；范围内外与善意研究段落完整（L37–60）。

## 6. 工作树卫生 `[亲自验证]`

- `git status --short`：11 个已跟踪修改（`.github/ISSUE_TEMPLATE/{bug_report,feature_request}.yml`、`.github/PULL_REQUEST_TEMPLATE.md`、`CHANGELOG.md`、`CONTRIBUTING.md`、`README.md`、`README.zh-CN.md`、`docs/TESTING.md`、`docs/WORKFLOW.md`、`scripts/{deploy,rollback}-obsidian.ps1`）+ 12 个未跟踪（`SECURITY.md`、`research/2026-12-20/23–30` 共 8 份、R6 计划、`tests/{deploy-script,onboarding-surface}.test.ts`），全部为本轮预期文件，无杂散文件（加本报告后为 13 个未跟踪）。`main.js`（282,801 B）、`.autonomous-dev/`、`.research_repos/`、`.claude/worktrees/docs-readme-refresh/`、`t.manifest.json`、`t.ndjson` 已被 `.gitignore` 忽略，不在状态中。
- `git ls-files -s`：无 `160000` gitlink。
- 编码/BOM/换行（字节级）：所有改动与新增文件无 BOM、均以换行结尾。README/zh、CONTRIBUTING、SECURITY、CHANGELOG、模板、tests、计划、其余 research 报告 = LF。`scripts/*.ps1` = CRLF（217 / 125 行），符合 `.gitattributes` 的 `*.ps1 text eol=crlf`（`i/lf w/crlf`）。
- `docs/TESTING.md`（CRLF 110 行）与 `docs/WORKFLOW.md`（CRLF 92 行）工作副本为 CRLF 而属性为 `eol=lf`（`i/lf w/crlf`），`git diff` 给出 CRLF→LF 警告；但未改动的 `docs/PRD.md`、`docs/ARCHITECTURE.md`、`AGENTS.md`、`LICENSE` 同为 `w/crlf`，属环境/autocrlf 既有状态而非本轮引入；提交时 Git 按 `eol=lf` 归一化，HEAD blob 均为 LF。新报告 `25-r6-contribution-surface-audit.md` 为 CRLF（359 行），与同批其他报告 LF 不一致（仅未跟踪报告，提交时会归一化）。
- 补充核实（新写 CONTRIBUTING 的声明）：`scripts/releasePolicy.mjs` 的 `isUnpublishedHeading`（`/unreleased|not published/i`）与 `hasReleaseContent` 支持 `CONTRIBUTING.md:96`；`verify-bundle.mjs` 参数为 tag、`bundlePolicy.mjs` 的 `MAX_BUNDLE_BYTES = 288 * 1024 = 294,912` 与 `CONTRIBUTING.md:63,101,105` 一致 `[源码确认]`。

## 7. 优先修复清单

1. **[P2 · 已在复检中修复，见 §8] `CONTRIBUTING.md:50–52` 与 CI 表述矛盾**：L40 已说 “CI runs the same commands”（5 条，表内含 `lint:obsidian`/`test:coverage`/`build`），L50–52 却又写 “CI additionally runs: `npm run lint:obsidian`, `npm run test:coverage`, and `npm run build` after the commands above”。实际 `.github/workflows/ci.yml:37–47` 按 `typecheck → lint → lint:obsidian → test:coverage → build` 顺序运行，且真正“额外”的只有 `npm audit`、产物存在性检查与 gitlink 守卫。建议删除该 bullet，或改为 “CI runs the five commands above in order on both operating systems; in addition it runs: …”。`[亲自验证]`/`[源码确认]`
2. **[P3 · 已在复检中修复，见 §8] `README.md:157`**：`click **Retry**` 与同文件 L254、ZH L157 的 `**重试**` 及源码标签（`src/ui/ObsidianT3CodeView.ts:777`）不一致，建议改为 `click **重试** (*Retry*)`。`[亲自验证]`/`[源码确认]`
3. **[P3 · 范围外旧文档]** `docs/TESTING.md:86` 仍写固定端口 `3425`；`docs/TESTING.md:101,110` 与 `docs/WORKFLOW.md:74` 仍以 `npm test` 为门禁口径（命令存在但 CI 用 `test:coverage`）；TESTING.md 其他旧测试体系描述见报告 02 #11/29。本轮仅修了 2 处链接，建议作为后续文档重写项。`[亲自验证]`
4. **[合并后验证]** `bug_report.yml:11` 的 `https://github.com/sido-meet/T3-Codian/blob/main/SECURITY.md` 当前 404（`gh api contents/SECURITY.md` → Not Found，`[亲自验证]`），因 `SECURITY.md` 尚未提交到 `main`；合并后该链接应返回 200 属推断（`[推测]`），合并后需复验。
5. **[可选卫生]** `25-r6-contribution-surface-audit.md` 为 CRLF，与其 23/24/26–30 的 LF 不一致；`docs/TESTING.md`/`docs/WORKFLOW.md` 工作副本 CRLF 与仓库 `eol=lf` 属性不一致（提交会归一化，无内容影响）。`[亲自验证]`

## 8. 复检（2026-12-20 16:59 TST，文档更新后重跑同一套脚本并对比首轮输出）`[亲自验证]`

- 链接/锚点：README EN/ZH 各 20 相对链接、6 导航锚点 + 徽章锚点全部 OK；CONTRIBUTING 8 相对链接（删 1 行后为 L13/L62/L82/L84/L113/L130/L131）与 `#releases-maintainers-only`（L54）OK；`docs/TESTING.md:11`、`docs/WORKFLOW.md:92` OK。
- 对称性：289/289 行（LF、无 BOM）；26 个标题（1/13/12）行号与级别逐一相同，h2 与 `HEAD` 一致；4 个代码块逐字节一致（723/86/272/95 B）；Configuration 10 行、Troubleshooting 8 行同序（第 4 行改名 `t3 command not found / CLI fallback fails` ↔ `找不到 \`t3\` 命令 / CLI 降级失败`）；Illustration 3/3。
- 字符串：双方 0 处 `3425`/`not listed`/`尚未上架`/`未上架`/`npm test`/`file:///`；`t3 project add <path>` 3/3、`t3 app` 0/0、`npx t3@latest` 2/2、`Node.js` 4/4、`重试` 2/2、`Settings → Providers` 3/3、加粗 `**保存设置**` 3/3（ZH L236 另有行文 1 处）；EN 29 行 CJK 均为有意引用的中文 UI 标签/报错原文。禁用字符串同首轮：`3425` 仅 `docs/TESTING.md:86`、`CHANGELOG.md:15`（叙述）；`npm test` 仅 `docs/TESTING.md:101,110`、`docs/WORKFLOW.md:74`；`file:///` 仅 `CHANGELOG.md:16`（叙述）。
- 模板：两份 YAML 仍通过（PyYAML）；结构/必填/占位符不变（`1.15.1`、`0.1.18-nightly.20261219.6491`、`0.3.2 == manifest.version`、`prd-reference` 可选）；各新增 1 句英文 “Chinese-language reports/suggestions are welcome.”（CJK 0）；PR 模板未变（5 门禁 + 5 checklist）。
- 首轮问题已修（变更文件 mtime 16:52–16:54：`CONTRIBUTING.md`、`README.md`、`README.zh-CN.md`、两份 issue 模板、`CHANGELOG.md`、`tests/deploy-script.test.ts`）：`CONTRIBUTING.md:50–54` 现只列真正额外项（`npm audit`、产物存在性检查、`npm ci` 前的 gitlink 守卫），与 `.github/workflows/ci.yml` 流程一致；`README.md:157` 现为 `**重试**` (*Retry*)（与 L254、ZH L157、`src/ui/ObsidianT3CodeView.ts:777` 一致）`[源码确认]`。未变项：`SECURITY.md`、PR 模板、脚本、`docs/TESTING.md`、`docs/WORKFLOW.md`（mtime 16:18），首轮 §5/§6 结论继续有效；`bug_report.yml:11` 的 `blob/main/SECURITY.md` 仍待合并后复验（`[推测]`）。
- 卫生与结论：11 修改 + 15 未跟踪（新增并行产生的 `31`、`32` 与本报告；余同首轮）；无 gitlink/BOM；README LF；PS1 CRLF（符合属性）；`docs/TESTING.md`/`docs/WORKFLOW.md` 仍 `w/crlf`（与未改动文档一致）；新报告 `25`、`32` 为 CRLF、`31`、`33` 为 LF（未跟踪，提交时归一化）。**复检结论：PASS（无阻塞、无回归；首轮 P2 与 P3 均已修复，剩余仅范围外旧文档与合并后链接复验）。**

## 关键结论

- 所有活跃文档相对链接（README EN/ZH 各 20、CONTRIBUTING 8、TESTING/WORKFLOW 各 1）均可达，页内锚点 7+7+1 全部命中；外链语法合法，GitHub 目标经 `gh api` 确认存在。
- README 英中完全对称：289/289 行、26 个标题（1/13/12）行号与级别逐一相同、h2 未变、4 个代码块逐字节一致、Configuration 10 行 / Troubleshooting 8 行同序、Illustration 3/3；首轮仅 EN L157 `Retry` 标签一处小不一致（复检已改为 `**重试**` (*Retry*)）。
- 禁用字符串在 README/CONTRIBUTING/SECURITY/模板中清零；`3425` 与 `npm test` 仅残留在范围外的 `docs/TESTING.md`/`docs/WORKFLOW.md`；`file:///` 仅存于历史归档（5 文件 27 行 33 处）、内部记忆、CHANGELOG 叙述、新 R6 计划文本与测试断言。
- 两份 issue YAML 合法、必填/可选与占位符符合计划（`0.3.2 == manifest.version`、`prd-reference` 可选、含 `t3 --version`）；PR 模板 5 条门禁齐全；英文文件 0 CJK；SECURITY.md 与 GitHub 实际设置（`enabled:false`）及上游状态（`enabled:true`）一致。
- 工作树仅含本轮预期文件，无 gitlink/BOM；PS1 为 CRLF（符合属性），README 为 LF。首轮唯一需本轮处理的文字问题是 `CONTRIBUTING.md:50–52` 的 CI 表述（复检已修复）。

## 建议 Backlog 项（评分：U/I/E/F/D/M/R）

| 任务 | U | I | E | F | D | M | R | Priority | 理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 修正 `CONTRIBUTING.md:50–52` 的 CI 门禁表述（可顺带 `README.md:157` `重试` 标签）— **复检已修复** | 2 | 2 | 1.0 | 4 | 1 | 1 | 1 | 5.33 | 本轮新写文档自相矛盾；单行编辑、零风险 |
| 重写/更新 `docs/TESTING.md` 与 `docs/WORKFLOW.md` 旧门禁与端口描述（`3425`、`npm test`、旧测试名） | 2 | 2 | 0.95 | 3 | 3 | 1 | 1 | 2.28 | 活跃文档误导贡献者；成本中等，超出本轮范围 |
| 历史归档 `docs/research/**` 与旧 `docs/superpowers/plans/**` 的 `file:///` 清理/加“历史快照”说明 | 2 | 2 | 1.0 | 2 | 2 | 1 | 1 | 2.00 | 公开仓库残留本机路径；与报告 25/29 的建议重叠，仅影响归档可读性 |

证据等级：上表三项均为 `[亲自验证]`（链接/脚本/CI/计数已实读；评分与优先级为 `[推测]`）。

## 待验证问题

1. 合并到 `main` 后复验 `bug_report.yml:11` 的 `blob/main/SECURITY.md` 链接返回 200（当前 404 `[亲自验证]`；合并后恢复为 `[推测]`）。
2. ~~`CONTRIBUTING.md:52` 措辞待定~~：复检确认已改为仅列真正额外项（`CONTRIBUTING.md:50–54`，与 `.github/workflows/ci.yml` 一致）。
3. ~~`README.md:157` 是否统一为 `**重试**`~~：复检确认已改为 `**重试**` (*Retry*)（EN L157 与 ZH L157 一致）。
4. 提交前是否需要对 `docs/TESTING.md`/`docs/WORKFLOW.md`（以及 CRLF 的 25 号报告）做一次换行归一化或编辑后重新保存为 LF。
