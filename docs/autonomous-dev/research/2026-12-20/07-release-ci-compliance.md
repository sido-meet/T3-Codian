# 07 — 发布链、CI 与 Obsidian 社区插件合规审计（第 1 轮，2026-12-20）

## 1 范围与方法

- **基线**：`feat/autonomous-dev` 工作区，基于 `origin/main` @ `510c56c`（release `0.3.2`）；只读审计，未修改源码/测试/配置，未 commit/push，未访问真实 Vault。
- **对象**：`.github/workflows/{ci,release}.yml`、`scripts/{releasePolicy,release-notes,bundlePolicy,verify-bundle,sync-skills}.mjs`、`scripts/{deploy,rollback}-obsidian.ps1`、`manifest.json`、`versions.json`、`package.json`、`package-lock.json`、`CHANGELOG.md`、`README.md` / `README.zh-CN.md`、`eslint.obsidian.config.mjs`、`node_modules/eslint-plugin-obsidianmd@0.6.0`、PR #67、releases `0.3.0/0.3.1/0.3.2`。
- **官方依据**（通过 `gh api repos/obsidianmd/obsidian-developer-docs/contents/...` 获取，WebFetch 被网络策略拦截）：`en/Community directory/Submission requirements for plugins.md`、`en/Community directory/Developer policies.md`、`en/Plugins/Releasing/Plugin guidelines.md`、`Submit your plugin.md`、`Release your plugin with GitHub Actions.md`。
- **只读命令**：`gh pr view/diff 67`、`gh release view`、`gh api .../git/ref`、`.../branches/main/protection`、`.../rulesets`、`.../actions/permissions`、`npm run lint:obsidian`、`npx eslint --config eslint.obsidian.config.mjs manifest.json LICENSE --format json`、`npm audit [--omit=dev]`、`node scripts/release-notes.mjs <tag>`、`sha256sum`、`git show <tag>:manifest.json`。
- **证据等级**：`[实测]` 亲自运行命令/比对输出；`[源码]` 直接读取仓库或已安装包；`[文档]` 官方文档原文；`[推测]` 未直接验证的推断。

## 2 合规与流程发现（按风险排序）

### HIGH

1. **`main` 无任何保护，Release 由任意 `x.y.z` tag 直接发布且不跑测试门禁** `[实测][源码]`
   - `gh api repos/sido-meet/T3-Codian/branches/main/protection` → `404 Branch not protected`；`.../rulesets` → `[]`；`.../actions/permissions` → `sha_pinning_required:false`。任何人（含误操作）可直接 push `main`、打 `0.3.3` tag，或从尚未合并的分支发布与 `manifest.version` 一致的新版本。
   - `.github/workflows/release.yml:1-7` 监听所有 `[0-9]+.[0-9]+.[0-9]+` tag；`:8-9` 赋予 `contents: write`；`:22-40` 只执行 `npm ci`、`build`、`verify-bundle`、`release-notes`、创建 Release，**不执行** typecheck/lint/lint:obsidian/test:coverage/audit/secret-scan，也不校验 tag 是 `main` 祖先；`:33` 用 `softprops/action-gh-release@v3` 立即公开（非 draft、无 environment 审批、无 concurrency）。
   - 对比官方指南 `Release your plugin with GitHub Actions.md`：推荐 `actions/attest@v4` 生成构建溯源证明、`--draft` 发布、`id-token: write` / `attestations: write`；本仓库均缺失。所有 action 仅主版本 pin（`checkout@v4`、`setup-node@v4`、`action-gh-release@v3`），且仓库未要求 SHA pinning `[实测][文档]`。

2. **`npm audit --omit=dev` 实质为空转，开发依赖存在 3 critical / 8 moderate 未纳管** `[实测][源码]`
   - `package.json:17-29` 仅有 `devDependencies`（11 个），无 `dependencies`；`.github/workflows/ci.yml:37-38` 的 `npm audit --omit=dev --audit-level=high` 永远 `found 0 vulnerabilities`（exit 0）。
   - `npm audit --audit-level=high` 实测 **exit 1**：11 vulnerabilities（8 moderate, 3 critical）；critical 为 `vitest`（direct, 0.0.95–4.1.10）、`tinypool`、`cross-spawn`（7.0.0–7.1.0，Windows 命令注入 GHSA-ghv9-86vm-4v8m 等）。修复 `vitest` 需升级到 5.1.2（semver major），`cross-spawn` 可 `npm audit fix`。
   - 仓库无 `.github/dependabot.yml`、无 Renovate、无 scheduled audit；`.github/` 仅含 `ISSUE_TEMPLATE`、`PULL_REQUEST_TEMPLATE.md`、`workflows/` `[实测]`。

