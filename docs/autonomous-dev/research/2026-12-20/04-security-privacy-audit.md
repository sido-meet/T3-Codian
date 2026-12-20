# 04 — 安全与隐私审计（只读审查，第 1 轮，2026-12-20）

> 基线：`origin/main` @ `510c56c`（0.3.2），分支 `feat/autonomous-dev`。本轮**只做静态源码审查**：未运行测试/构建，未修改任何源码/测试/配置，未读写真实 Vault。
> 证据等级：**V** = 本轮亲自核验（命令/文件读取/仓库清点）；**S** = 源码确认（file:line）；**D** = 文档描述；**T** = 推断。本报告结论除特别标注外均为 **S**。

## 1. 范围与方法

- 审查文件（V，共 18 个核心文件 + 依赖的 `settings.ts`/`connection.ts`/`protocol-v2.ts`/`store.ts`/`session-snapshot.ts`/`knowledge-sessions.ts`/`confirm-modal.ts`/`edit-review-modal.ts`/`edit-audit-modal.ts`/`history-replies.ts`/`note-attachments.ts`）：
  `src/t3/{vault-guard,discovery,auth,rpc,rpc-backend,cli-backend,workspace}.ts`、`src/editing/{apply,proposals}.ts`、`src/context/{context-pack,obsidian-index,retrieval}.ts`、`src/ui/markdown.ts`、`src/skills/install.ts`、`src/settings-tab.ts`、`src/main.ts`、`src/ui/ObsidianT3CodeView.ts`（4982 行，重点读取上下文/发送/权限/审批/编辑/渲染路径）。
- 方法：逐路径追踪不可信输入（Vault 笔记、模型输出/`t3c-edit` 提案、服务端 RPC/HTTP 响应、本地文件系统）到落盘、DOM、网络与子进程；核对 ADR-0004/0005/0006 与 `AGENTS.md` 安全边界；穷举 `fetch`/`WebSocket`/`spawn`/`window.open`/`innerHTML` 等危险面（V：`grep -rn`）。
- 结论摘要：未发现可远程直接利用的 Critical 漏洞；权限门卫默认值与核心边界（回环/符号链接/信封/审批卡/卸载）整体实现扎实。主要缺口集中在「模型回复原样写入笔记」「审批卡风险/命令的启发式推断」「非重叠工作区附带 Vault 内容时的披露」与若干 TOCTOU/脱敏/清理的纵深细节。

## 2. 风险清单（按严重度降序；均含可利用条件与影响）

