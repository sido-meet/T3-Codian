# 76 — 第 9 轮 BL-066 包体影响审计（r9-bundle-auditor）

- 角色/日期：`r9-bundle-auditor`（只读审计；仅写本报告，不改源码/测试/配置，不提交）；2026-12-20；分支 `feat/autonomous-dev` @ `acff248`（工作区含 BL-066 未提交改动：`src/t3/backend.ts`、`src/t3/protocol-v2.ts`、`src/ui/sidebar-model.ts` 及对应测试/README/CHANGELOG）[亲自验证]
- 环境：Windows 11 Pro for Workstations（10.0.26300）、PowerShell 7.6.11、Node v22.23.1、npm 10.9.8 [亲自验证]
- 结论：BL-066 落地后 `main.js` **287,396 B**（较基线 284,743 B **+2,653 B**，落在报告 72 预估 +1.5–2.7 KB 内、接近上限）；门禁 294,912 B（288 KiB），余量 **7,516 B（2.55%）**，最大可再增 **7,515 B**；构建确定（3 次 SHA 相同）；`styles.css`/`package.json`/`package-lock.json` 未变。**余量已不足 3%，BL-013 软预警应优先排期；后续任何 >7.5 KB 的功能将直接触发硬门禁失败**。

## 1. 方法与来源

- 在仓库根目录用 PowerShell 7.6.11 执行：`git diff --stat`/`git status --short`、`npm run build`（2 次）+ 构建前既有 `main.js` 哈希、`node scripts/verify-bundle.mjs`、`npm run test:coverage`（2 次）[亲自验证]
- 归因：用只读 esbuild JS API（与 `esbuild.config.mjs:8-21` 相同配置，`write:false, metafile:true`）对比当前工作区与 HEAD 版本；HEAD 版本通过 esbuild 插件对 3 个改动文件用 `git show HEAD:<path>` 替换（不落盘、不改文件），重建出的基线 `main.js` 恰为 **284,743 B**，与报告 72 基线一致，验证方法可靠 [亲自验证]
- 只读源码/文档：`scripts/bundlePolicy.mjs`、`scripts/verify-bundle.mjs`、`esbuild.config.mjs`、`docs/adr/0009-bundle-budget-288kib.md`、`docs/autonomous-dev/research/2026-12-20/72-r9-baseline-bundle.md`、`src/t3/{backend,protocol-v2}.ts`、`src/ui/sidebar-model.ts` [源码确认]
- 副作用仅 gitignored `main.js` 与 `coverage/`；build/coverage 前后 `git status --short` 已跟踪改动集合不变；未接触真实 Vault [亲自验证]

## 2. 门禁实跑

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| `npm run build` ×2 | exit 0；`[verify-bundle] OK: main.js 287396 bytes (< 294912), obsidian external, version 0.3.2.` | 两次输出一致 [亲自验证] |
| `node scripts/verify-bundle.mjs` | exit 0；同上 | 独立复跑 [亲自验证] |
| `main.js` SHA-256 | `e5016d6490f52ce77bc5d21104d197a1c97a71ba97193a2ebce25a1763b427ac` | 构建前既有产物（实现者构建）、build 1、build 2 三次一致；确定性结论由本人两次构建一致支撑；基线 SHA 为 `83bde754…f7f9e99` [亲自验证 + 72 报告] |
| `npm run test:coverage` ×2 | exit 0；**40 文件 / 506 用例全过**（较基线 492 +14）；两次指标一致 | 见 §5 [亲自验证] |
| 版本 / external / 依赖 | 0.3.2（manifest = package）；`obsidian` external；0 运行时依赖（无 dependencies/peer/optional，devDependencies 11） | `package.json`、`manifest.json:4`、`verify-bundle` 输出 [亲自验证] |

## 3. 基线 vs BL-066 落地后

| 指标 | 基线（HEAD `acff248`） | BL-066 工作区 | 变化 | 证据 |
| --- | ---: | ---: | ---: | --- |
| `main.js` 字节 | 284,743 B | **287,396 B** | **+2,653 B（+0.93%）** | `stat` / metafile [亲自验证] |
| 门禁（`MAX_BUNDLE_BYTES`） | 294,912 B（288 KiB） | 294,912 B | 0 | `scripts/bundlePolicy.mjs:6,18` [源码确认] |
| 余量 | 10,169 B（3.45%） | **7,516 B（2.55%）** | −2,653 B | 294,912 − 大小 [亲自验证] |
| 已用门禁 | 96.55% | **97.45%** | +0.90 pp | 大小 / 294,912 [亲自验证] |
| 最大可再增字节 | 10,168 B | **7,515 B** | −2,653 B | 最大可通过 294,911 B（`>=` 即失败）[源码确认 `bundlePolicy.mjs:18`] |
| `main.js` SHA-256 | `83bde754…f7f9e99` | `e5016d64…3b427ac` | 变化 | [亲自验证] |
| `styles.css` | 54,329 B | 54,329 B | 0（`git diff`/`git status` 无记录） | `stat` [亲自验证] |
| `package.json` / `package-lock.json` / `manifest.json` | — | 未改动 | 0 | `git diff --stat` 为空 [亲自验证] |

