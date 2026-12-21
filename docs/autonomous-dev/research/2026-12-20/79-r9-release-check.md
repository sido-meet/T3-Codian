# 79 — R9 提交前卫生与范围审计（release hygiene / scope check）

- 日期：2026-12-20 · 分支 `feat/autonomous-dev` · HEAD `acff248` · 角色 `r9-release-checker`（只读审计；只写本报告；未改源码/测试/配置/其它文档；未 commit/push）
- 证据等级：`[亲自验证]` 本机只读命令输出（2026-12-20）· `[源码确认]` 读到具体文件:行 · `[文档描述]` 报告/计划写明但未复核 · `[推测]` 推断
- **结论：`ready-to-commit`**（8 个预期修改 + 9 个未跟踪文档；无范围外改动、无敏感信息、无依赖变化；3 个文件工作区为 CRLF 属非阻塞注意事项，`git add` 会按 `.gitattributes` 归一为 LF）

## 1. 范围与工作区状态 `[亲自验证]`

- `git status --short` 仅含预期项：
  - 已修改（8）：`CHANGELOG.md`、`README.md`、`README.zh-CN.md`、`src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts`、`tests/protocol-v2.test.ts`、`tests/sidebar-model.test.ts`。
  - 未跟踪（9）：`docs/autonomous-dev/research/2026-12-20/66–73-r9-*.md` 八份报告 + `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`。
- `git diff --stat`：8 文件，+1163 / −12（`backend.ts` 14、`protocol-v2.ts` 101、`sidebar-model.ts` 79、`protocol-v2.test.ts` 555、`sidebar-model.test.ts` 421、`README.md` 1+/1−、`README.zh-CN.md` 1+/1−、`CHANGELOG.md` 1+）。
- 已暂存 `git diff --cached --name-only` 为空（0 项）；`git ls-files --others --exclude-standard` 恰为上述 9 项，无范围外未跟踪文件。
- 未触碰：`src/ui/ObsidianT3CodeView.ts`（view 目录无改动）、`styles.css`、`manifest.json`、`versions.json`、`package.json`、`package-lock.json`、`.github/`、`scripts/`、eslint/tsconfig 配置（`git status --short <paths>` 均为空）。
- 报告 74–80 在本次审计时尚未落盘（仅 66–73 + plan）；本报告（79）写于扫描之后，自身未纳入上述扫描。

## 2. 敏感信息与测试夹具 `[亲自验证]`

- 跟踪文件新增行（`git diff -U0 | grep '^+'`）扫描：无 `sk-`/`ghp_`/`github_pat_`/`xox`/`AKIA`/PEM/长 base64、无 `secret|password|api_key|bearer|authorization` 关键词命中；无邮箱、UUID、盘符路径、`/Users/`、`/home/`、`file:///`、`Obsidian-Vault`、`192.168./10.x` 私有地址。
- 新增测试夹具仅含合成标识与聚合数值：
  - 合成 ID：`th-1`、`th-usage`、`pt-1`、`pt-2`、`pt-old`、`pt-missing`；合成时间戳 `2026-12-20T09:00:0x.000Z` / `...:27` / `...:30`。
  - 探针派生数值仅 token 计数与上限：`15119/189/8`、`18411/18391/9`、`18420/950000`、`16870/16640` 等；公开模型名 `minimax-cn/MiniMax-M3.1-Flash`（无账号/项目/线程 UUID，无原始快照载荷）。
