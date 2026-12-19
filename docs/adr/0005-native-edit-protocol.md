# ADR-0005: Obsidian 原生编辑提案、Diff 审批与撤销边界

## 状态
**Accepted**

## 日期
2026-12-18

## 背景

“插入回复到光标处”只能处理纯文本输出，无法安全表达以下知识工作：

- 替换当前选区；
- 在 heading 或 block 后插入内容；
- 补全 section；
- 创建新笔记；
- 更新 Properties；
- 一次审阅多个文件的修改。

Agent 还能通过 shell 直接写文件，这绕过了设计中的 Diff 审批。插件无法阻止 T3 工作区工具本身，但可以建立一条默认的、可审计的插件内编辑路径，并要求 Skill 使用它。

## 决策

### 1. 结构化提案

Agent 通过 `t3c-edit` fenced JSON 提出修改，插件解析为 `NoteEditProposal`：

```json
{
  "kind": "insert-section",
  "path": "Notes/A.md",
  "anchor": { "type": "heading", "value": "Method" },
  "after": "New content",
  "reason": "为什么修改",
  "risk": "low"
}
```

`create-note` 可选带 `linkFrom`：审批通过并成功创建笔记后，在当前 Vault 内已有的 `linkFrom` 笔记末尾追加指向新笔记的 `[[wikilink]]`。补链前同样校验来源笔记的 revision；来源在准备后发生变化时中止，不覆盖用户修改。

首批支持：

- `replace-selection`
- `insert-section`
- `complete-section`
- `create-note`
- `update-properties`

多个提案可在一个回复中出现，逐个生成 Diff 并逐个审批，从而覆盖跨笔记批量的最小闭环。

### 2. 生成后先准备，不立即写入

`prepareEditProposal` 负责：

- 校验目标位于当前 Vault 内，解析符号链接/junction；
- 读取当前文件内容与 revision；
- 对 section/block 定位真实范围；
- 生成行级 Diff；
- 对 Properties 只展示 key/value 变化。

### 3. 应用前二次校验

- 正文修改必须匹配 prepare 时的内容 hash，否则中止并要求重新生成。
- `replace-selection` 还要求当前编辑器、路径和选区内容完全一致。
- `create-note` 遇到同名文件时拒绝覆盖。
- `create-note` 的 `linkFrom` 来源笔记也必须匹配 prepare 时的 revision；创建成功但补链失败会明确返回“已创建但补链失败”，不伪装成完整成功。
- Properties 通过 `app.fileManager.processFrontMatter` 更新，不手写 YAML。
- 正文整文件写入使用 `Vault.process`；编辑器选区写入使用 `Editor.replaceRange`。
- 所有路径写入前再次调用 `VaultSafetyGuard.assertInsideVault`。

### 4. 审批与审计

- 每个提案独立显示 Diff、风险和原因。
- 接受后才写入；拒绝不产生文件变化。
- 审计记录 proposal id、路径、操作、时间、结果和是否可撤销，不记录正文或密钥。
- 接受选区替换时明确提示 Ctrl+Z；整文件写入不宣称进入编辑器 undo 栈，提示检查文件版本历史。
- 审计/会话产出记录失败不会把已经成功的文件写入伪装成失败。

### 5. 行尾与 Markdown 完整性

- section/heading/block 范围计算保留 CRLF、LF、CR。
- 插入点保留 frontmatter、相邻 heading、block id 和尾部换行风格。
- 不支持“删除整个文件”“无审批批量重构”等高风险操作。

## 后果与边界

- 这是**插件内编辑**的安全路径，不是对 shell 的沙箱。Agent 仍可能通过 T3 工具直接写文件；因此 Vault 权限披露与审批仍然必要。
- `replace-selection` 可进入 Obsidian 原生 undo；`Vault.process` 的整文件修改不保证编辑器 undo，需依赖文件历史/备份。
- 只有在 `create-note` 明确携带 `linkFrom` 且用户批准时才追加 `[[wikilink]]`；不做自动合并，也不在未审批时改写来源笔记。
- `t3c-edit` 是否能被 Agent 正确生成取决于 Skill/用户指令；插件只负责解析和安全应用，不猜测自然语言中的意图。

## 相关实现

- `src/editing/proposals.ts`
- `src/editing/apply.ts`
- `src/ui/edit-review-modal.ts`
- `src/ui/edit-audit-modal.ts`
- `skills/*/SKILL.md`

## 相关 Issue

#54、#62、#63