| # | 严重度 | 问题 | 可利用条件与影响 | 证据 |
| --- | --- | --- | --- | --- |
| R1 | Medium | 「插入整条回复到光标处」与「历史回复插入」把不可信模型输出**原样**写入真实笔记，绕过 `markdown.ts` 的全部净化（`![[embed]]`、远程图片、`dataviewjs`/插件代码围栏、原始 HTML、危险链接均未处理） | 用户点击一次「插入」即可；注入的 Vault 内容诱导模型输出恶意 Markdown，随后在阅读视图/同步/导出时触发远程像素、内嵌笔记泄露、插件后处理器执行或持久化 prompt injection | S：`ObsidianT3CodeView.ts:1178`、`:4766-4772`；`markdown.ts:168-220` 仅用于侧栏渲染 |
| R2 | Medium | 审批卡展示的**命令**在服务端未直接给 `request.command` 时来自邻近 `command_execution` turn item 的启发式关联（按 `providerTurnId`/`nodeId` 取最后 ordinal，或无匹配时取唯一活跃命令）；**风险等级**由命令字符串正则推断；编辑提案的 `risk` 直接采信 Agent 自报值 | 若某 provider 在一轮内产生多条命令或字段缺失，卡片可能展示与真实待批操作不同的命令；`rm -rf` 等破坏性 shell 命令通常判为 medium 而非 high，Agent 可把高风险编辑标为 low（卡片仍显示完整 Diff/命令文本，实际执行仍以服务端请求为准） | S：`protocol-v2.ts:596-616,619-686`；`ObsidianT3CodeView.ts:4308-4323`；`proposals.ts:92`；`edit-review-modal.ts:56-60` |
| R3 | Medium（设计取舍） | Vault 访问风险披露与「仅允许 approval-required」锁定**只按工作区重叠判定**。项目目录与 Vault 不重叠时，`allowVaultNonApproval` 默认即可选择 `auto`/`full-access`；此时用户仍可通过 `@`/当前笔记把不可信 Vault 正文送进模型，shell 工具可越过工作区根目录改写 Vault 且无逐项审批与重叠披露 | 需用户在非重叠项目下选择非审批权限并附带 Vault 内容；影响是 prompt injection → 无 Diff 审批的 Vault 改写（ADR-0004/0005 已声明「上下文注入不是工作区访问控制」，但 UI 仅在重叠时提示） | S：`ObsidianT3CodeView.ts:4214-4229,4384-4403`；`backend-manager.ts:281-285,410-417`；`vault-guard.ts:64-76` |
| R4 | Low-Medium | `apply.ts` 的 `assertVaultTarget` 与随后的 `vault.create`/`vault.process`/`ensureVaultFolder`/`processFrontMatter` 之间存在 TOCTOU：检查后若目录被本地并发替换为 junction/符号链接，写入会跟随；与 `skills/install.ts` 的 lstat+realpath+临时文件+rename 方案相比防护较弱 | 需本地攻击者（同用户进程）在毫秒级窗口替换 Vault 内目录；影响为越界写/覆盖任意 `.md`。`create-note` 仍受「同名存在则拒绝」与 revision hash 二次校验约束 | S：`apply.ts:27-33,62,119,152-157,170-173,202-221`；对比 `install.ts:11-44,77-93` |
| R5 | Low | `sanitizePath` 仅拒绝绝对路径与 `..` 段，未规范化反斜杠、未拒绝 Windows 盘符相对路径/ADS 冒号/控制字符（如 `C:x.md`、`a.md:stream`、含 `\r`）；依赖下游 `assertInsideVault` 与 Obsidian Vault API 兜底 | Agent 产出畸形路径时，`vault.getAbstractFileByPath`/`create` 可能解析出非预期相对路径；因 `assertVaultTarget` 使用 `resolve(basePath, path)` + realpath 校验，越界仍会被拦截，主要是健壮性与跨平台一致性缺口 | S：`proposals.ts:47-53`；`apply.ts:27-33`；`vault-guard.ts:51-62` |
| R6 | Low | 上下文信封 nonce 在 `crypto.randomUUID` 不可用时退化为 `Math.random`+时间；信封 `trust` 字段只是元数据，不构成认证 | Electron 渲染进程通常有 `randomUUID`；即便退化，ADR-0004 明确 nonce 只降低注入成功率而非密码学边界；模型仍可能服从 Vault 内指令（设计取舍） | S：`context-pack.ts:207-213,243-254`；D：ADR-0004 §4 |
| R7 | Low | 脱敏正则只覆盖带键名/Bearer/DPoP 前缀的凭据，可能漏掉裸 JWT/不透明 token 片段；`defaultRunCli` 把完整 `process.env` 传给 `t3` 子进程且 `process.env` 覆盖启动器的 `T3CODE_HOME`/`T3CODE_CLI_PATH` | 需要服务端错误文本或本地日志回显裸 token，或父进程环境被污染；token 仅内存、30 分钟 TTL 且 `redactSensitiveText` 用于主要错误路径（`rpc-backend.ts:991`、`auth.ts:242`），实际泄露面有限 | S：`rpc.ts:9-15`；`auth.ts:73-87`；`settings-tab.ts:77,113` |
| R8 | Low | 持久化数据（`data.json`）明文保存各 tab 草稿 `draft`、`vaultPath::project` 键（含本地绝对路径）、知识会话标题/路径与编辑审计路径；提示词中的敏感内容会随快照落盘 | 仅本机插件配置目录可读；不写入 Vault、不包含 token/配对码。属本地数据残留而非远程泄露 | S：`main.ts:55-62,136-146`；`session-snapshot.ts:55-59,125-162`；`ObsidianT3CodeView.ts:2829-2856` |
| R9 | Low | 卸载/清理缺口：视图 `onClose` 未清除 `contextRefreshTimer`（回调有 `visible` 保护，不会重建，但残留一次定时器）；插件 `onunload` 仅设 `unloaded=true`，未主动 `dispose()` 视图/后端/撤销 CLI 会话，完全依赖 Obsidian 触发视图 `onClose` | 插件重载时若视图未触发 `onClose`，30 分钟短期 CLI 会话不会被 `auth session revoke` 提前撤销；无数据丢失 | S：`ObsidianT3CodeView.ts:3420-3425,479-498`；`main.ts:187-190` |
| R10 | Low | `connection.ts` 的 `T3Connection` 为旧配对实现（发往 `/api/auth/websocket-ticket` 而非 `/rpc`，无重试/吊销），当前 `src` 无引用但仍在编译产物内 | 死代码漂移，若未来被误用会绕过现行回环/吊销策略；不影响现行为 | V/S：`grep` 仅 `connection.ts:20` 定义；`connection.ts:83-93` |
| R11 | Low | 编辑提案 `id` 由模型提供，`EditReviewModal` 以 `proposal.id` 做 applied/rejected 去重；重复 id 时第二张卡点击「接受」会静默无动作，审计记录也冲突 | 仅模型输出异常/恶意时触发；影响是某条提案无法通过 UI 写入（fail-closed，非绕过） | S：`proposals.ts:94`；`edit-review-modal.ts:130-139`；`ObsidianT3CodeView.ts:4801,4817` |
| R12 | Low（设计） | `allowVaultNonApproval` 高风险开关仅一个 toggle + 文案，无二次确认；默认关闭并在重叠时锁定 `approval-required` | 需用户主动打开并保存；开启后侧栏有常驻高风险说明。可接受但可加二次确认降低误触 | S：`settings-tab.ts:48-51`；`settings.ts:35`；`ObsidianT3CodeView.ts:2714-2716` |
| R13 | Low | 审批卡命令/详情字段无长度上限（`str()` 不限），超大命令串会原样进入 DOM 文本与 `data-sig` 签名 | 需损坏/恶意本地服务返回超长字段；仅造成渲染卡顿，无脚本执行（全部走 `text:`） | S：`protocol-v2.ts:531-580`；`ObsidianT3CodeView.ts:4289-4323` |

