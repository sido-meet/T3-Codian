# 42 — Round 7 评测脚手架门禁与测试接入审计（BL-061）

- 日期：2026-12-20；范围：新增 `scripts/eval/t3-eval.mjs` 与 `tests/t3-eval.test.ts` 如何通过仓库全部门禁；基线 `feat/autonomous-dev` @ `48e6126`。
- 方法：只读审阅配置与既有测试；只读 ESLint 探针（`--print-config`、`--stdin --stdin-filename`）；`tsc --listFilesOnly`；在 `os.tmpdir()` 建临时探针（`finally` 已删）验证 `.mjs` 推断与主入口守卫；统计 ESLint 实际 lint 文件。未改源码/配置，未发起 T3/网络调用，未触碰真实 Vault。

## 一、门禁逐项结论

### 1. `npm run lint` 会 lint 两个新文件
- `lint` = `eslint . --max-warnings=0`（`package.json:11`）；`eslint.config.mjs:7-14` 的 `ignores` 不含 `scripts/**` 或 `tests/**`。`--print-config scripts/eval/t3-eval.mjs` 返回完整配置而非 ignored `[亲自验证]`；`eslint scripts --format json` 实际 lint 了全部 9 个 `.mjs` `[亲自验证]`。
- `lint:obsidian` 仅作用于 `src`（`package.json:12`），且 `eslint.obsidian.config.mjs:7-20` 忽略 `scripts`、`tests`、`**/*.mjs`、`**/*.mts` → 新文件完全不在范围内 `[源码确认]`。
- `.mjs` 由 `typescript-eslint/parser` 解析，globals = browser + node（`WebSocket`/`fetch`/`URL`/`AbortController`/`TextEncoder`/`process`/`Buffer`/`console`/`setTimeout` 均已定义）`[亲自验证]`；`no-console` 关闭 → 脚本可直接用 `console.log/error` `[亲自验证]`。启用的 83 条规则中会咬人的：
  - `no-undef`（error，仅 `.mjs` 开启；`.ts` 关闭）`[亲自验证]`。JSDoc 里勿引用不存在的全局类型名。
  - `@typescript-eslint/no-unused-vars`：`argsIgnorePattern: '^_'` 仅覆盖形参；**未使用的 catch 绑定必报错**，`_err` 也不行 → 不写绑定：`catch { /* ... */ }` `[亲自验证]`。
  - `no-empty`（`allowEmptyCatch: false`）：`catch {}` 报错；只含注释的 `catch { /* optional */ }` **通过**（注释视为非空）`[亲自验证]`。
  - `preserve-caught-error`（ESLint 10 recommended 已开启）：`catch (err) { throw new Error('x') }` 报错，须 `throw new Error('x', { cause: err })`；`catch { throw new Error('x') }` 通过；`catch (err) { throw err; }` 被 `no-useless-catch` 拒绝 `[亲自验证]`。
  - `no-control-regex`：`/[\x00-\x1f]/` 与 `\u0000-\u001f` 两种写法均报错（字面量与 `new RegExp('...')` 都查）→ 避免控制字符正则；确需时用 `// eslint-disable-next-line no-control-regex`（先例 `tests/deploy-script.test.ts:186`）`[亲自验证]`。
  - `no-useless-escape`：常用脱敏正则 `/Bearer\s+[A-Za-z0-9._~+/=-]+/gi`、`/wsTicket=[^&\s"']+/gi`、`/[?&]token=[^&\s"']+/gi` 均通过 `[亲自验证]`。
  - `no-var`/`prefer-const` 仅对 `.ts` 开启；`.mjs` 仍建议 const/let。
- `tests/t3-eval.test.ts`（.ts，69 条启用规则）：`no-undef` 关闭；`@typescript-eslint/no-explicit-any` **开启** → 用 `unknown` + 断言，勿用 `any`；`prefer-const`、`no-var`、`preserve-caught-error`、`no-empty`、`no-control-regex`、`no-useless-escape`、`@typescript-eslint/no-unused-vars` 同 `.mjs`；未启用类型感知规则（无 `no-floating-promises`）`[亲自验证]`。

