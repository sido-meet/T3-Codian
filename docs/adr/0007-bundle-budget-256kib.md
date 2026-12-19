# ADR-0007: 生产包体积门禁从 200 KiB 调整为 256 KiB

## 状态
**Accepted**

## 日期
2026-12-18

## 背景

ADR-0001 与 Issue #1 在生产构建中设置了 `main.js < 200 KiB` 的内部门槛。该门槛形成于 MVP 仅含聊天 UI、基础上下文和 Markdown 渲染的阶段。

Issue #50–#63 的实现增加了：

- 统一 Context Pack、审计来源、预算与序列化；
- Obsidian metadata/backlink 关系检索；
- 多 tab 上下文、Context Inspector；
- 结构化编辑提案、Diff、路径与 revision 校验；
- 知识与编辑审计；
- 三个独立 `SKILL.md` 及安装逻辑；
- 审批关联与能力面板。

最终复核修复后的生产构建为 **259,698 bytes**，超过旧的 204,800 bytes；即使 Terser 与 `charset: 'utf8'` 也没有足够的额外收益。PRD 的硬性体积描述是 500 KB，且这是内部性能预算，不是 Obsidian 社区目录的硬限制。

## 决策

- 将 `scripts/bundlePolicy.mjs` 的硬门槛调整为 **256 KiB（262,144 bytes）**。
- 保留 `verify-bundle` 作为构建失败门禁，不删除、不降级为警告。
- 保留 `obsidian` external、版本一致性、release tag 一致性和体积检查。
- 当前余量约 2.4 KB；任何后续增加都必须重新评估，不能静默突破。

## 备选方案

1. **保持 200 KiB 并删除功能**：不可接受，会牺牲 Context Inspector、关系检索或编辑审批。
2. **拆分为动态 chunk**：Obsidian 社区插件安装链路与 CJS 主入口的额外资源分发不稳定，收益不足以承担兼容风险。
3. **再次引入 WebView/远程 UI**：违反 ADR-0001 与 Obsidian 原生体验目标。
4. **静默提高门槛**：不可接受，必须有本 ADR 与构建测试同步。

## 后果

- 构建仍会在超限时失败。
- 256 KiB 不是无限预算；新增重型依赖前必须做体积分析。
- 后续若能把 Markdown 之外的重型逻辑进一步下沉到 T3，仍可重新收紧门槛。

## 相关实现

- `scripts/bundlePolicy.mjs`
- `scripts/verify-bundle.mjs`
- `tests/verify-bundle.test.ts`
