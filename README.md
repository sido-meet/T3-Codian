# T3-Codian

在 Obsidian 桌面端原生右侧栏中连接本机 **T3 Code**（RPC 实时流式优先，CLI 自动降级），支持多 Agent / 模型选择、当前笔记与选区上下文注入、`@` 双链笔记挂载、内联审批以及一键复制 / 光标安全回写。

> 仅支持 Obsidian 桌面端（Windows / macOS / Linux），不支持移动端。所有笔记读取均走只读 API，绝不在后台自动改写 Vault 文件。

---

## 1. 前置准备：启动本地 T3 Code 与 Agent

1. 在本机启动 **T3 Code**（确保版本支持 Orchestrator 协议 v2）。
2. 在 T3 Code 中完成目标 Agent 授权（如由 ChatGPT 账号授权的 **Codex**，或 **Claude Agent**、**Antigravity** 等）。
3. 在 T3 Code 中将需要对话的目录登记为项目：
   - 若直接关联 Obsidian Vault（或任意与 Vault 重叠的目录），**务必将项目默认运行权限设为「需要审批（`approval-required`）」**，否则插件的安全护栏（`VaultSafetyGuard`）会阻止非审批模式发送消息与提权切换。
   - 若使用与 Vault 分离的代码仓库或沙箱目录，可在「T3 项目目录」填入该仓库的绝对路径。

---

## 2. 安装与部署（建议先在测试库验证）

### 方式 A：使用构建/发布包解压安装

1. 准备发布产物中的 3 个文件：`main.js`、`manifest.json`、`styles.css`。
2. 在**专用 Obsidian 测试库**（不要直接覆盖未备份的正式库）中创建目录：
   ```text
   <测试库根目录>/.obsidian/plugins/t3-codian/
   ```
3. 将 `main.js`、`manifest.json`、`styles.css` 复制到该目录。
4. 打开 Obsidian 设置 -> **第三方插件** -> 启用 **T3-Codian**。

### 方式 B：从源码构建

需要 Node.js 22：

```bash
npm ci
npm run build
```

构建完成后，根目录会生成 `main.js`（随 `manifest.json`、`styles.css` 一并复制到 `.obsidian/plugins/t3-codian/`）。Windows 环境也可使用 `scripts/deploy-obsidian.ps1`（支持 `-DryRun` 预演、自动备份 `data.json` 与 SHA-256 校验）及 `scripts/rollback-obsidian.ps1` 一键回滚。

---

## 3. 插件配置与本地端口设置

在 Obsidian 中打开 **设置 -> 第三方插件 -> T3-Codian**：

| 设置项 | 说明 |
| --- | --- |
| **后端连接模式** | 默认 **RPC 优先 + CLI 降级（推荐）**（`auto`）：优先通过本机 HTTP + WebSocket RPC 直连 T3 Code；服务未开启或协议不兼容时自动降级为 CLI。也可切换为 **仅使用 CLI 模式**（`cli`）。 |
| **T3 服务地址（可选）** | 留空时自动从 `<T3CODE_HOME>/userdata/server-runtime.json` 发现本地运行中实例。若需指定自定义端口（例如 `http://127.0.0.1:3425` 或 `http://127.0.0.1:3773`），可在此填入；**安全限制：仅允许 `127.0.0.1`、`localhost` 或 `[::1]` 本机回环地址**，禁止内嵌用户名/密码或公网地址。 |
| **T3 CLI 路径** | Windows 默认自动探测 `%USERPROFILE%\.t3\bin\t3.cmd`（严格校验官方 14 行启动器并以 `shell: false` 执行）；其他平台使用 `PATH` 中的 `t3`。 |
| **T3 项目目录** | 留空时默认使用当前 Obsidian Vault 根目录；若需绑定 Vault 外的独立工程，填写该工程绝对路径。 |
| **T3 项目 ID** | RPC 模式下留空将按工作目录自动匹配；在 CLI 降级或仅 CLI 模式下建议填写 T3 Code 中登记的项目 ID，避免解析到上层项目。 |
| **默认 Provider / 模型** | 新建会话与 CLI 模式默认使用的 Provider 实例 ID（如 `codex`）与模型名称。 |
| **CLI 降级模型预设** | 仅在 CLI 降级模式下使用，每行一组：`Provider 实例 ID | 模型 | 可选参数`（例如 `codex | gpt-6-astra | reasoningEffort=high`）。 |
| **手动一次性配对码（仅内存有效）** | 当无法通过 CLI 自动签发短期会话时，可粘贴配对码兑换内存访问凭据；**绝不写入 `data.json` 或 Vault**。仅在「RPC 优先 + CLI 降级」模式下可切换至 RPC 实时模式。 |

