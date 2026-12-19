# ADR-0008: Obsidian 知识工作 Skills 的打包与安装边界

## 状态
**Accepted**

## 日期
2026-12-18

## 背景

Issue #63 需要可复用的 Obsidian 知识工作流，而不是把所有行为塞进一个超长 prompt。同时，ADR-0001 与 PRD 决策 4 禁止插件自建 Skills/MCP 管理后台。

因此需要区分：

- 插件负责提供 Obsidian 领域 Skill 内容、选择入口和上下文；
- T3 Code/provider 负责实际发现、加载与执行 Skill。

## 决策

### 1. Skills 作为独立源文件

首期提供：

- `skills/literature-review/SKILL.md`
- `skills/project-resume/SKILL.md`
- `skills/knowledge-audit/SKILL.md`

`scripts/sync-skills.mjs` 在构建时把内容生成到 `src/skills/skill-content.generated.ts`，保证社区插件发行时无需额外下载资源。

### 2. 安装必须由用户确认

插件不静默写入用户目录。用户在 Skills 弹层点击安装后：

1. 显示目标路径；
2. 通过 Obsidian `Modal`（`confirmWithModal`）确认；
3. 只写入 `<workspace>/.agents/skills/<id>/SKILL.md`；
4. 只覆盖内置同名 Skill；
5. 不修改笔记、Vault 配置或全局配置。

### 3. 不做安装器/市场

不实现 Skill 启停、版本管理、远程安装、评分或市场。发现与执行仍由 T3/provider 完成；插件只做内容打包、选择 prompt、Context Pack 与审批衔接。

### 4. Provider 兼容性

`.agents/skills` 是 T3 支持的 provider 项目级 Skill 发现路径之一，但不同 provider 的扫描时机不同。安装后建议新建会话，让 provider 重新扫描 workspace。

## 后果

- 用户未安装 Skill 时，仍然可以从插件弹层把工作流 prompt 放入输入框；但 provider 不会自动获得完整的 `SKILL.md` 说明。
- 安装只对当前 T3 workspace 生效，不是全局生效。
- 插件不能保证所有 provider 都支持相同 Skills 格式；Capabilities 面板应显示服务端实际暴露情况。
- Skill 产出若写文件，必须使用 ADR-0005 的 Diff 审批，不直接静默写入。

## 相关 Issue

#57、#62、#63
