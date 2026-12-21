# 64 — R8 提交前发布卫生与范围审计

- 角色/日期：`r8-release-checker`；2026-12-20；分支 `feat/autonomous-dev`；HEAD `6212f80`（`docs(autonomous-dev): record round 7 minimax evaluation`）。
- 范围：只读审计 Round 8 未提交工作树；未修改产品文件/配置/他人报告，未 `git add/commit/push`，未运行 T3 或真实 Vault 访问；仅写入本报告。报告 51–58 为审计快照时已存在的未跟踪研究文件，报告 60–65 截至审计时尚未到达。
- 证据等级：未另注者 `[亲自验证]`（命令或二进制检查输出）；`[源码确认]` 为 diff/源码具体行；`[文档描述]` 为 README/CHANGELOG 文案声明。

## 0. 结论

**`ready-to-commit`**（当前快照无阻断）。8 个预期修改文件 + 8 份未跟踪报告（51–58）范围准确；无预期外改动、无依赖/包配置改动、无密钥/个人路径/邮箱泄漏、无本地 file 协议链接、无内联样式新增、无子模块/gitlink、`main.js` 与 `.autonomous-dev/` 均被忽略且未暂存；编码/行尾/换行正常；`lint`、`typecheck`、`lint:obsidian` 全部 exit 0。提交前只需纳入审计后到达的报告（60–65 等）并复跑卫生扫描。

## 1. 检查清单（按任务 1–6）

| # | 检查项 | 结果与证据 |
| --- | --- | --- |
| 1 | 工作树状态与范围 | **通过** `[亲自验证]`：`git status --short` 共 16 行。已修改 8 个且均为预期文件：`CHANGELOG.md`、`README.md`、`README.zh-CN.md`、`src/ui/ObsidianT3CodeView.ts`、`src/ui/sidebar-model.ts`、`styles.css`、`tests/sidebar-model.test.ts`、`tests/sidebar-view.test.ts`（`git diff --stat`：8 files, +380/-6）。未跟踪仅 `docs/autonomous-dev/research/2026-12-20/51-r8-banner-flow-audit.md` 至 `58-r8-bundle-budget.md` 共 8 份；未发现 r8 计划文件（任务标注 optional）。无 `package.json`、`manifest.json`、`versions.json`、`.github/**`、`scripts/**` 或其它 `src/**` 修改；`git diff --cached --name-only` 为空；`git diff --summary` 为空（无模式变更）。 |
| 2 | 密钥/个人路径扫描 | **通过（仅良性误报）** `[亲自验证]`：对 8 个修改文件 + 8 份未跟踪报告扫描常见 token/私钥前缀、邮箱及真实 Vault/用户目录路径：无真实命中。仅两处良性：`CHANGELOG.md:17` 为既有行（不在 diff 新增行内），文字描述“替换本地 file 协议 links”，不是链接；`tests/sidebar-view.test.ts:1031` 为既有合成测试标识 `hidden-tok`（Authorization 头夹具，不在 Round 8 diff 中），报告 `54-r8-banner-copy-review.md:249` 引用同一夹具，均非真实凭据。`git diff -U0` 新增行敏感词扫描（api_key/password/secret/token/bearer/private key）0 命中。 |
| 3 | 依赖与子模块 | **通过** `[亲自验证]`：`git diff -- package.json package-lock.json manifest.json versions.json .github scripts src/main.ts` 为空；`package.json` 运行时依赖 0、devDependencies 11（相对 HEAD 未变）；`git ls-files -s \| grep 160000` 无输出（exit 1）。 |
| 4 | 样式、内联样式与 Obsidian lint | **通过** `[亲自验证]`/`[源码确认]`：`styles.css` 仅 1 行改动（`:428` `.t3c-banner-actions` 增加 `flex-wrap: wrap; justify-content: flex-end; flex-shrink: 1; min-width: 0`），无其它 CSS 变更。新增 TS 行无 `style.` / `setCssProps`（`git diff -U0 -- '*.ts'` 扫描 none）。`npm run lint:obsidian` exit 0：0 error，1 warning 位于未修改的 `src/settings-tab.ts:6`（`prefer-setting-definitions`，基线既有）。另跑 `npm run lint` exit 0、`npm run typecheck` exit 0。 |
| 5 | 构建产物与忽略规则 | **通过** `[亲自验证]`：`main.js` 未被跟踪（`git ls-files --error-unmatch main.js` exit 1；工作树存在 284,566 B），`git check-ignore -v main.js` → `.gitignore:10:main.js main.js`；`git check-ignore -v .autonomous-dev/eval/minimax-run-1.json` → `.gitignore:73:/.autonomous-dev/ ...`；`git status --short` 不含两者，暂存区为空。`git diff --check` exit 0（无空白错误）。 |
| 6 | 编码、行尾、换行与行数 | **通过** `[亲自验证]`：Python 二进制扫描全部 8 个修改文件 + 8 份未跟踪报告：无 BOM、CRLF=0、裸 CR=0、控制字符=0、末尾均有换行（LF）；`.gitattributes` 为 `* text=auto eol=lf`。行数：`README.md` 289→289、`README.zh-CN.md` 289→289（均未增减）；`CHANGELOG.md` 155→156（+1 行）；`styles.css` 1893→1893；`src/ui/sidebar-model.ts` 502→537；`src/ui/ObsidianT3CodeView.ts` 5093→5101；`tests/sidebar-model.test.ts` 526→754；`tests/sidebar-view.test.ts` 3674→3776。未跟踪报告 51–58 行数分别为 150/92/95/271/113/53/149/97；均编码正常。 |

