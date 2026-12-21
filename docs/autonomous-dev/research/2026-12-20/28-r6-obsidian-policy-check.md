# 28 — 第 6 轮 Obsidian 官方政策与社区目录要求核查（R6 文件）

- 日期：2026-12-20 · 角色：`r6-obsidian-policy-check` · 范围：`feat/autonomous-dev` 工作区与公开官方资料（只读）
- 未改源码/测试/配置，未读写真实 Vault，未登录或向外部提交内容；外部文档仅作数据引用。
- 来源（均访问于 2026-12-20）：
  - 官方文档源仓库 `obsidianmd/obsidian-developer-docs@22f4ae4b133fef74969695a84827673d6ee1a6e3`（2026-12-20T04:04:01Z，docs.obsidian.md 的 Markdown 源）：`en/Community directory/Developer policies.md`（页面 `https://docs.obsidian.md/Developer+policies`）、`Submission requirements for plugins.md`、`Frequently asked questions.md`（FAQ）、`Manage your plugin or theme.md`、`en/Plugins/Releasing/Plugin guidelines.md`、`Submit your plugin.md`、`Release your plugin with GitHub Actions.md`、`en/Reference/Manifest.md`。
  - `obsidianmd/obsidian-releases@7a069d04a7d1e07511b76a385b224d97c87e25dd`（2026-12-20T06:27:03Z）：`README.md`、`community-plugins.json`（第 82484 行）、`plugin-review.md`；目录页 `https://community.obsidian.md/plugins/t-three-codian`（curl，HTTP 200）。
  - 仓库：`README.md`、`README.zh-CN.md`、`manifest.json`、`LICENSE`、`CONTRIBUTING.md`、`.github/**`、`versions.json`、`src/**` 与 R6 计划 `docs/superpowers/plans/2026-12-20-r6-onboarding-deploy-guard.md`；只读 `gh api repos/sido-meet/T3-Codian/...`。
- 证据等级：`[亲自验证]` 本机命令/页面抓取；`[源码确认]` 仓库文件行号；`[文档描述]` 官方文档原文；`[推测]` 未直接验证。

## 0 高优先级新事实：已列入官方社区目录（“尚未上架”表述已过时）

- `community-plugins.json` 已含 `id: t-three-codian`、`name: T3-Codian`、`author: sido`、`repo: sido-meet/T3-Codian`（`obsidian-releases@7a069d04…` 第 82483–82489 行，`id` 位于第 82484 行）。`[亲自验证]`
- 该条目由镜像提交 `6262d93b102dafe56c9e274fd9d25e67b9ab5373`（2026-12-20T04:21:38Z，`Mirror community plugins and themes (-2/+1 plugins…)`）加入；前一提交 `48767e87e20b8a17971523228745e9de06acb3b8`（03:22:10Z）中不存在。**09 号报告基于 48767e87e2 的“未含”结论已过期。** `[亲自验证]`
- 目录页 `https://community.obsidian.md/plugins/t-three-codian` 返回 200，标题 `T3-Codian - Obsidian Plugin`，显示 “Current version 0.3.2”“Last updated 4 hours ago”“Updates 5 releases”“Downloads 4”“Compatible with Obsidian 1.7.2+”“Platforms Desktop only”“License MIT”“Health Excellent / Review Satisfactory”，且页面直接渲染仓库 `README.md` 正文（其中仍写着 “not listed in Obsidian's Community Plugins directory yet”）。`[亲自验证]`（抓取时 UTC 约 06:57，与 0.3.2 发布时间 03:02:04Z 一致）
- 条目 `description` 被目录追加 “ - This plugin has not been manually reviewed by Obsidian staff.”；该后缀出现于 9,423 个条目，属目录镜像行为，无需改 manifest/README。`[亲自验证]`
- 本地 `README.md:71,106`（`origin/main` 同）与 `README.zh-CN.md:71,106` 仍写 “not listed yet / 尚未上架”，R6 计划未包含纠正。若原样合入，会在公开目录页继续展示与官方目录自相矛盾的声明，也违反计划“不虚构…发布状态”约束。`[源码确认]` → **必须在 R6 修正**，否则明显优先级高于其余文档润色。
- 桌面 Obsidian 内“设置 → 第三方插件 → 浏览”当前能否搜索/安装未实测；`obsidian-releases/README.md:19-25` 说明 Obsidian 读取 `community-plugins.json`、从仓库拉取 `manifest.json` 与 `README.md`，并按 manifest 版本找同 tag release。故“已列入目录”已验证，“应用内立即可装”为 `[推测]`；合入前用隔离测试库实测，但也不要反向写成“尚未被接受/不可安装”。