说明：`markdown.ts` 净化对原始 HTML（转义 `<`）、内联/引用/多行图片、`![[embed]]`、危险协议、`dataviewjs`/`templater` 等代码围栏、40k 字符降级、`hardenRenderedMarkdown` 兜底均已覆盖（S：`markdown.ts:16-253`、`tests/markdown.test.ts`）；但「内联代码 span 原样保留」+ `MarkdownRenderer.render` 会触发已安装社区插件的 postprocessor（如 Dataview 内联 JS `` `$=` ``）属**未验证**残余面，见 §5。

## 3. 已做得好的控制

1. **路径与符号链接边界**：`VaultSafetyGuard.normalizePath` 逐级 realpath 处理不存在段，`assertInsideVault` 用 `relative` 校验并拒绝越界，覆盖 Windows junction（S：`vault-guard.ts:21-62`）；`skills/install.ts` 逐级 lstat+realpath+拒绝符号链接，再用临时文件 `wx` + `rename` 覆盖（S：`install.ts:11-44,77-93`）。
2. **权限门卫 fail-closed**：默认 `allowVaultNonApproval=false`；重叠工作区的新会话/存量会话/切权限均强制 `approval-required`（S：`settings.ts:35`、`vault-guard.ts:64-76`、`backend-manager.ts:281-285,410-417`），且 `runtimeMode` 未知时也拒绝发送；服务端项目根指向 Vault 但配置目录不符时抛 `VaultSecurityError` 断开（S：`backend-manager.ts:155-169`）。
3. **网络面收敛**：仅允许 `http/https` 回环（`127.0.0.1`/`localhost`/`[::1]`），无凭据、无路径/查询/片段；`credentials:'omit'` + `redirect:'error'`；RPC 与 CLI 均无遥测，唯一外链 `https://app.t3.codes` 为固定常量的用户点击跳转（S：`discovery.ts:33-48`、`auth.ts:155-161`、`connection.ts:3-11`、`ObsidianT3CodeView.ts:1832-1839,2743-2746`）。
4. **凭据处理**：token/配对码仅存内存，不写 `data.json`/Vault/localStorage；配对码输入为 password 且使用后清空；CLI 调用严格解析 14 行 `.cmd` 启动器并以 `shell:false` 执行（S：`auth.ts:125-329`、`discovery.ts:119-195`、`settings-tab.ts:82-118`）；`redactSensitiveText` 覆盖 Bearer/DPoP/键名/XML 转义形式，并用于主要错误与 UI 路径（S：`rpc.ts:9-15`）。
5. **不可信内容信封**：JSON 序列化 + 随机 nonce 防闭合伪造；UI 仅渲染用户 prompt，上下文以折叠摘要呈现；预算按 code point 计，omitted 阻断发送，预览与 payload 同源（S：`context-pack.ts:156-303`、`ObsidianT3CodeView.ts:4100-4106,4900-4923`）。
6. **编辑审批与 revision**：`t3c-edit` 严格字段/路径/属性白名单（最多 8 条）；prepare/apply 二次校验内容 hash 与选区一致；`create-note` 拒绝覆盖、`linkFrom` 二次 hash 校验并失败回滚；超 240 行 Diff 须展开才能接受；审计不存正文/密钥（S：`proposals.ts:35-145`、`apply.ts:57-200`、`edit-review-modal.ts:73-120`、`main.ts:26-44,130-133`）。
7. **DOM 与 Markdown 净化**：AI 输出统一经 `sanitizeUntrustedMarkdown` → 离屏 `MarkdownRenderer.render` → `hardenRenderedMarkdown`（删危险标签/内联事件、链接协议白名单、加 `noopener noreferrer`）再挂载；用户消息、审批卡、会话标题等全部 `text:`/`setText`，`src` 中无 `innerHTML`/`eval`（S：`markdown.ts:222-296`；V：`grep`）。
8. **审批与数据最小化**：审批卡对命令/工作区/详情做脱敏；无命令时明确提示「请在 T3 Code 中核对后再批准」；审计与输出记录失败不伪装文件写入失败；无遥测/无外部上传（S：`ObsidianT3CodeView.ts:4284-4355,4796-4836`；`main.ts` 仅 `saveData`）。