3. **PR #67（secret scanning gate）与当前 `main` 冲突、基线过期，且尚未合入 `main`** `[实测]`
   - `gh pr view 67`：`state OPEN`、`mergeable CONFLICTING`、`mergeStateStatus DIRTY`；`baseRefOid 68060bf`（0.3.0 合并点），`headRefOid 002b2fc`（2026-12-19），最后 CI（`validate` ubuntu/windows + `secret-scan`）成功记录停留在旧 head（run 50508353427）。
   - 当前 `main` 的 `.github/workflows/ci.yml` 无 `secret-scan` job；PR 新增 `scripts/secret-scan.mjs`、`scripts/secretScanPolicy.mjs`、`.secret-scan-baseline.json`、`tests/secret-scan.test.ts`、`npm run scan:secrets`。
   - 合入后仍存门禁缺口（`[源码]`，读取 PR head 文件）：① `secret-scan` 仅在 `ci.yml` 的 `push/main` 与 `pull_request/main` 运行，`release.yml` 无扫描；② 历史扫描只读 Git blob 内容（`git rev-list --objects --all` + `cat-file --batch`），不扫描 commit message/tag/author 信息；③ `shouldSkipPath` 跳过 `.secret-scan-baseline.json`、常见二进制与归档，且 >4 MiB 或含 NUL 内容直接跳过；④ `--write-baseline` 会把全部 finding 批量写入 baseline（note 仅 TODO），baseline 文件被扫描器跳过且无 CODEOWNERS/分支保护，PR 可自行赦免真实凭据；⑤ CI 未用 `--strict`，11 条 warning 不阻断；⑥ 无定时扫描、不检查未跟踪文件或公开 release 资产。

### MEDIUM

4. **`lint:obsidian` 覆盖范围小于其加载的规则集，且不把 warning 当失败** `[实测][源码]`
   - `package.json:12` 执行 `eslint --config eslint.obsidian.config.mjs src`（无 `--max-warnings=0`，对比 `:11` 的 `npm run lint` 有 `--max-warnings=0`）；`.github/workflows/ci.yml:43-44` 直接调用它。
   - `eslint.obsidian.config.mjs:19` 展开 `obsidianmd.configs.recommended`；插件 `dist/lib/index.js:502-518` 为 `manifest.json` 配置 `obsidianmd/validate-manifest: "warn"`、`:519-529` 为 `LICENSE*` 配置 `obsidianmd/validate-license: "warn"`，但 CLI 目标仅 `src`，**这两条规则在 CI 中从不执行**（单独运行 `eslint ... manifest.json LICENSE` 实测 0 问题，`[实测]`）。
   - `npm run lint:obsidian` 实测：`0 errors, 1 warning`；`src/settings-tab.ts:5` `obsidianmd/settings-tab/prefer-setting-definitions`（Obsidian 1.13+ 设置搜索需要 `getSettingDefinitions()`）。该 warning 不阻断 CI，但会出现在目录审核提示中；`recommended` 中 `validate-manifest`、`prefer-setting-definitions`、`require-display`、`no-nodejs-modules` 等均为 `warn`（`dist/lib/index.js:153-200`）。
   - 目录扫描/审核还会看：manifest 字段合法性、版本与 tag/versions 一致性、README 披露、release 资产完整性（`Submission requirements for plugins.md`、`Developer policies.md`、`Submit your plugin.md`）——CI 目前只有 `tests/manifest.test.ts` 覆盖部分 manifest 字段与当前版本 `versions.json` 映射，**没有** README 披露或 CHANGELOG/release 一致性检查。`[文档][源码]`

