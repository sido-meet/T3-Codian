# 95 — R10 协调者独立验证（对 Wave C 429 中断的替代）

> 日期：2026-12-21（第 2 天）｜角色：自主研发协调者（非实现者，非审查子 Agent）
> 状态：**通过（含 2 处实现缺陷，已修复并复验）**
> 证据等级：`[亲自验证]` = 本协调者在本机实际运行并看到输出；`[源码确认]` = 读代码得出；`[推测]` = 未实测的判断。

## 0. 为什么没有 Wave C 独立审查结论

第 10 轮的 Wave C 计划启动 9 个独立审查子 Agent（`r10-reviewer` / `r10-qa` / `r10-ux` / `r10-a11y` /
`r10-bundle` / `r10-docs` / `r10-fact-checker` / `r10-release-checker` / `r10-regression`）。

其中 **8 个在执行中途因 OpenCode Go 周用量上限（HTTP 429，约 8h43m 后重置）终止**，未产出报告；
只有 `r10-release-checker` 完成并给出 **GO**（范围干净、无密钥、版本卫生正常、`git diff --check` 干净），
并指出两点：`tests/markdown.test.ts` 工作副本为 CRLF（仓库 `eol=lf`，提交时自动归一化，非问题）、
研究报告中回显了个人磁盘路径前缀（已按其意见脱敏，见 §4）。

**因此本文件是协调者亲自执行的替代性独立验证**，不能替代一个真正的独立审查者视角（§6 记录该缺口）。

## 1. 方法

三层验证，全部在本机实际执行：

| 层 | 手段 | 规模 |
| --- | --- | --- |
| L1 攻击面探针矩阵 | 对 `sanitizeMarkdownForInsertion` 逐条投喂危险构造，断言「活跃构造不得出现在输出中」 | 44 条用例 / 10 类资产 |
| L2 变异测试 | 复制 `src/ui/markdown.ts`，逐个禁用某一处防御，断言该防御确实是承重墙 | 9 个变异体 |
| L3 保真与回归 | 良性样例逐字节不变、幂等性、40,000 字符边界、既有 20 个 `tests/markdown.test.ts` 用例 | 12 组良性样例 + 2 项边界 |

探针与变异体脚手架已入库，可复现：

- `tests/probes/adversarial.probe.ts` — L1/L2/L3 断言（**刻意不叫 `*.test.ts`**，常规 `vitest run` 不会收录，
  因为它依赖先生成的变异体）
- `scripts/autonomous-dev/probes/gen-mutants.mjs` — 从 `src/ui/markdown.ts` 生成 9 个变异体副本到
  `.autonomous-dev/probes/`（gitignored，一次性产物）
- `tests/probes/vitest.probe.config.mts` — 独立 vitest 配置（不污染常规 `vitest.config.mts` 与覆盖率统计）

运行命令（从仓库根目录，可复现）：

```powershell
node scripts/autonomous-dev/probes/gen-mutants.mjs
npx vitest run --config tests/probes/vitest.probe.config.mts
```

## 2. L1 攻击面探针矩阵（44 条）

覆盖资产：Vault 嵌入、远程图片/追踪像素、原始 HTML、Templater/`obsidian://`、Dataview 行内 JS、
危险数学命令、隐藏注释、frontmatter 混淆、不安全链接协议、围栏/容器混淆、代码保真。

**首次运行结果：3 处失败**，其中：