- 余量百分比按 7,516 / 294,912 = 2.5486%（2.55%）；已用 287,396 / 294,912 = 97.451%（97.45%）；折算二进制 KiB 为 280.66 KiB / 288 KiB，余 7.34 KiB [亲自验证，按字节换算]
- 基线余量消耗：2,653 / 10,169 = **26.09%**；剩余余量为原余量的 73.91% [亲自验证]

## 4. 增量归因（只读 esbuild metafile）

| 模块 | 基线 bytesInOutput | 落地后 | 增量 | 占增量比 | 说明 |
| --- | ---: | ---: | ---: | ---: | --- |
| `src/ui/sidebar-model.ts` | 8,973 B | 10,444 B | **+1,471 B** | 55.4% | UI 文案/格式化：命中率行、本轮/会话累计行、状态标签（中文 UTF-8 3 B/字）[亲自验证 + 源码确认 `sidebar-model.ts:233-312`] |
| `src/t3/protocol-v2.ts` | 18,290 B | 19,464 B | **+1,174 B** | 44.3% | 协议解析/聚合：`nonNegNum`、`TURN_USAGE_FIELDS`、`parseTurnTokenUsage`、`sumSessionTurnUsage`、`buildUsageBreakdown`、`findLatestTurnEntry`、流式合并补 `turnTokenUsage` [亲自验证 + 源码确认 `protocol-v2.ts:35,361-466,1073-1077`] |
| `src/t3/backend.ts` | 267 B | 267 B | **0 B** | 0% | 仅新增 `TokenUsageTotals`/`TokenUsageBreakdown` 接口与字段，TS 类型完全擦除 [亲自验证 + 源码确认] |
| `src/sessions/knowledge-sessions.ts` | 2,757 B | 2,765 B | **+8 B** | 0.3% | 源码未改；esbuild 压缩标识符/字符串分配次生效应 [亲自验证 + 推测] |
| **合计（输出文件）** | **284,743 B** | **287,396 B** | **+2,653 B** | 100% | metafile 输入合计 284,303→286,956 B，另有固定 440 B 运行时代码 [亲自验证] |

- 与报告 72 估算对比：协议解析实际 +1,174 B（估算 +800–1,500 B，命中）；UI 实际 +1,471 B（估算 +600–1,200 B，**超出上限 271 B**）；合计 2,653 B 落在 +1,500–2,700 B 预估区间内（达上限的 98.3%）[亲自验证 + 文档描述 `72-r9-baseline-bundle.md:56-61`]
- 当前最大模块：`ObsidianT3CodeView.ts` 132,027 B（45.9%）、`rpc-backend.ts` 23,719 B、`protocol-v2.ts` 19,464 B、`backend-manager.ts` 11,444 B、`sidebar-model.ts` 10,444 B [亲自验证]

### 代码质量/死代码检查

- 新增行无 `console.*`、`debugger`、`TODO/FIXME`、正则字面量或 `new RegExp`、定时器/`alert`（`git diff -U0` 过滤 0 命中）[亲自验证]
- 新增内部函数均被调用，无未引用导出/死代码；仅导出类型 `TokenUsageTotals`/`TokenUsageBreakdown` 编译后擦除 [源码确认]
- 轻微冗余（非缺陷，可作体积微调）：① `formatPromptCacheHitLine`（`sidebar-model.ts:266-275`）与 `formatPromptCacheHitPercent`（`:255-264`）重复同一套校验与 `toFixed(2)`；② `formatUsageBreakdownLine` 内嵌套 IIFE（`:294-299`）；③ `TURN_USAGE_FIELDS` 解析并汇总 `cacheCreationTokens`，但 UI 未展示该字段 [源码确认 + 推测，预计可省 100–250 B]

## 5. 覆盖率影响

| 指标 | 基线（报告 72） | BL-066（实测 2 次一致） | 变化 |
| --- | ---: | ---: | ---: |
| 测试文件 / 用例 | 40 / 492 | **40 / 506** | +14 |
| Stmts | 87.51% | **87.68%** | +0.17 pp |
| Branch | 80.60–80.62% | **81.00%**（原始输出显示 `81`） | +0.38–0.40 pp |
| Funcs | 90.24% | **90.37%** | +0.13 pp |
| Lines | 87.51% | **87.68%** | +0.17 pp |

- 关键文件：`sidebar-model.ts` 100 / 97.73 / 100 / 100（基线 100 / 97.64 / 100 / 100）；`protocol-v2.ts` 95.47 / 79.02 / 94.87 / 95.47（基线 95.11 / 77.31 / 94.28 / 95.11）；`backend.ts` 100 / 100 / 100 / 100 [亲自验证]
- 与任务预期（87.66 / 80.98 / 90.37 / 87.66）差异：实测 Stmts/Branch/Lines 高 0.02 pp，Funcs 相同；两次运行完全一致，非 v8 抖动。建议 STATE/EVALUATION/日志以实测 **87.68 / 81.00 / 90.37 / 87.68** 记录 [亲自验证]