- 未跟踪报告 66–73 与计划文件扫描：无密钥、邮箱、盘符/个人路径、UUID、私有 IP；仅引用仓库内相对路径 `.autonomous-dev/eval/minimax-run-{1,2,qa}.json`（gitignore 的本地产物）与公开 commit/构建哈希（`acff248…`、`fcd16695…`、`70e4319d`、`83bde754…`）；报告 73 将真实 turn id 脱敏为 `provider-turn:provider:codex:native-turn:<uuid>`。
- 文档尾部空白：仅 `67:101` 与 `70:31,35,40,44,96,101` 的代码围栏标签 ```` ```text ```` 后带 1 个空格（格式瑕疵非内容问题，不阻塞）。

## 3. 依赖与 Git 卫生 `[亲自验证]`

- `package.json`/`package-lock.json` 未修改；`dependencies` 0 个、`devDependencies` 11 个（无新增）。
- `git ls-files -s | grep 160000` 输出为空（无子模块/gitlink）。
- `main.js`：`git check-ignore -v main.js` → `.gitignore:10:main.js`；`git status --short --ignored` 显示 `!! main.js`；`git ls-files main.js` 为空（未跟踪、未暂存）；当前体积 287,396 B（低于 294,912 B 上限）。
- 其它被忽略产物（均未暂存）：`.autonomous-dev/`、`.research_repos/`、`coverage/`、`node_modules/`、`t.manifest.json`、`t.ndjson`、`.claude/scheduled_tasks.lock`、`.claude/worktrees/`。
- `git diff --check` 退出码 0（无空白错误）。

## 4. 换行、编码与文档结构 `[亲自验证]`

- `.gitattributes`：`* text=auto eol=lf`（`.ps1/.cmd/.bat` 为 eol=crlf）。
- `git ls-files --eol`：8 个修改文件索引均为 `i/lf`；其中 `src/t3/backend.ts`(272 行)、`src/t3/protocol-v2.ts`(1123 行)、`tests/protocol-v2.test.ts`(1374 行) 为 `w/crlf`，其余 5 文件 `w/lf`。
- 逐字节核对：3 个 CRLF 文件为全 CRLF（无混合换行），无 BOM，均以换行结尾；`git diff --stat` 只显示实际改动行（14/101/555）而非整文件，说明 `eol=lf` 下 diff/add 会归一为 LF；`git diff` 仅打印 "CRLF will be replaced by LF" 提示。可选：提交前将其转为 LF 以消除警告；`git add` 后可用 `git ls-files --eol` 复核索引为 LF。
- 其余 5 个修改文件与全部未跟踪文档：无 BOM、LF、末尾换行。
- `README.md` 289 行、`README.zh-CN.md` 289 行；结构对称：标题 26/26、围栏行 8/8（4 代码块）、表格行 22/22。仅各替换 1 行正文，未增删行。

## 5. 样式与快检 `[亲自验证]`

- 新增行扫描：无 `setCssProps`、`style`、`cssText`、`className`、`createEl`、`innerHTML`、`document.`/`window.` 等 DOM/样式 API；`ObsidianT3CodeView.ts` 与 `styles.css` 未改。
- `npm run typecheck`（`tsc --noEmit`）退出码 0。
- `npm run lint`（`eslint . --max-warnings=0`）退出码 0。
- `npm run lint:obsidian` 退出码 0，0 errors / 1 warning（`src/settings-tab.ts:6` 既有 `prefer-setting-definitions`，与本轮无关）。

## 6. 计划文件与未跟踪报告 `[亲自验证]`

- `docs/superpowers/plans/2026-12-20-r9-usage-cache-ui.md`（49 行）：无密钥/ID/个人路径；仅公开字段名、合成数值与 `.autonomous-dev/eval/` 相对路径引用。
- 轻微文档漂移：计划 L24 写“仅接受有限非负数（`num`）”，实现新增 `nonNegNum`（`protocol-v2.ts:35-37`）而非复用 `num()`；属计划措辞滞后，不阻塞（报告 73 §3 已建议新增校验）。
- 全部未跟踪文档均为 UTF-8 无 BOM、LF、末尾换行。

## 7. 非阻塞观察与提交建议

1. 提交前将 `src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`tests/protocol-v2.test.ts` 转为 LF（或接受 `git add` 自动归一并在暂存后用 `git ls-files --eol` 复核 `i/lf`）。
2. 报告 74–80 尚未落盘；提交前重跑 `git status --short`，确认新增报告仅为预期编号并快扫一次敏感串/UUID。
3. 计划 L24 的 `num`→`nonNegNum` 措辞可在提交前顺手对齐，或留作历史计划不改。
4. 确认是否接受在仓库报告中出现 gitignore 产物名 `.autonomous-dev/eval/minimax-run-*.json`（仅名称与派生数字，无原始载荷）。

## 8. 验证缺口

- 未运行 `test:coverage`、`build`、`verify-bundle`（由 QA/评审子 Agent 负责；本审计按任务仅做 typecheck/lint 快检）；`main.js` 287,396 B 为审计时现场读数，非本轮构建产物哈希核对。
- 未检查未落盘的 74–80 报告；未在提交后验证索引/提交对象（本任务只读，无 commit/push）。

## 关键要点

- 范围完全符合预期：仅 8 个预期跟踪文件 + 9 个未跟踪文档，无 view/css/manifest/package/CI/脚本改动，0 暂存，`main.js` 被忽略且未跟踪。
- 无密钥/PII/真实 ID/个人路径泄漏；测试夹具只用合成 ID（`th-1`/`pt-1` 等）与良性探针 token 数值（15119/18411/16640 等）及公开模型名。
- 依赖零变化、无 gitlink、`git diff --check` 干净；typecheck/lint 均通过，obsidian lint 仅 1 个既有无关 warning。
- README 289/289 行且结构对称；仅 3 个文件工作区为全 CRLF（git 将按 `eol=lf` 归一），属非阻塞注意事项。
- 唯一待办是等 74–80 报告落盘后再做一次最终 `git status` + 快扫；当前可提交。

## 候选 BACKLOG（仅建议，未改 BACKLOG.md；U/I/E/F/D/M/R，Priority = U×I×E×F/(D+M+R)）

| 候选 | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BL-A | 清理报告 67/101、70 的围栏标签尾空格并同步计划 L24 措辞（`num`→`nonNegNum`） | 1 | 1 | 1 | 3 | 1 | 1 | 1 | **1.00** | 纯文档一致性，几行改动即可消除评审噪音 |
| BL-B | 增加 `.editorconfig`（`end_of_line=lf`、`charset=utf-8`、`insert_final_newline=true`）防 Windows 编辑器 CRLF 漂移 | 1 | 2 | 0.8 | 4 | 1 | 1 | 1 | **2.13** | 本轮已见 3 文件 CRLF 工作区，一次性配置成本低、防止反复出现 |
| BL-C | 把本轮手工发布卫生检查沉淀为只读脚本/文档清单（范围表、密钥/UUID 扫描、忽略项、README 行数、`git diff --check`） | 2 | 2 | 0.85 | 3 | 2 | 1 | 1 | **2.55** | 每轮可一键复跑，减少提交前人工审计耗时 |

## 待验证问题

1. 3 个 CRLF 文件是本轮编辑器写入还是本机长期检出状态？本审计只读无法判定来源；`git add` 后的 `i/lf` 需在提交时确认。
2. 报告 74–80 落盘后的最终状态与内容尚未审计；是否全部纳入本次提交需协调者确认。
3. 报告引用 `.autonomous-dev/eval/minimax-run-*.json` 等 gitignore 产物名是否可随公开仓库提交（当前仅名称与派生数值）？
4. 计划 L24 的 `num` 描述与实现 `nonNegNum` 不一致，提交前更新计划还是保持原样？