5. **版本/发布一致性校验偏晚且分散，tag 打错后无回退** `[源码][实测]`
   - 当前一致（`[实测]`）：`manifest.version = package.version = package-lock.version = package-lock.packages[""].version = "0.3.2"`；`versions.json` 为 `0.3.0/0.3.1/0.3.2 → 1.7.2`，与 `manifest.minAppVersion 1.7.2` 一致；`main.js` 273,020 字节、`styles.css` 54,199、`manifest.json` 346；本地三文件 SHA-256 与 GitHub release `0.3.2` assets 完全一致（`e6cd1e…` / `4afa59…` / `9fe9fd…`）。
   - 风险：`scripts/release-notes.mjs:16-37` 对 CHANGELOG 小节存在性/非空/未发布标记的守卫只在**打完 tag 后的 `release.yml:28-31`** 运行；若 PR 漏写 CHANGELOG，tag 已创建、Release job 失败，需人工重跑或删 tag（无自动清理）`[源码][推测]`。CI 不检查待发布版本的 CHANGELOG 小节、`versions.json` 是否已为当前版本追加条目（`tests/manifest.test.ts:39-42` 仅校验当前版映射，不校验历史条目；`0.2.0/0.2.1` 为旧 ID `t3-codian`/`minAppVersion 1.5.0`，未列入可接受）、README/徽章中的最低版本是否与 manifest 一致。
   - `scripts/verify-bundle.mjs` 只校验 `main.js` 大小（`< 288 KiB = 294,912`，当前余量 21,892 字节）、`obsidian` external、`manifest.version == package.version`、可选 `releaseTag == manifest.version` 且为 `x.y.z`（`scripts/bundlePolicy.mjs:15-40`）；不校验 `versions.json`、`styles.css`、manifest 必填字段或 `LICENSE`。
   - `scripts/sync-skills.mjs` 在 build 时重写 `src/skills/skill-content.generated.ts`，CI 未在 build 后执行 `git diff --exit-code` 守卫生成文件漂移（当前实测生成内容与已提交文件一致，风险潜伏）`[实测][源码]`。

6. **Windows 行尾/构建哈希与发布资产对照的脆弱点已有前车之鉴** `[文档][实测]`
   - `.gitattributes:2` 为 `* text=auto eol=lf`；当前工作区 `styles.css` 为 `i/lf w/lf` 且 SHA-256 与 release asset 一致 `[实测]`。但 `docs/releases/2026-12-19-v0.3.0-release-report.md:23` 记录 Windows `core.autocrlf=true` 下直接对工作区 `styles.css` 求 SHA-256 得到 48,396 字节 / `83ED59AC…`，与仓库 LF blob 及 CI 资产不同；`:25` 记录 `main.js` 字节一致 `[文档]`。
   - 本仓库 release 资产在 `ubuntu-latest` 构建；本地 Windows `deploy-obsidian.ps1:60-66,130-138` 校验的是**工作区**文件哈希，不验证 `main.js` 与当前源码/manifest 版本一致（仅查 `id` `:30-33`，不调用 `verify-bundle`），也不提供“本地构建 vs release asset”比对脚本；若开发者工作区文本文件被转成 CRLF，部署仍可用但哈希与发布资产不一致，文档已提醒用 `git cat-file`/全新克隆，但无自动化校验。

### LOW

7. **README 披露基本满足政策，但无自动守卫，个别措辞可被审核追问** `[源码][文档]`
   - `README.md:183-184` 与 `README.zh-CN.md:183-184` 均有 **Network access**（仅回环地址、T3 Code 端点列表、仅用户点击时打开 `https://app.t3.codes`）与 **Files outside the vault**（`server-runtime.json`、CLI 启动器、`taskkill.exe`、`realpath` 重叠检测）披露；`README.md:185/185` 声明无遥测；`LICENSE` 为 MIT 且 `validate-license` 实测通过；manifest 无 `fundingUrl`，description 结束带句号、长度合规、无 Obsidian 字样（`manifest.json:6`）。政策要求“account required for full access”须在 README 明确披露：`README.md:64-66` 在 Requirements 说明需本机 T3 Code 与已登录 Agent，但隐私段未单列“需外部账号/服务”，审核时可能被要求更醒目标注 `[文档][推测]`。
   - `README.md:71,106` 明示尚未上架，与 `manifest.id = t-three-codian`、只允许小写字母与连字符（`Submission requirements`）一致。