### 2. `npm run typecheck`：`.mjs` 会被拉入程序，JSDoc 决定测试侧类型
- `tsconfig.json:8` `allowJs: true`，`:21-24` `include` 仅 `src/**/*.ts`、`tests/**/*.ts`；测试导入的 `.mjs` 会被解析进 program：`tsc --noEmit --listFilesOnly` 已包含 `scripts/autonomous-dev/policy.mjs`、`scripts/releasePolicy.mjs`、`scripts/bundlePolicy.mjs` `[亲自验证]`。既有测试均用显式 `.mjs` 相对导入（`tests/verify-bundle.test.ts:2`、`tests/release-notes.test.ts:2-6`、`tests/autonomous-dev-policy.test.ts:5-19`）。
- 临时探针结果 `[亲自验证]`：① 导入的 `.mjs` 带 JSDoc `@param` 时，测试传错类型报 `TS2322`；② **无 JSDoc 时传错参数类型不报错**（status 0）→ 所有导出纯函数写严格 JSDoc（`@param`/`@returns`/`@typedef`）；③ `.mjs` 语法错误使 typecheck 失败（`TS1005`），缺少命名导出报 `TS2305`；④ `checkJs` 未开，`.mjs` 内部未使用变量等逻辑问题 tsc 不查 → ESLint 是 `.mjs` 内部的唯一静态检查。
- `isolatedModules: true`：测试只用 `import type` 引类型；`types: ["node"]`、DOM lib 已足够 `spawnSync`/`process`。

### 3. `vitest` / `npm test` / 覆盖率
- `vitest.config.mts:10-13`：`environment: 'node'`，`include: ['tests/**/*.test.ts']` → `tests/t3-eval.test.ts` 自动纳入；`import ... from '../scripts/eval/t3-eval.mjs'` 是仓库既有可行模式（3 处测试先例）`[源码确认]`。`setupFiles` 只补 `window`/`confirm`（`tests/setup.ts:1-11`）。
- 覆盖率（`:14-22`）：`include: ['src/**']`，仅 `src/context.ts` 与 `src/t3/{rpc,transcript}.ts` 有 100% 阈值，无全局阈值 → 新增 `scripts/` 与 `tests/` 文件不改变阈值与百分比 `[源码确认]`。子进程会继承 `NODE_V8_COVERAGE` 但被 `include: src/**` 过滤（推断，见待验证 2）。
- CI：`ubuntu-latest` + `windows-latest`，Node 22（`.github/workflows/ci.yml:14-48`）→ 测试与脚本必须跨平台；测试勿硬编码 Windows 路径/盘符。

### 4. `npm run build` / `verify-bundle` 不受影响
- `esbuild.config.mjs:10` 仅入口 `src/main.ts`；`scripts/sync-skills.mjs` 只写 `src/skills/skill-content.generated.ts`；`scripts/verify-bundle.mjs:6-37` 只读 `main.js`、`manifest.json`、`package.json`。当前 `main.js` = 282,801 B，门禁 288 KiB = 294,912 B（`scripts/bundlePolicy.mjs:6`），余量 12,111 B `[亲自验证]`。不改 `src/**` 则包体逐字节不变。

### 5. 其他接入事实
- 自主运行守卫 `BOUNDARY_FILES` 仅 `.claude/settings*.json` 与 `scripts/autonomous-dev/{config.json,policy.mjs,runner.mjs,guard-hook.mjs}`（`scripts/autonomous-dev/policy.mjs:350-357,505-516`），`scripts/eval/`、`tests/` 不在边界内；`allowedTools` 含 `Bash(node scripts/*)`（`policy.mjs:39`）`[源码确认]`。
- `.gitignore` 未忽略新路径；`.autonomous-dev/` 已忽略（`.gitignore:72-73`），报告输出不会入版本库。`.gitattributes:2` 为 `* text=auto eol=lf` → `.mjs`/`.ts` 用 LF `[源码确认]`。
- 现有 CLI 脚本（`verify-bundle.mjs`、`release-notes.mjs`）是顶层直接执行、测试只导入 `*Policy.mjs`；仓库尚无 `import.meta` 主入口守卫先例 → 双入口脚本必须新建守卫。

## 二、主入口守卫与 spawn 约定（推荐）

- **Windows 盘符大小写坑（实测）**：Git Bash 下 `node --input-type=module -e` 的 `import.meta.url` 为 `file:///e:/...`（小写盘符），而 `resolve`/子进程常给 `E:\...`；仓库 `scripts/autonomous-dev/runner.mjs:25-31` 也记录了该现象 `[亲自验证]`。裸比较 `import.meta.url === pathToFileURL(process.argv[1]).href` 可能把 CLI 模式误判为 false（`--dry-run` 会走真实路径）。
- **跨平台可测性**：`path.posix.resolve`/`fileURLToPath` 在 Linux 上无法模拟 Windows 路径，因此把大小写比较拆成字符串纯函数 `urlsMatch`，测试可在 ubuntu CI 上验证 win32 分支。
- 模块顶层只放定义与受守卫的 CLI 调用；**禁止顶层 I/O/网络/env 读取抛错**（Vitest 导入即执行）。
- 临时探针验证下述骨架：`spawn(process.execPath, [script, '--dry-run'])` 输出 `CLI_RAN`；`import()` 只输出 `IMPORTED`；`urlsMatch` win32 大小写不同返回 true `[亲自验证]`。