## 6. 余量与 ADR-0009 风险评估

- 现状：余量 **7,516 B（2.55%）**，最大可再增 **7,515 B**；按门禁 1% ≈ 2,949 B 计，余量不足 3 个百分点 [亲自验证]
- ADR-0009（`docs/adr/0009-bundle-budget-288kib.md:12-19`）将硬门禁定为 288 KiB，并写明“若接近新门槛，应先做体积剖析并再次通过 ADR 记录调整”；当前已用 97.45%，明显进入“接近门槛”区间，任何后续功能若增 >7.5 KB 会直接构建失败；放宽门禁必须新写 ADR，不得静默修改 `bundlePolicy.mjs:6` [源码确认 + 文档描述]
- BL-013 状态：`scripts/` 与 `esbuild.config.mjs` 中未发现任何体积软预警或 metafile 报告实现（仅 BACKLOG/STATE 提及）[亲自验证 grep + 源码确认]
- **BL-013 应优先排期**：建议紧随本轮落地软预警（不改硬门禁、不将报告打进包/入库），阈值按现状校准为“已用 ≥97% 或余量 <3%（<8,847 B）即告警”，并提供按模块 metafile 增量报告；当前 97.45% 会立即触发告警，这是预期信号 [推测]
- 对后续轮次的约束：BL-067（contextUsage 口径）、BL-027（声明式设置）、BL-028（i18n，预计体积最大）等实施前需先做体积预算；任何单轮 >2–3 KB 改动需在评审中说明并考虑裁剪或 ADR [推测]

## 7. 关键要点

- BL-066 后 `main.js` **287,396 B**（+2,653 B），门禁 294,912 B，余量 **7,516 B（2.55%）**，最大可再增 **7,515 B**；3 次构建 SHA-256 一致，版本 0.3.2，`obsidian` external，0 运行时依赖 [亲自验证]
- 增量归因：UI 格式化/文案 +1,471 B（55.4%）> 协议解析 +1,174 B（44.3%）> 压缩次生 +8 B；`backend.ts` 类型擦除 0 B；实际增量落在预估区间内但接近上限，UI 部分超出预估 271 B [亲自验证]
- 无死代码、无调试残留、无新增正则；仅有少量可微调的重复校验与未展示字段（约 100–250 B）[亲自验证 + 源码确认]
- 覆盖率 40 文件 / 506 用例，**87.68 / 81.00 / 90.37 / 87.68**（两次一致，略高于任务预期 87.66/80.98/90.37/87.66）[亲自验证]
- 余量已不足 3%，BL-013 软预警应优先；继续扩功能前需体积预算或按 ADR-0009 重新评估门禁 [推测]

## 8. 候选 Backlog 项（7 项评分；`U×I×E×F/(D+M+R)`）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| BL-013 | 包体积软预警 + esbuild metafile 按模块报告（不改硬门禁） | 3 | 4 | 0.95 | 4 | 2 | 1 | 1 | **11.40** | 余量仅 7,516 B（2.55%），已用 97.45%，无软预警时下一次超限只能硬失败 [沿用 `BACKLOG.md:51`，亲自验证现状] |
| R9-FU1 | BL-013 阈值校准：已用 ≥97% 或余量 <3% 告警，附按模块增量 | 2 | 3 | 0.9 | 4 | 1 | 1 | 1 | **7.20** | 旧 90%/95% 阈值在当前 97.45% 下会立即触发，需与 BL-013 一并校准 [推测] |
| BL-066-FU1 | 可选体积微调：去重命中率校验、按需裁剪未展示的 `cacheCreationTokens` | 1 | 2 | 0.9 | 3 | 1 | 1 | 1 | **1.80** | 预计仅省 100–250 B，仅在下一功能逼近门禁时值得做 [源码确认 + 推测] |

## 9. 待验证问题

1. `knowledge-sessions.ts` +8 B 是否纯属 esbuild 标识符/字符串压缩分配次生效应？需比对两次构建的 minified 片段确认 [推测]。
2. 任务预期覆盖率 87.66 / 80.98 / 90.37 / 87.66 与实测 87.68 / 81.00 / 90.37 / 87.68 不一致（两次实测稳定）；需确认预期值来源并统一记录口径 [亲自验证]。
3. BL-013 告警阈值选“已用 ≥97% / 余量 <3%”还是相对增量（如单轮 >2 KB），以及是否需要在 CI 中输出 metafile 摘要（不进包、不入库）[推测]。
4. `cacheCreationTokens` 已解析并计入会话汇总但 UI 未展示：是有意预留还是应裁剪 [源码确认]。
5. 后续大体积项（如 BL-028 i18n、BL-067）是否会突破 7,515 B；若会，需先写 ADR 评估提高 288 KiB 门禁或做体积裁剪 [推测]。
