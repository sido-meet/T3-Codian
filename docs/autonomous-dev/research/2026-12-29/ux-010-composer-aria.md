# UX-010 — Composer combobox ARIA 语义

日期：2026-12-29

## 现象

隔离 Obsidian 1.16.2 中，插件的 composer textarea 具有以下属性：

```html
<textarea
  class="t3c-textarea"
  aria-label="消息"
  aria-autocomplete="list"
  aria-controls="t3c-mention-list"
  aria-expanded="false">
</textarea>
```

axe 4.12.1 将 `aria-expanded` 报告为 `aria-allowed-attr`。把 `role="combobox"` 直接加到 textarea 后，axe 又报告 `aria-allowed-role`，指出该 role 不适用于 textarea。

## 根因

`@` mention 联想的状态属于输入框和 listbox 之间的组合控件，但实现把组合控件的 ARIA 属性放到了 textarea 本身。textarea 应保持原生多行编辑语义，combobox 语义应由包裹它并控制 mention listbox 的容器承载。

## 修复

- `.t3c-textarea-row` 现在承载 `role="combobox"`、`aria-label="消息"`、`aria-autocomplete="list"`、`aria-controls="t3c-mention-list"` 和 `aria-expanded`。
- textarea 保留 `aria-label`、placeholder、rows 和 title，不再设置 `role`、`aria-expanded`、`aria-controls` 或 `aria-autocomplete`。
- mention 打开、过滤、选择和关闭时，`aria-expanded` 与 `aria-activedescendant` 更新到 combobox 容器。

## 验证

- 红测：`tests/sidebar-view.test.ts` 要求容器 combobox 语义，在旧实现上失败，收到 `expected null to be 'combobox'`。
- 绿测：`npm test -- tests/sidebar-view.test.ts -t "opens an inline @ mention popover" --maxWorkers=1 --minWorkers=1` 通过。
- 构建：`npm run build` 通过，`main.js` 为 283,620 B，低于 294,912 B 上限。
- 隔离 Vault bundle 与工作树 SHA-256 一致，为 `4E638980E82C36855E482F70CF98E20F6B3C8A34EB24D585B52E17203492029F`。
- 真实 DOM：重载隔离 Obsidian 后，容器 role 为 `combobox`，textarea role 为空，textarea 不再携带组合控件属性。
- axe 4.12.1：插件节点不再报告 ARIA violation。剩余插件归因项是既有 `已恢复` 标签颜色对比度问题。
- DOM 事件回归：mention 打开时容器为 `aria-expanded="true"` 并指向 `t3c-mention-opt-0`，Escape 后为 `aria-expanded="false"` 且移除活动项。

## 工具限制

agent-browser 的 `fill` 和 `type` 在本机 Windows 键盘布局下只改变了 textarea 值，没有触发插件识别 `@` 的 keydown 分支。该差异没有计入产品 issue。mention 生命周期通过真实页面中的 DOM 事件监听路径复现并验证。