```js
// scripts/eval/t3-eval.mjs — 零依赖 ESM，纯函数全部导出并带严格 JSDoc
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** @param {string} moduleUrl @param {string} candidateUrl @param {NodeJS.Platform} [platform] @returns {boolean} */
export function urlsMatch(moduleUrl, candidateUrl, platform = process.platform) {
  if (candidateUrl === moduleUrl) return true;
  return platform === 'win32' && candidateUrl.toLowerCase() === moduleUrl.toLowerCase();
}

/** @param {string} [moduleUrl] @param {string} [argv1] @param {NodeJS.Platform} [platform] @returns {boolean} */
export function isMainModule(moduleUrl = import.meta.url, argv1 = process.argv[1], platform = process.platform) {
  if (typeof argv1 !== 'string' || argv1.length === 0) return false;
  return urlsMatch(moduleUrl, pathToFileURL(resolve(argv1)).href, platform);
}

// 导出：parseArgs / evaluateToolCommand / redactSecrets / cacheHitRatio / validateOrigin /
//       summarizeReport / runCli（返回 exitCode；错误信息先过 redactSecrets）
if (isMainModule()) {
  try { process.exitCode = await runCli(process.argv.slice(2)); }
  catch (error) { console.error(redactSecrets(error instanceof Error ? `${error.message}` : String(error))); process.exitCode = 1; }
}
```

- 错误分支若在 `catch (err)` 里 `throw new Error(...)` 必须带 `{ cause: err }`；否则改 `catch {}`/直接设置 `exitCode`（见 §一.1）。
- 测试侧 spawn：用 `process.execPath`（不是 `'node'`、不经 shell、不能 spawn `.cmd`），参数数组传脚本路径；`spawnSync(process.execPath, [scriptPath, '--dry-run'], { encoding: 'utf8', timeout: 15_000, windowsHide: true, cwd: repoRoot })`。显式测试超时（参考 `tests/deploy-script.test.ts:44-45,196-200` 的 30s/90s 先例，Node 脚本 15–20s 足够）。脚本路径用 `join(repoRoot, 'scripts', 'eval', 't3-eval.mjs')`，`repoRoot = fileURLToPath(new URL('..', import.meta.url))`（`tests/deploy-script.test.ts:18` 同款）。
- 仅 `--dry-run`/`--self-test`/`--help`/错误参数允许在测试中 spawn，绝不触发真实 T3/网络。真实运行脚本内部若调 `t3.cmd`，按 `src/t3/cli.ts:8-22` 的 `ComSpec /d /v:off /s /c` 包装并拒绝 `" % & | < > ^ ! CR LF`（测试不覆盖此路径；由实现+主协调者实测）。

## 三、`tests/t3-eval.test.ts` 测试计划建议

1. 纯函数（直接导入，无 spawn）：`parseArgs` 默认值（`codex`/`minimax-cn/MiniMax-M3.1-Flash`/`kv-cache,tool-approval`/`120000`）、`--out`、未知 flag、未知 scenario、`--timeout-ms 0|-1|abc`、缺值 flag、`--help`；命令白名单：接受 `echo T3-CODIAN-TOOL-OK`、`"C:\Program Files\PowerShell\7\pwsh.exe" -Command 'echo T3-CODIAN-TOOL-OK'`，拒绝 `;&|<>`、反引号、`$(`、换行、`rm/del/format/curl/wget/iex/cmd/bash/sh`、重定向、缺标记、空串；**注意不要用裸子串 `/sh/` 匹配（会误杀 `pwsh`）**；同一 `requestId` 只响应一次的状态机（如可导出）；脱敏（`Bearer`、`wsTicket=`、`token=`、JSON `"token":"..."`，幂等、不误伤普通文本）；`cacheHitRatio`（25/100=0.25、cached=0→0、input≤0/非有限→0 不产生 NaN/Infinity）；`validateOrigin`（仅 `127.0.0.1`/`localhost`/`[::1]`，拒绝其他 http host）。
2. 主入口：`urlsMatch('file:///e:/x/t3-eval.mjs','file:///E:/x/t3-eval.mjs','win32')===true`、`'linux'===false`；`isMainModule(scriptUrl, scriptPath)===true`（当前平台真实路径）、不同路径/`undefined`/空串为 false。
3. spawn CLI：`--dry-run` 退出 0、stdout 含配置与场景、传入 `--out <temp>/report.json` 时**不创建文件**；`--self-test` 退出 0；`--help` 退出 0 且列出全部 flag；非法参数（如 `--scenarios nope`）退出非 0 且 stderr 有说明。断言 `result.error` 为 `undefined` 再断言 `status`；各例给显式超时。可选：spawn 时把 `TEMP`/`TMP` 指向空临时目录并断言 `--dry-run` 后目录仍空（需 `try/finally` 清理）。

