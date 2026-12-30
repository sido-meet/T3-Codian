# Context injection runtime recheck

日期：2026-12-29
范围：provider context usage fallback、RPC reconnect exhaustion、隔离 Obsidian 真机状态

## 结论

- 当前工作树和隔离 Vault 的插件版本均为 `0.4.1`。
- 隔离 Vault 实际加载的 `main.js` 与工作树构建产物 SHA-256 一致，当前测试环境没有旧 bundle 混入。
- 本机 T3 Code runtime 的 `serverVersion` 为 `0.1.19-nightly.20261228.6952`，`orchestrationProtocolVersion` 为 `2`，`127.0.0.1:3773` TCP 探测成功。
- 截图中的终态来自 RPC transport 连续失败达到 5 次。它不证明 T3-Codian 版本过旧，也不证明 T3 Code 进程当前已经退出。现有客户端在终态保留草稿并等待显式重试。

## CTX-015 provider usage fallback

旧归约顺序在当前 provider thread 没有 turn usage 时，可能直接选用旧 provider turn。旧 turn 的 snapshot 会覆盖当前 provider thread 已有的 `contextUsage`，导致 Context Inspector 显示另一条 provider thread 的上下文用量。

修复后的顺序是当前 provider turn、匹配的 provider thread/context transfer、最新可用 provider turn，最后才使用 compaction fallback。provider thread 与 fork transfer 均按 thread、run、provider instance 约束匹配。

证据包括 `tests/protocol-v2.test.ts` 中的 provider-thread scope、matching fork transfer 和 active provider fallback 用例，定向协议测试通过。

## CTX-016 Context Pack wire stability

旧实现每次调用 `serializeContextPack` 都生成新的随机 envelope nonce。即使 mode、scope、来源、关系和正文完全相同，两个等价 Context Pack 的 wire 文本也会在 boundary token 处不同。这会让 cache-oriented evaluation 失去确定性，并可能阻止支持 payload fragment reuse 的 provider 复用整个 Context Pack 段。

修复后使用会话级随机种子和 Context Pack wire 内容计算稳定 boundary token。prompt 不参与 token 计算，因此 prompt-only 更新不会改变 Context Pack 段。来源、正文、关系、scope 或 mode 改变时 token 会变化。Vault 内容仍无法预测会话种子，边界没有退化成用户可控字符串。

证据包括 `tests/context-pack.test.ts` 的红绿回归，覆盖 prompt-only 变化和正文变化两条路径。生产构建与隔离 Obsidian 重载均通过。

## CTX-017 prompt fidelity

真实发送路径原先在构建 Context Pack 时调用 `this.draftEl.value.trim()`。因此纯 serializer 可以保留空白，但 UI 触发的 `message.dispatch` 会丢失用户输入的首尾空格和末尾换行。

修复后，Context Pack 使用 composer 原始文本，发送前仍由 `draft.trim()` 负责判断是否为空。空白只影响有效 prompt 的内容，不会允许空消息发送。

证据是 `sidebar-view.test.ts` 的真实 `send()` 回归，覆盖首部空格、尾部空格和最终换行。旧实现稳定失败，修复后通过。

## UX-004 reconnect terminal state

旧文案是“与本地 T3 Code 服务断线且重连次数已达上限”。它把 transport failure 表述成 server outage，用户看到这条消息时无法判断是 T3 Code 重启、端口短暂不可达、鉴权会话问题还是客户端旧 WebSocket 未刷新。

修复后的文案是“与本地 T3 Code 的 RPC 连接连续 5 次未恢复。请确认 T3 Code 已完成启动后点击‘重试’。”它描述客户端实际知道的事实，并给出当前 UI 可执行的恢复动作。

验证过程先把 `tests/rpc-backend.test.ts` 的回调断言改为新文案，在旧源码上得到稳定失败。实现修改后定向用例和 `rpc-backend.test.ts` 全套 70 个用例通过。

## 隔离 Obsidian 验证

隔离 Vault：`.autonomous-dev/test-vault-round2`。验证结果如下。

1. 当前笔记默认条目显示 `Notes/Context.md 仅引用路径`。
2. 使用真实键盘输入 `@Rel` 并选择 `Notes/Related.md` 后，Inspector 显示当前笔记和显式引用都为 `仅引用路径`。
3. 点击“清空本轮上下文”后，Inspector 显示“本轮只发送 prompt，不附带笔记数据”。
4. 重新加载 Obsidian 后，显式上下文模式和空 Context Pack 仍然恢复。
5. `main.js` 与 `styles.css` 已重新部署到隔离 Vault，部署后 SHA-256 与工作树产物一致。

## 未覆盖项

- 尚未在真实 Vault 上验证。按照工程规范，本轮没有读取或修改用户真实 Vault。
- 尚未主动停止本机 T3 Code 进程来做真机断线复现。当前 RPC exhaustion 由稳定 mock regression 覆盖，真实断线只验证了现有隔离连接和恢复 UI。
- DeepSeek 评测仍需补充桌面实时 Context Pack 变更矩阵，已有合成 harness 结果不能替代该矩阵。