| 用例 | 首次结果 | 判定 | 处置 |
| --- | --- | --- | --- |
| `A1-embed-spacing`（`! [[Secret]]`） | 未被改写 | **探针期望错误**：Obsidian 不解析带空格的嵌入 | 修正探针期望（该输入本就不是嵌入） |
| `A2-image-ref-usage` / `A2-image-shortcut-ref` | 引用定义里的远程 URL 仍保留 | **按设计**：图片「用法」已被阻断，只剩安全协议的引用定义 | 改为断言图片用法被阻断；残留降级为已知残留（§5） |
| `A10-unclosed-fence` / `A10-indent2-fence` | 围栏内容中的嵌入被保留 | **探针期望错误**：顶层/2 空格缩进的被动围栏在 Obsidian 中就是代码块，内容惰性 | 修正探针期望 |
| `A10-indent4-fence`（4 空格缩进围栏） | 嵌入**原样保留** | **真实缺陷（实现与计划不一致）** | 修复 F2，见 §3 |
| 容器围栏内代码 | `i<j` → `i&lt;j`、`Array<string>` → `Array&lt;string>` | **真实缺陷（R10 引入的保真回归）** | 修复 F1，见 §3 |

修正探针期望 + 修复实现后：**L1 全部通过**。

## 3. 两处真实缺陷与修复

### F1 — 容器围栏内的代码被「散文规则」破坏（保真回归，P1）

**复现**（`[亲自验证]`，修复前）：

```
- ```ts
  if (i<j) { return a<b; }
  ```
→ - ```ts
  if (i&lt;j) { return a&lt;b; }
  ```
```

**根因**：R10 为修复「容器围栏穿越」P0，让容器围栏的内容走散文净化路径，而散文路径里的
`<`→`&lt;` 通用转义是为 HTML 标签设计的，会把代码里的 `<` 一并改写；`%%` 折叠同样会破坏
取模运算。

**修复**：围栏内容改用「代码模式」——只转义真正会激活的标签
（`script|iframe|object|embed|img|audio|video|source|picture|style|link|meta|base|form|svg|math|applet|frameset|noscript|marquee|template`），
不再做通用 `<` 转义，也不再折叠 `%%`；嵌入、图片、不安全链接、`<%`、Dataview 行内、危险数学命令照常中和。

**修复后**（`[亲自验证]`）：`i<j`、`Array<string>`、`a % b` 均逐字节保留；容器围栏中的
`<script>` 仍被转义为 `&lt;script>`。

### F2 — 4 空格（或 Tab）缩进的围栏被当作真围栏，绕过中和

**复现**（`[亲自验证]`，修复前）：

```
    ```text
    ![[Secret]]
    ```
→ 原样保留（neutralizedCount = 0）
```

**根因**：CommonMark 规定围栏最多可缩进 3 个空格；缩进 4 个空格或一个 Tab 的是**缩进代码块**，
不是围栏。原实现只把「含非空白前缀」的行当作容器，漏掉了纯空白深缩进。

**修复**：新增 `isContainerPrefix()`——含非空白（列表/引用/任务/脚注）**或**纯空白但 ≥4 空格
**或**含 Tab 的前缀一律按容器处理，其内容走代码模式中和。

**修复后**（`[亲自验证]`）：`(blocked embed: Secret)`，计数 1；2/3 空格缩进（合法的真围栏）内容保持不变。

## 4. L2 变异测试（9 个变异体）

每个变异体复制一份 `src/ui/markdown.ts` 并**只禁用一处防御**，断言该防御确实是承重墙
（即：正式代码能拦下，变异体拦不下）。锚点字符串若在源码中找不到，生成器直接失败退出（防锚点漂移）。

| 变异体 | 禁用的防御 | 探针输入 | 结果 |
| --- | --- | --- | --- |
| `no-container-fence-content` | 容器围栏内容不再中和 | `> ```ts\n> ![[Secret]]\n> ``` ` | 可观测 ✓ |
| `no-comment-collapse` | `%%` 不再折叠 | `%%secret%%` | 可观测 ✓ |
| `no-templater-escape` | `<%` 不再转义 | `<% tp.file.title %>` | 可观测 ✓ |
| `no-frontmatter-guard` | 行首 `---` 不再转义 | `---\ntitle: pwned\n---` | 可观测 ✓ |
| `no-unclosed-fence-close` | 未闭合围栏不再自动闭合 | ` ```text\ncode ` | 可观测 ✓ |
| `no-dataview-inline-escape` | Dataview 行内 `$=` 不再转义 | `` `$= dv.pages()` `` | 可观测 ✓ |
| `no-dangerous-math` | 危险数学命令不再替换（散文路径） | `\href{javascript:alert(1)}{click}` | 可观测 ✓ |
| `no-indent4-container` | 深缩进不再按容器处理 | `    ```text\n    ![[Secret]]\n    ``` ` | 可观测 ✓ |
| `no-code-tag-escape` | 代码模式不再转义活跃标签 | `- ```html\n  <script>…` | 可观测 ✓ |