> 修改任意设置后，请点击 **保存设置** 使新配置生效。

---

## 4. 快速上手与核心功能

1. **打开侧栏**：点击左侧 Ribbon 消息图标，或通过命令面板执行 **打开 T3-Codian 聊天面板**。
2. **布局与多标签**：
   - 面板宽度 `>= 600px` 时自动展开右侧持久化会话列表，支持按住分割线或键盘方向键调整宽度，支持「时间 / Inbox」分组及关键词过滤；
   - 顶部操作栏支持新开独立标签页、当前标签新建会话及弹出历史会话列表。
3. **上下文注入与 `@` 挂载**：
   - 底部注脚可一键开启/关闭 **附带当前笔记**：存在选区时优先发送选区，无选区时发送当前笔记正文（上限 8,000 字符）；
   - 输入框键入 `@` 可搜索并挂载 Vault 内其他笔记。当当前笔记仅选中部分文本而你又显式 `@` 挂载同一笔记时，插件会保留完整附件正文以便补充上下文（总附加上限 8,000 字符）。
4. **模型、用量与权限**：
   - 工具栏依次提供三列 **Agent · 模型 · 思考度** 选择器、**上下文窗口用量与账号额度** 指示器以及 **运行权限** 说明/切换弹窗。
5. **流式生成、审批与采纳回流**：
   - RPC 模式下支持逐字流式渲染、中途点击 **停止运行**，并在需要审批时直接在侧栏显示内联审批卡片；
   - 点击每条回答底部的 **复制 Markdown**，或在笔记编辑器定位光标后点击 **插入当前光标处**（通过 `editor.replaceRange` 写入，按 `Ctrl+Z` 即可撤回）。

---

## 5. 常见问题排查

| 现象 | 排查与解决方式 |
| --- | --- |
| **提示未发现服务或自动进入「CLI 降级模式」** | 1. 确认本机 T3 Code 已启动；<br>2. 若 T3 Code 监听在自定义端口，检查「T3 服务地址」是否填写正确（如 `http://127.0.0.1:3425` 或 `http://127.0.0.1:3773`）并点击「保存设置」；<br>3. 点击横幅「重试」重新探测连接。 |
| **提示「不支持 Orchestrator 协议 v2」** | 本地 T3 Code 版本过旧，请升级至支持 `orchestrationProtocolVersion === 2` 的版本。 |
| **仅 CLI 模式下输入配对码提示无法切换 RPC** | 「仅使用 CLI 模式」不会启用 WebSocket RPC。请先在设置顶部将连接模式切换为「RPC 优先 + CLI 降级」并点击「保存设置」，然后再进行配对。 |
| **发送按钮禁用并提示「确认会话权限为需要审批」** | 当前绑定的项目与 Vault 目录重叠。请在权限弹窗或 T3 Code 中将该会话（及项目默认权限）设为 `approval-required`（「需要审批」）。 |
| **提示「当前目录解析到了其他项目」** | 检查「T3 项目目录」与「T3 项目 ID」是否指向同一已登记项目。 |

---

## 6. 开发与门禁验证

```bash
npm run typecheck
npm run lint
npm run test:coverage
npm run build
```

详细工程状态与验收记录见 [docs/STATUS.md](docs/STATUS.md)，测试策略见 [docs/TESTING.md](docs/TESTING.md)。

[MIT License](LICENSE)