8. **部署/回滚脚本的次要边界问题** `[源码]`
   - `deploy-obsidian.ps1:3` 默认 `VaultPath` 指向真实 Vault，仅可在用户明确授权时使用；`:140-150` 失败恢复在有备份时跳过 `data.json` 并覆盖备份文件，但不会删除本次新建且备份中不存在的文件（例如新增 `styles.css`）；`:91-93` legacy 迁移逻辑合理；`:172` 复制 legacy 目录未逐文件哈希校验（仅备份搬移）。
   - `rollback-obsidian.ps1:39-63` 预检 SHA-256 与路径叶子名，较稳健；`:75` 未校验 `-BackupDir` 位于 `BackupRoot` 下（任意目录可被当作备份源，仅影响本机误用）。
   - `release.yml:5-6` tag 触发器与 `:33` 的 Release 创建无 `timeout-minutes`、无 `concurrency`，重复推送/并发运行会产生竞态 `[源码][推测]`。

9. **发布历史核对（只读）** `[实测]`
   - tags/releases：`0.3.0 → 68060bf`、`0.3.1 → 0fb6314`、`0.3.2 → 510c56c`（annotated tag；`0.3.2` 即当前 `main` HEAD，`compare 0.3.2...main` = identical）；三次 release 均为 `main.js` + `manifest.json` + `styles.css` 三资产，正文与 `node scripts/release-notes.mjs <tag>` 输出逐字一致（仅尾部空行差异）`[实测]`。
   - `0.3.2` 本地构建产物与 release assets 的 SHA-256 逐一匹配；`0.3.0` release 资产 `main.js` 259,698 字节与 `CHANGELOG.md:64` 记录一致；`0.3.0` manifest `authorUrl` 为仓库地址，`0.3.1+` 已改为维护者主页（`CHANGELOG.md:28`）`[实测]`。

## 3 发布就绪清单（面向下一次社区提交/版本发布）

- [x] `manifest.json` / `package.json` / `package-lock.json` / `versions.json` 当前版一致，`minAppVersion 1.7.2`、`isDesktopOnly true`、ID `t-three-codian` `[实测]`
- [x] `lint:obsidian` 0 errors；`no-static-styles-assignment` 无违规（已用 `setCssProps`：`src/ui/ObsidianT3CodeView.ts:1305,1559,1569,3417`）`[实测][源码]`
- [x] `main.js` 273,020 字节 < 294,912 硬门禁（余量 21,892，约 7.4%）；`obsidian` external；三资产随 release 齐备 `[实测]`
- [x] README 中英文均含网络与 vault 外文件披露、无遥测声明；`LICENSE` 存在 `[源码]`
- [x] 最近三次 release 的 tag、manifest、CHANGELOG 正文、资产齐全且可复现 `[实测]`
- [ ] 清理 `prefer-setting-definitions` warning（`src/settings-tab.ts:5`）或记录接受理由 `[实测]`
- [ ] 将 `manifest.json` / `LICENSE` 与 `--max-warnings=0` 纳入 CI 的 Obsidian lint 门禁 `[源码][实测]`
- [ ] 合入/变基 PR #67 并把 secret-scan 纳入 tag/release 构建及基线审批流程 `[实测]`
- [ ] 处理 devDependencies 的 3 critical 漏洞（`vitest`/`tinypool`/`cross-spawn`），并将依赖审计从 `--omit=dev` 空转改为真实门禁 `[实测]`
- [ ] 给 `main` 加分支保护/必需检查、给 Release 加 draft + environment 审批 + tag 祖先校验 + SHA pin + `actions/attest` `[实测][文档]`
- [ ] 在 CI 增加“版本发布一致性”脚本（manifest/package/lock/versions/CHANGELOG/README 最低版本/生成文件漂移） `[源码]`

## 4 建议 BACKLOG 任务（7 项评分）