## 四、实施检查清单

- [ ] `scripts/eval/t3-eval.mjs`：零依赖、LF、严格 JSDoc、导出纯函数、主入口守卫（win32 忽略大小写）、无顶层副作用；全部 `catch` 无未用绑定；`new Error` 在 catch 中带 `{ cause }`；无控制字符正则；不写任何真实个人/Vault 路径。
- [ ] `tests/t3-eval.test.ts`：仅导入 + spawn `--dry-run`/`--self-test`/`--help`/非法参数；无 `any`；无未用导入/参数（形参用 `_` 前缀）；跨平台（`process.execPath`、`join`、无盘符硬编码）；显式超时；临时目录 `finally` 清理。
- [ ] 不修改 `package.json`/`tsconfig.json`/`vitest.config.mts`/eslint 配置/`src/**`；无需新增依赖或 npm script。
- [ ] 门禁复核：`npm run typecheck`、`npm run lint`、`npm run lint:obsidian`、`npm run test:coverage`（覆盖率与用例数记录）、`npm run build`（`main.js` 仍 282,801 B）。

## 五、关键要点

- 两个新文件都会被 `npm run lint` 检查（flat config 未忽略），`lint:obsidian` 不受影响；`.mjs` 的 `no-undef` 开启而 `.ts` 关闭，`@typescript-eslint/no-explicit-any` 在 `.ts` 开启。
- 必踩规则：`preserve-caught-error`（catch 内新建 Error 要 `{ cause: err }`）、未用 catch 绑定即报错（省略绑定）、`no-empty`（`catch {}` 报错但 `catch { /* 注释 */ }` 通过）、`no-control-regex`（`\x00`/`\u0000` 都报）、`no-useless-catch`（`throw err` 报错）。
- `typecheck` 会经测试导入把 `scripts/eval/t3-eval.mjs` 拉入 program：`.mjs` 语法错误/缺导出会失败；导出函数必须写严格 JSDoc，否则测试传错类型静默通过；`.mjs` 内部逻辑只有 ESLint 把关。
- 主入口守卫必须处理 Windows 盘符大小写差异（Git Bash 实测 `import.meta.url` 为小写盘符）；拆出 `urlsMatch` 纯函数以便在 Linux CI 覆盖 win32 分支；测试用 `process.execPath` spawn。
- 覆盖率阈值只针对 `src/**` 三个文件，`build`/`verify-bundle` 只打包 `src/main.ts`：不改 `src/**` 则覆盖率与 `main.js`（282,801 B）均不变。

## 六、建议 BACKLOG（7 项评分 U/I/E/F/D/M/R，`Priority = U×I×E×F/(D+M+R)`）

- **BL-061**（现有，本轮实施）：U5 I5 E0.9 F5 D3 M2 R2 = **16.07** — 本报告给出其脚手架/测试通过全部门禁的精确约束（无新增分数变更）。
- **可选新增（低优先）**：把 `urlsMatch`/`isMainModule` 提炼为共享 `scripts/node-main.mjs` 并在 CONTRIBUTING 记录 CLI 脚本约定：U2 I2 E1 F3 D1 M1 R1 = **4.00** — 目前仅 `t3-eval.mjs` 一个双入口脚本，先内联，出现第二个复用者再提取。

## 七、待验证问题

1. 在 Git Bash 与 PowerShell 两种 shell 下实际运行最终版 `node scripts/eval/t3-eval.mjs --dry-run`/`--self-test`，确认真实文件（而非探针）守卫在两种盘符大小写下均进入 CLI 分支；`npm test` 在 ubuntu + windows CI 均需通过。
2. `vitest run --coverage` 下测试 spawn 的 Node 子进程继承 `NODE_V8_COVERAGE` 是否产生额外覆盖条目；按配置应被 `include: ['src/**']` 过滤，实施后以实测覆盖率数字确认。
3. 真实运行路径中 `t3.cmd` 的 Windows 参数转义（`ComSpec` 包装）与超时/清理行为不在单测覆盖范围，需主协调者按计划实机验证并记录。
4. `--dry-run` 与 `--out` 同时出现时的语义（建议允许解析但不写文件）及退出码约定（建议 0 成功、1 场景断言失败、2 用法错误）需实现子 Agent 与测试子 Agent 对齐。