## 1 官方要求 → R6 文件对照

| # | 官方要求（短引）与来源 | R6 文件/归属 | 结论与必须动作 |
|---|---|---|---|
| 1 | “A `README.md` that describes the purpose of the plugin, and how to use it… relative links and images … automatically rewritten” (`Submit your plugin.md:23`；listing 拉取 repo `README.md`，`obsidian-releases/README.md:21`) | `README.md` / `README.zh-CN.md` | 已满足；R6 扩充安装/自检/排障直接增强“how to use”。保留根 `README.md` 与相对链接 |
| 2 | “Prefer English names and use Basic Latin characters only” (`Manifest.md:41`，仅 `name`)；官方文档未检出 README 必须英文的条款 | 根 `README.md`、`README.zh-CN.md`、`CONTRIBUTING.md`、模板 | README/贡献文档英文属项目选择；目录拉取 `README.md`，保持其英文合理，但**不能声称 Obsidian 规定 README 必须英文** `[文档描述]`（`en/` 全量检索的否定结果） |
| 3 | “An account is required for full access.” 须 “clearly indicated in your README” 才允许 (`Developer policies.md:32-35`) | README Requirements / Quick start / Privacy；R6 新增 Agent 登录方式 | ⚠️ **尚未明确披露**：`README.md:66` 仅 “An agent signed in to T3 Code”、`:110` “sign in”。R6 需在 Privacy & security（Requirements 同步）明写账号要求，见 §2 |
| 4 | “Payment is required for full access.” (`Developer policies.md:34`)；目录 FAQ：“Optional payment: … rely on a third-party service that requires payment” (`Frequently asked questions.md:52,57`) | README 澄清；目录 listing payment type → BL-032/用户 | 插件 MIT 免费；Agent Provider 可能收费。README 可注明“插件免费；第三方 Agent 服务可能需付费订阅/API 额度”。listing 的 payment 分类需在 community.obsidian.md 核对（可能应选 Optional payment），不属 R6 文件 |
| 5 | “Network use. Clearly explain which remote services are used and why they're needed.” (`Developer policies.md:36`) | `README.md:192` / `README.zh-CN.md:192` | 已满足：列回环地址、已配置 T3 Code origin、Provider 转发、仅点击时打开 `app.t3.codes`；源码外部 URL 仅 `src/ui/ObsidianT3CodeView.ts:1856,1860` `[源码确认]`。R6 保留；T3 Code 下载/安装 URL 是用户自行执行的前置步骤，写入安装段，不是插件网络访问 |
| 6 | “Accessing files outside of Obsidian vaults. Clearly explain why this is needed.” (`Developer policies.md:37`) | `README.md:193` / `README.zh-CN.md:193` | 已满足且与源码相符（`server-runtime.json`、CLI 启动器、`taskkill.exe`、realpath；Skills 写入 `<workspace>/.agents/skills/<id>/SKILL.md`，见 `src/skills/install.ts`、`src/t3/{discovery,auth,cli}.ts`、`src/t3/vault-guard.ts`）。R6 保留并补 Skills 写入的“为什么”，可把 “No other files…” 改为 “Beyond the paths above…” |
| 7 | 禁止：混淆代码、动态/静态广告、客户端遥测；服务端遥测须隐私政策 (`Developer policies.md:21-40`) | README 声明；无源码改动 | 不适用/已满足：`README.md:194` 声明无遥测、无广告、无自更新；MIT 开源，无需隐私政策链接 |
| 8 | 禁止 “Install or update themselves or their dependencies.” (`Developer policies.md:27`) | README 安装说明；`scripts/deploy-obsidian.ps1` | 已满足（R6 不改运行时）。新增 T3 Code/CLI/Node/`t3 update` 文案须写成用户自行执行的命令，并明示插件不安装/不更新 T3 Code、Agent、Node 或自身 |
| 9 | “Include a `LICENSE` file and clearly indicate the license…”；“Comply with the original licenses… attribution in the README if required”；“Respect Obsidian's trademark policy. Don't use the "Obsidian" trademark in a way that could confuse users…” (`Developer policies.md:46-48`；`Submit your plugin.md:24`) | `LICENSE`、README License 段、`CONTRIBUTING.md` 标题 | 已满足：`LICENSE:1-3` MIT、GitHub 识别 `license=MIT`、`README.md:12,236-238` 与 `README.zh-CN.md:12,236-238`。R6 保留 License 段/徽章；本轮无上游代码复制，无需新增归属。`CONTRIBUTING.md:1` 旧名 “Obsidian T3 Code” 建议改为 “T3-Codian”，避免第一方混淆；描述性 “Obsidian”（`README.md:7`）可接受 |
| 10 | `fundingUrl` 仅用于资助，无则移除 (`Submission requirements for plugins.md:11-15`)；`minAppVersion` 适当 (`:17-20`)；描述 ≤250 字符、`.` 结尾、无 emoji (`:22-40`)；Node/Electron API 须 `isDesktopOnly: true` (`:42-46`)；命令 ID 不含插件 ID (`:54-57`)；清除样例代码 (`:59-62`) | `manifest.json`、`src/**`（R6 不改） | 已满足：`manifest.json:1-10` 无 `fundingUrl`、版本 0.3.2、minAppVersion 1.7.2、描述合规、`isDesktopOnly: true`、id `t-three-codian`；其余由 09/07 覆盖。R6 不触碰；后续 manifest 调整归 BL-032/09 |
| 11 | “Versions supported only in the format `x.y.z`”“Tag version … must match the version in your `manifest.json`”“Upload … `main.js`, `manifest.json`, `styles.css`” (`Submit your plugin.md:40-47,59`)；“Obsidian will look for your GitHub releases tagged identically to the version inside your `manifest.json`” (`obsidian-releases/README.md:24-25`)；`version` 为 `x.y.z` (`Manifest.md:17`) | `manifest.json`/`package.json`/`versions.json`/`CHANGELOG.md`/release → R6 不发布；下一版归 BL-032 | 当前一致：release `0.3.2`（2026-12-20T03:02:04Z，非 draft/pre）含 `main.js`、`manifest.json`、`styles.css`，与 `manifest.json:4`、`package.json:3` 一致；`versions.json` 0.3.0–0.3.2→1.7.2 `[亲自验证]`。R6 仅写 `CHANGELOG.md` `[Unreleased]`，不得改版本、打 tag 或写“已发布”口吻 |
| 12 | 扫描器取 `package.json` 首个 `build`/`build:plugin`/`compile`；忽略 `scripts`、`docs`、`tests`、`*.mjs` 等 (`Frequently asked questions.md:70,76-83`)；“Warnings don't block your submission, but we recommend addressing them” (`Manage your plugin or theme.md:25`)；每次 release 后扫描 manifest/release assets/source/build (`:21`) | R6 的 docs/tests/scripts/CHANGELOG/.github | 无冲突：R6 不改构建命令、`manifest.json`、`package.json`、`main.js`。`lint:obsidian` 的 1 个 warning（`prefer-setting-definitions`）仍为 warning，修复属 09 B-O1，非 R6 |
| 13 | `actions/attest@v4` 与 `--draft` 发布：“recommended when you submit a plugin to the community directory” (`Release your plugin with GitHub Actions.md:36-56`) | `.github/workflows/release.yml` → 不属 R6（BL-032/07 #3） | 推荐非强制；R6 不改 release.yml，07 报告已记录加固项 |
| 14 | SECURITY.md、CONTRIBUTING、issue/PR 模板：在 `obsidian-developer-docs@22f4ae4` 与 `obsidian-releases@7a069d04` 中**未检索到任何要求** | `SECURITY.md`、`CONTRIBUTING.md`、`.github/**` → BL-005（R6 实施） | 属仓库治理/项目选择。SECURITY.md 不可声称 GitHub 私密漏洞报告已启用：`gh api repos/sido-meet/T3-Codian/private-vulnerability-reporting` → `{"enabled":false}` `[亲自验证]`。措辞见 §2 |