## 2. 变更内容范围确认 `[源码确认]`

- `src/ui/sidebar-model.ts:57,82`：`StatusBanner` 新增可选 `showSettings`，新增 `isConfigurationErrorMessage` 及配置错误正则分类；`:418,436,451,459,467,492` 在各横幅分支按配置错误/`blocksVaultNeedsSettings` 输出 `showSettings`，并为重叠 Vault 横幅新增 `blocksVaultRetry` 控制。改动集中于横幅模型，无其它模块扩散。
- `src/ui/ObsidianT3CodeView.ts:312,779-782,4629-4630,4640`：新增 `bannerSettingsBtn`（“打开设置”），点击调用既有 `openPluginSettings()`（`:1606`），`hidden` 由 `banner?.showSettings` 驱动；在构建 `blockedVault` 条件时传入 `blocksVaultNeedsSettings`/`blocksVaultRetry`。无新增 API/权限/遥测。
- `styles.css:428`：仅 `.t3c-banner-actions` 弹性布局调整；TS 新增的 `.t3c-banner-settings` 类无专属 CSS 规则，依赖既有按钮样式（观察项，非阻断）。
- 测试新增均为正向/负向横幅行为断言（`tests/sidebar-model.test.ts` +228；`tests/sidebar-view.test.ts` +103/-1）；扫描无 `.only`/`.skip`/`fit`/`fdescribe`/`console.log`/`debugger` 新增。
- 文档同步：`README.md:206`、`README.zh-CN.md:206` 各 1 行、`CHANGELOG.md:12` 1 行，与功能一致 `[文档描述]`。

## 3. 审计快照说明与待观察项

- 并发报告：审计时仅见 51–58；任务提到的 60–65 尚未出现。若提交前到达，须纳入同一提交并对新文件复跑第 2/6 项扫描（尤其是报告引用夹具/本机路径）。
- Memory/流程文档（`STATE.md`、`BACKLOG.md`、`RESEARCH.md`、`journal/2026-12-20.md`、`docs/STATUS.md`）当前工作树未见修改，按主循环由协调者在收尾阶段更新；不在本发布卫生检查范围，但提交前应确认其已带入。
- 本次未运行 `test:coverage`、`build`、`verify-bundle.mjs` 或浏览器/测试库实测（由 QA/实现方负责）；已独立验证 `lint`、`typecheck`、`lint:obsidian` 通过，不据此宣称全部门禁通过。
- 审计期间可能仍有子 Agent 写入新报告；建议 `git add` 前再执行 `git status --short` 与敏感模式扫描，确认无未预期的产品/配置改动。