## 4. 建议 BACKLOG 任务（7 项评分，1–5；Priority = 价值×范围×证据×契合 / (开发+维护+风险)）

> 严重安全问题不受公式限制。本轮无 Critical，但 R1/R2 属安全边界类，建议优先于同分普通任务处理。

| ID | 任务 | 价值 | 范围 | 证据 | 契合 | 开发 | 维护 | 风险 | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SEC-1 | 「插入整条回复 / 历史回复」写入 Vault 前复用净化（或中性化 embed/远程图片/危险围栏/原始 HTML），并给出插入前预览/一次确认（R1） | 5 | 4 | 5 | 5 | 2 | 2 | 2 | **83.3** |
| SEC-2 | 审批卡可信度改进：标注命令是否为关联推断；危险命令/批量写入升级 high；编辑提案风险由插件规则计算并标注「Agent 自报」（R2） | 5 | 4 | 4 | 5 | 3 | 2 | 2 | **57.1** |
| SEC-3 | 扩充脱敏规则（裸 JWT/长随机串）与子进程环境最小化；CLI stderr 仅丢弃不转述（R7） | 3 | 2 | 4 | 4 | 1 | 1 | 1 | **32.0** |
| SEC-4 | 非重叠工作区 + 附带 Vault 上下文 + 非审批模式时显示一次性风险披露/可选强制审批提示（R3，需先与用户对齐设计） | 4 | 3 | 4 | 4 | 2 | 1 | 2 | **38.4** |
| SEC-5 | 编辑写入加固：`sanitizePath` 统一斜杠、拒绝盘符/冒号/控制字符；写入前对最终文件路径二次 realpath/lstat，并记录 TOCTOU 残余风险（R4/R5） | 3 | 2 | 4 | 5 | 2 | 1 | 1 | **30.0** |
| SEC-6 | 卸载与资源清理：`onClose` 清理 `contextRefreshTimer`，插件 `onunload` 主动释放后端并撤销 CLI 会话；评估移除/标注废弃 `T3Connection`（R9/R10） | 2 | 2 | 5 | 4 | 1 | 1 | 1 | **26.7** |
| SEC-7 | 在隔离测试库实测 Dataview 内联 JS/社区插件 postprocessor 对侧栏渲染的影响，按结论决定是否保留内联代码或增加插件禁用提示（§5 第 1 项） | 4 | 4 | 2 | 4 | 2 | 2 | 3 | **18.3** |

## 5. 未验证问题（需后续实测或运行门禁确认）

1. **社区插件 postprocessor**（T）：`renderSafeMarkdown` 在离屏 DOM 上调用 `MarkdownRenderer.render`，会触发已安装插件的 Markdown postprocessor；内联代码 span 原样保留（`markdown.ts:118-160`），Dataview「Enable Inline JavaScript」下的 `` `$= ...` `` 是否会在离屏 stage 上执行未实测。需在隔离测试库启用 Dataview 复现。
2. **审批命令关联实证**（T）：真实 T3 0.1.18 + 各 Provider 的 `runtime-request` 事件是否总在 `request.command` 直接给出命令，决定 R2 的实际触发概率；本轮无运行中服务验证。
3. **Windows 真实 junction/symlink 行为**：`VaultSafetyGuard` 与 `install.ts` 仅在源码层确认逻辑，未在 Windows 11 实际创建 junction 做绕过测试；`HardenRenderedMarkdown` 对 SVG/copy-code-button 的判断也仅有单测 mock，未在 Obsidian 实测。
4. **Obsidian 卸载/重载时序**：插件禁用/重载时 Obsidian 是否必然调用视图 `onClose` 从而触发 `dispose()` 与 CLI 会话撤销，需桌面实测确认。
5. **`cliInvocation` 带引号 `--title`**：Windows `.cmd` 调用路径中标题含 `"` 时的参数切分仅为静态推演，未实际执行（CLI 降级模式）。
6. **门禁状态**：本轮为只读审计，未复跑 `typecheck/lint/lint:obsidian/test:coverage/build`；`tests/markdown.test.ts` 等仅阅读源码，未执行。