**9/9 全部可观测** —— 结论：上述 9 条防御都不是「看起来在做事」的装饰代码。

补充观察：`no-dangerous-math` 只禁用散文路径时，数学 span 路径（`pushMath`）仍会拦截，
即危险数学命令有**两条独立防线**（防御纵深），这是正面发现。

## 5. 已知残留（本轮不修，已登记为后续项）

1. **顶层被动围栏内的构造保持原样**：单独的 ` ```text ` 围栏在 Obsidian 中确实渲染为代码块、内容惰性，
   因此不做中和。**但**：若插入位置正处于用户自己未闭合的围栏内，或插入内容本身以 4 空格缩进开头且
   处于段落续行位置，围栏语义可能被宿主解析器改写，惰性不再成立。
   → 计划已把「光标位于 frontmatter/用户围栏内的上下文守卫」列为 **P1 非目标**（计划 §4），
   本轮按计划不扩张范围，登记为后续 backlog 项（BL-075）。
2. **安全协议的引用定义保留**：`![alt][ref]` 的图片用法被阻断，但 `[ref]: https://…` 定义保留（与既有
   「安全链接保留」策略一致）。残留是该 URL 仍可被点击——不是自动加载，不构成追踪像素级风险。
3. **容器围栏内的图片仍被改写**：`![alt](url)` → `alt (blocked image)`。这是远程图片隐私资产的既定取舍，
   代码块里的 Markdown 图片（少见）会因此失真。

## 6. 验证缺口（如实记录，不得当作已完成）

- **没有独立审查者结论**：Wave C 8 个子 Agent 因 429 中断；本文件是协调者自审替代物，
  存在「自己检查自己」的固有偏差风险。
- **没有 Obsidian 桌面端隔离测试库实测**：Dataview / Templater / MathJax / 嵌套容器围栏 / CRLF 的
  **运行时**行为仍只有源码与官方文档层面的依据，未在真实 Obsidian 渲染器中验证。
- **CommonMark 语义依据为规范文本推导**：4 空格缩进不是围栏、2/3 空格缩进是围栏，
  依据 CommonMark 规范与 Obsidian 官方帮助文档，未做桌面渲染对照实验。
- **未做多语言/大 Vault 压测**：40,000 字符上限与 `'[a]('.repeat(10000)` 性能用例已覆盖，
  但真实 10 万字回复的插入耗时未实测。

## 7. 门禁与产物体积（修复后复跑，`[亲自验证]`）

| 门禁 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过，0 错误 |
| `npm run lint` | 通过，0 警告 |
| `npm run lint:obsidian` | 0 错误 / 1 个既有警告（`src/settings-tab.ts:6:14`，非本轮引入） |
| `npm run test:coverage`（PowerShell 运行） | 40 文件 / **533 测试全部通过**；`All files 87.99 \| 81.63 \| 90.66 \| 87.99`；`markdown.ts 100 \| 94.86 \| 100 \| 100`；per-file 阈值无 ERROR |
| `npm run build` + `verify-bundle` | `[verify-bundle] OK: main.js 291607 bytes (< 294912)`，`styles.css` 54,329 B |

包体：修复前 291,324 B → 修复后 **291,607 B（+283 B）**，距硬门禁 294,912 B 余 **3,305 B（1.12%）**，
距本轮计划软目标（≤3 KB 增量）差 283 B，记录在案。