## 2 README / SECURITY 必须采用的措辞

README（英中同步；根 `README.md` 保持英文默认）：
- 替换 `README.md:71` / `README.zh-CN.md:71` 与 `:104-106` 的 “Community Plugins” 小节：
  - EN: “T3-Codian is listed in the Obsidian Community directory as **`t-three-codian`**. Install it from **Settings → Community plugins → Browse**, or use BRAT / manual installation below.”
  - ZH: “T3-Codian 已列入 Obsidian 社区目录（插件 ID **`t-three-codian`**）。可在 **设置 → 第三方插件 → 浏览** 中安装，或使用下方 BRAT / 手动安装。”
  - 上述 Browse 文案以隔离测试库实测为前提：合并前实测 Browse 搜索/安装；若应用内尚不可见，中英均改为“已列入社区目录（见 `https://community.obsidian.md/plugins/t-three-codian`）”并暂不写 Browse 步骤。
- 在 **Privacy & security / 隐私与安全** 顶部（Requirements 同步一句）加入：
  - EN: “**Account required.** Full functionality requires T3 Code and a signed-in AI agent provider account (for example OpenAI/Codex or Anthropic/Claude). T3-Codian itself has no account system; agent providers may charge for usage under their own terms. T3-Codian is free and open source (MIT).”
  - ZH: “**需要账号。** 完整功能需要本机 T3 Code 与已登录的 AI Agent Provider 账号（如 OpenAI/Codex 或 Anthropic/Claude）。T3-Codian 自身没有账号系统；Agent Provider 可能按其条款另行收费。本插件免费且以 MIT 开源。”
  - 用“可能收费”而非断言所有用户必须付费；仅当第三方 Agent 服务收费才触发 “Payment” 披露。