## 4. 待提交清单（ready-to-commit checklist）

- [x] 确认修改范围仅 8 个预期文件；未跟踪仅 51–58（及本报告 64）。
- [x] 确认无密钥、个人路径、邮箱、本地 file 协议链接、内联样式新增、依赖/包配置变更、子模块或暂存内容。
- [x] 确认 `main.js`、`.autonomous-dev/eval/minimax-run-1.json` 被 `.gitignore` 忽略且不在暂存区；`git diff --check` 干净。
- [x] 确认 `styles.css` 仅 `.t3c-banner-actions` 一行调整；无 `obsidianmd` lint 回归（仅未改动文件既有 warning）。
- [x] 确认全部修改/新增文件 LF、无 BOM/控制字符、末尾换行；README 行数未变。
- [ ] 提交前：等待并纳入 60–65 等晚到报告，复跑 `git status --short` 与第 2/6 项扫描；确认 memory 文档已更新；仅显式 `git add` 预期路径后本地 commit（不 push）。

## 关键结论与启示（Takeaways）

- 当前工作树 **可提交**：8 个修改文件与 8 份研究报告中无阻断项；改动严格限定在 R8 横幅设置入口的模型/视图/样式/测试/文档，未触及构建配置、依赖、脚本或 CI。
- 卫生面干净：无密钥/真实个人路径/邮箱/本地 file 协议实际链接；仅有两处良性既有误报（CHANGELOG 历史说明行、既有测试夹具 `hidden-tok` 及其报告引用）；`main.js` 与 `.autonomous-dev/` 均正确忽略。
- 样式与 lint 安全：`styles.css` 仅单行弹性布局调整，无 TS 内联样式新增；`lint:obsidian` 仅 1 个未修改文件的基线警告，`lint` 与 `typecheck` 均 exit 0。
- 流程提醒：并发报告 60–65 尚未到达，memory 文档更新与全量测试/构建门禁由后续角色完成；提交前需复扫并显式暂存，避免把后续临时文件带入提交。

## 候选任务（Backlog，7 维评分）

评分公式：`U × I × E × F / (D + M + R)`；维度含义见 `docs/autonomous-dev/BACKLOG.md:3`。

| 建议任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R8-H1：为 `.t3c-banner-actions` 增加窄侧栏（约 260–320px）多按钮换行布局的自动化/视觉回归测试 | 3 | 3 | 0.8 | 4 | 2 | 1 | 1 | **7.20** | 本轮仅调了 `styles.css:428` 的换行布局且无视觉测试；补测试防“重试/打开设置/链接”挤压或裁切回归 |
| R8-H2：将提交前发布卫生检查（真实路径/密钥/邮箱/本地 file 协议链接、CRLF/BOM、未预期范围与忽略产物）脚本化并接入 lint 或 CI | 3 | 4 | 0.9 | 4 | 2 | 1 | 1 | **10.80** | 每轮都由发布检查子 Agent 手工复扫，脚本化可稳定拦截晚到报告与构建产物误纳入（可与 PR #67 secret-scan 互补） |

## 开放问题（需验证）

1. 审计快照后到达的研究报告（60–65 等）与可选 r8 计划是否引入新的敏感模式或范围外文件？提交前须复扫确认。
2. 本轮 `test:coverage`、`build`、`verify-bundle.mjs` 及隔离测试库/浏览器实测是否由 QA 独立跑通？本报告只确认了 `lint`、`typecheck`、`lint:obsidian`。
3. `.t3c-banner-settings` 无专属 CSS 规则，在 Obsidian 实际主题下是否与“重试”按钮视觉一致、换行后是否可点击？建议 QA/视觉验收确认。
4. 收尾时 memory 文档（`STATE.md`、`BACKLOG.md`、`RESEARCH.md`、`journal/2026-12-20.md`、`docs/STATUS.md`）是否会随本轮提交一并更新且不含本机路径/凭据？需在最终 `git add` 前复核。