评分口径：`[用户价值 U, 影响范围 R, 证据可信度 E, 定位契合度 F]`（1–5）；成本/风险 `[开发 C1, 维护 C2, 风险 K]`（1–5，越低越好）；`Priority = U×R×E×F / (C1+C2+K)`。

| # | 任务 | U | R | E | F | C1 | C2 | K | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: |
| 1 | 补齐 Obsidian lint 门禁：`lint:obsidian` 覆盖 `src manifest.json LICENSE` 并加 `--max-warnings=0`（或分级白名单），处理 `src/settings-tab.ts:5` warning | 4 | 4 | 5 | 5 | 1 | 1 | 1 | **133.3** |
| 2 | 新增 `verify-release` 一致性脚本并接入 CI：版本四件套、CHANGELOG 小节、生成文件漂移、README 最低版本/披露标记 | 4 | 4 | 5 | 5 | 1 | 1 | 1 | **133.3** |
| 3 | 加固 Release 工作流：tag 必须在 `main` 祖先、先跑完整 CI 门禁、draft + environment 人工批准、concurrency、actions SHA pin、`actions/attest` 溯源 | 4 | 5 | 5 | 5 | 2 | 1 | 2 | **100.0** |
| 4 | 启用仓库治理：`main` 分支保护/必需状态检查、ruleset、CODEOWNERS、限制 tag 创建（需用户授权，属安全边界） | 4 | 5 | 5 | 4 | 1 | 1 | 2 | **100.0** |
| 5 | 推进 PR #67：rebase 解冲突，补 release/tag 触发、commit message 扫描、baseline 审批与 `--strict` 策略，合入 `main`（合并须用户授权） | 5 | 4 | 5 | 4 | 2 | 1 | 2 | **80.0** |
| 6 | 修复依赖审计空转：评估/升级 `vitest`（当前 3.x → 5.1.2）、`cross-spawn`，增加 devDeps 审计与 Dependabot 配置并设可接受阈值 | 4 | 3 | 5 | 4 | 2 | 2 | 2 | **40.0** |
| 7 | 发布产物可复现与行尾防护：统一 LF 校验脚本、本地 build 与 release asset 哈希比对、部署前调用 `verify-bundle`、更新 Windows 行尾文档 | 2 | 3 | 4 | 3 | 1 | 1 | 1 | **24.0** |

## 5 未验证问题

- 未实际执行 Obsidian Community directory 的自动化审核（需提交到社区目录后由官方运行）；“scanner 会检查项”依据 `eslint-plugin-obsidianmd@0.6.0` 规则集与官方文档推断，实际警告/阻断级别和 README 披露的判定尺度未知 `[推测]`。
- 为避免改动工作区，未复跑 `typecheck` / `lint` / `test:coverage` / `build`（仅跑 `lint:obsidian`、manifest/LICENSE 定向 eslint、`release-notes`、哈希与只读 API 查询）；构建与测试门禁的当前绿灯需由 QA/验证报告确认。
- 未抓取 PR #67 的完整冲突文件列表或本地试合并，仅从 GitHub API 得到 `CONFLICTING/DIRTY` 与 base 过旧；冲突是否仅 `docs/STATUS.md`/`package.json`/`ci.yml` 需拉取后确认 `[推测]`。
- 未验证 `softprops/action-gh-release@v3` 的签名/供应链状态与 GitHub Actions 运行时告警；未验证 `release.yml` 在 tag 指向非 `main` 提交时 GitHub 是否以 `target_commitish: main` 创建指向该 tag 的 release（实查 `0.3.x` 均为对应提交）`[推测]`。
- 未审计插件运行时网络/文件访问是否与 README 披露逐条一致（属 04-security-privacy-audit 范围）；未验证 0.3.0/0.3.1 本地重建产物与 release 资产的哈希一致性（仅验证 0.3.2，及 0.3.0 体积与 CHANGELOG 数字一致）。
- 官方 `Release your plugin with GitHub Actions.md` 将 `actions/attest` 与 draft release 描述为 recommended 而非强制；若后续目录审核强制 provenance，则第 3 项任务为硬阻塞 `[文档]`。
- `npm audit` 结果随时间变化，且全量审计的修复建议涉及 major 升级（vitest 5.1.2），是否影响现有 36 文件/270 测试尚未评估。
