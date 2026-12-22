# Compact composer Implementation Plan

> **For agentic workers:** Use executing-plans to implement this plan task-by-task.

**Goal:** 输入框只保留一个权限入口、无刻度渐变半圆和可取消的文件引用。
**Architecture:** 复用现有 Context Pack 与权限检查。界面预览和发送共用引用、选区与固定状态。
**Tech Stack:** TypeScript, Obsidian, Vitest, agent-browser.
**Spec:** 2026-12-22 用户确认的输入框原型，见 docs/PRD.md 的精简输入框。

- [x] 在 tests/sidebar-view.test.ts 和 tests/input.test.ts 验证默认路径、关闭、选区移除、固定、半圆及权限唯一性，先确认旧行为失败。
- [x] 调整 src/settings.ts 和 src/ui/ObsidianT3CodeView.ts，默认仅发相对路径，手动引用保留定位，选区只发选中文字。旧设置保留。
- [x] 在视图和 styles.css 实现 26×16 渐变半圆、菜单与选区控件，将高级面板移入用量详情，保留异常提示。
- [x] 运行所有测试、类型检查、lint、构建和独立审查。隔离库实测两种主题、切换文件、选区和用量，更新 docs/STATUS.md。