- 调整 `README.md:193` / `README.zh-CN.md:193` 的 Skills 句，补原因并去绝对化：
  - EN: “…writes `SKILL.md` files at `<workspace>/.agents/skills/<skill-id>/SKILL.md` so T3 Code can load them as agent skills; if the bound local workspace is outside the vault, those files are read/written outside the vault. Beyond the paths listed above, the plugin reads or writes no other files outside the vault.”
- 安装段新增 T3 Code 获取、登录、自检命令时加一句：
  - EN: “T3-Codian does not install, bundle, or update T3 Code, AI agents, or Node.js; run these commands yourself.”（`t3 update` 等明确归于 T3 Code CLI。）
- 保留 `README.md:192`（Network access）、`:194`（No telemetry）、`:236-238` 及 zh 对应 License 段，全部用仓库相对链接；不要出现“官方/受 Obsidian 认可”措辞，不要保留“尚未上架”。

SECURITY.md（无官方格式要求；按 BL-005 与下列事实约束）：
- 必须包含（或等价）：“GitHub private vulnerability reporting is **not** enabled for this repository. Report vulnerabilities privately by contacting the maintainer [@sido-meet](https://github.com/sido-meet). Do not include exploit details, real vault contents, tokens, pairing codes, or other secrets in public issues or pull requests.”
- 支持版本：仅最新版本（当前 0.3.2）；范围：本仓库插件代码；T3 Code Server/CLI 漏洞归上游 `https://github.com/pingdotgg/t3code`；如提 Obsidian 平台问题可指 `https://help.obsidian.md/Help+and+support#Report+a+security+issue`（`Developer policies.md:67` 同源链接）。不得编造邮箱、SLA、赏金或 GitHub Advisory 入口。
- 可写善意研究说明，但不承诺无法保证的条款；不得把私密通道写成 GitHub 功能。

## 3 关键结论

- **最高优先级**：官方 `community-plugins.json`（`6262d93b10`，2026-12-20T04:21:38Z）与 `community.obsidian.md/plugins/t-three-codian` 已列出 T3-Codian（0.3.2、MIT、Health Excellent / Review Satisfactory）；README 中英“尚未上架”已是公开错误，R6 必须先纠正，不能原样发布。`[亲自验证]`
- **政策硬要求很窄**：README 必须说明用途与用法；账号/付费/网络/库外文件等仅在适用时须在 README 明确披露；必须有 LICENSE 并明确标注；版本 `x.y.z`、tag 与 manifest 一致、release 含三资产。`[文档描述]`
- **R6 对照**：网络访问、库外文件、无遥测、LICENSE、版本/tag/资产均满足；主要缺口是 (a) “尚未上架”过期，(b) “需要账号”未明确披露，(c) Skills 写入与安装文案的“为什么/不由插件安装更新”需一句强化。`[源码确认]`
- **无官方要求项**：README 英文、SECURITY.md、CONTRIBUTING、issue/PR 模板均无 Obsidian 成文要求；SECURITY.md 必须如实写明 GitHub 私密漏洞报告未启用（`{"enabled":false}`）。`[文档描述][亲自验证]`
- **归属**：listing payment 分类/元数据与发布工作流加固（draft、`actions/attest`）归 BL-032 / 07 报告；`lint:obsidian` warning 与 manifest 细节归 09；R6 只需守住文档/模板/测试范围。`[源码确认]`

## 4 建议 BACKLOG 任务（7 项 1–5 分；Priority = U×I×E×F / (D+M+R)）

| ID | 任务 | U | I | E | F | D | M | R | Priority | 一句话理由 |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| P1（修正 BL-003 / R6 必做） | README 中英纠正“尚未上架”，补 Community Plugins 安装入口并在隔离库实测 | 5 | 4 | 5 | 5 | 1 | 1 | 1 | **166.7** | 目录已于 04:21Z 加入且 listing 直接镜像 README，当前文字与官方目录冲突，属公开事实错误 |
| P2（并入 R6 BL-003） | README/zh 披露补齐：账号/Provider 费用、Skills 写入的“为什么”、去绝对化；保留网络/库外/无遥测/许可 | 4 | 4 | 5 | 5 | 1 | 1 | 1 | **133.3** | 直接补齐 “Account required” 政策披露缺口，降低目录审核追问 |
| P3（并入 BL-032） | 登录 community.obsidian.md 核对 listing 元数据：payment type（可能应 Optional payment）、分类、截图/长描述、归属与扫描结果 | 3 | 3 | 4 | 4 | 1 | 1 | 1 | **48.0** | 目录已上线；FAQ 对依赖第三方付费服务建议 Optional payment，且属用户拥有的 listing 管理 |
| P4（并入 BL-032 / 07 #2-#3） | 发布工作流与元数据一致性加固：tag=manifest、CHANGELOG 小节、draft release、`actions/attest@v4` | 4 | 5 | 5 | 5 | 2 | 1 | 2 | **100.0** | 官方指南推荐 attestation 与 draft；目录每次 release 自动扫描资产，当前 0.3.2 元数据已一致 |

- SECURITY.md、CONTRIBUTING、issue/PR 模板不新增项：无官方要求，按 R6/BL-005 执行；唯一硬约束是 SECURITY.md 如实写明私密报告未启用、无虚构联系方式。

## 5 未验证问题（需后续核实）

1. 桌面 Obsidian 的“社区插件 → 浏览”是否已能搜索并安装 T3-Codian（静态 HTML 不含安装按钮/分类；需隔离测试库实测，状态字段 `[推测]`）。
2. listing 的 payment type、分类、截图与完整扫描明细需登录 community.obsidian.md 才能查看；公开页只显示 Health Excellent / Review Satisfactory，未核对各项 Error/Warning。
3. README 合并后到目录页/镜像的传播延迟（当前页面约 4 小时前更新；通常随镜像周期刷新，需合并后观察一次）。
4. 该条目提交/认领归属与是否仍有“人工复核”步骤；`not been manually reviewed` 后缀不等于未列入目录，但人工审核状态未验证。
5. 未发现 README 必须英文的成文要求；若将来目录审核提出语言要求，属个案审核裁量而非公开政策，需以实际反馈为准。
