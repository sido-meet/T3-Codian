# Context injection contract and round-1 findings

- 日期：2026-12-29
- 分支：`feat/context-injection-eval-round-1`
- 证据范围：源码确认、Vitest 回归测试、隔离 Obsidian 1.16.2 实机观察
- 真实 Vault：未访问

## Injection map

| 生命周期 | 内容 | 当前载体 | 证据 |
| --- | --- | --- | --- |
| 线程创建 | 项目、标题、模型、运行权限、交互模式 | `orchestration.dispatchCommand` with `thread.create` | `src/t3/rpc-backend.ts:1217-1230` |
| 每轮发送 | 用户 prompt、Context Pack envelope、来源状态和正文 | `message.dispatch.text` | `src/ui/ObsidianT3CodeView.ts:4334-4380` |
| 当前笔记 | 默认只传相对路径，有选区时传选区正文和行号 | `ContextSource` | `src/ui/ObsidianT3CodeView.ts:3872-3903` |
| 显式引用 | 只传相对路径和 section/block anchor，正文由 Agent 按需读取 | `ContextSource` | `src/ui/ObsidianT3CodeView.ts:3906-3950` |
| Related 模式 | 相关笔记正文和关系路径，受统一预算限制 | `relatedContextSources()` | `src/context/obsidian-index.ts:335-373` |
| T3 历史 | 已发送消息、助手消息、运行和工具状态 | thread snapshot / stream reducer | `src/t3/protocol-v2.ts` |
| Obsidian 恢复 | 草稿、引用、模式、关系深度、排除路径 | session snapshot | `src/ui/session-snapshot.ts` and `src/ui/ObsidianT3CodeView.ts` |
| UI 临时状态 | 弹层、焦点、忙碌、Context Pack dirty 状态 | in-memory `SidebarTab` | `src/ui/ObsidianT3CodeView.ts` |

## Verified findings in this working round

The issue ledger records 33 independent defects with regression evidence. The context-specific findings are summarized below.

### CTX-001, CTX-002, CTX-010, CTX-011, CTX-012, CTX-013, CTX-014

Related exclusions now survive session restore. Vault modify, delete, and rename events invalidate affected visible context. Explicit heading and block references are cleared after a successful dispatch and are retained in the uncertain-write record until the dispatch is confirmed.
Composer edits and attachment removal invalidate an in-flight build, and active-note metadata changes mark the current Context Pack dirty before scheduling a refresh.

### CTX-003, CTX-004

The per-turn Context Pack no longer carries the client absolute Vault path. Snapshot note paths, anchor paths, exclusion paths, and knowledge-session paths share a Vault-relative sanitizer that rejects absolute paths, backslashes, traversal segments, empty segments, and control characters.

### CTX-005 through CTX-009

Historical envelope parsing preserves prompt whitespace, rejects unknown versions, requires the exact preamble and case-sensitive nonce boundaries, and now gives isTrustedPromptOnly the meaning implied by its name.

### UX-001 and UX-002

The inspector popover now stays above the composer hit area. Its provider-refresh summary and context disclosure are separate DOM regions, so refreshes preserve the open state and focus. Context-mode items support Arrow, Home, and End navigation, and Escape returns focus to the mode trigger.

### ENG-001

The production bundle exceeded the hard 288 KiB limit after the context and inspector fixes. A build-time private-property allowlist now shortens only exclusive private members of ObsidianT3CodeView. A safety test rejects host-owned, string-keyed, shared, and dynamically accessed names. The production bundle is currently 280,226 bytes.

### EDIT-008, EDIT-009, KNOW-004, KNOW-005, OBS-001

Edit proposal preparation now uses one target snapshot for both the preview and approval revision. Edit proposals and knowledge-session records reject Windows separators, drive-qualified paths, empty segments, and control characters. Follow bindings react to project frontmatter changes on the current path. The Obsidian mention index signature includes per-file path, mtime, size, and sorted link targets, so exchanged mtimes cannot reuse a stale index.

## Round-1 issue CTX-001

### Symptom

In Related mode, removing a source changed the in-memory `excludedContextPaths` set. Closing and reopening the Obsidian view discarded that set, so the next Context Pack could reintroduce the source without a new user action.

### Root cause

`SidebarTab` owned `excludedContextPaths`, but `PersistedTabSnapshot` did not include it. `buildSessionSnapshot()` therefore omitted the set, and `restoreTabsFromSnapshot()` always reconstructed an empty set.

### Reproduction

1. Open the sidebar in an isolated test Vault.
2. Switch to Related context mode.
3. Remove one Related source from the context inspector.
4. Close and reopen the sidebar or reload the view.
5. Rebuild the Context Pack.
6. Observe that the removed source can return.

### Fix

`PersistedTabSnapshot` now carries an optional, bounded `excludedContextPaths` array. The sanitizer keeps only unique, non-empty, control-character-free paths within the existing note-path limit. View capture writes the set only when non-empty. Restore reconstructs the set before context refresh. Old snapshots without the field remain valid.

### Verification

- Red test: `session snapshot module > persists only safe unique Related-context exclusions` failed because the field was absent from sanitized output.
- Green tests: the same sanitizer test and `ObsidianT3CodeView V2 UI > restores and saves Related-context exclusions with the session snapshot` pass after the fix.
- `clearContext()` already clears the exclusion set before scheduling a new Context Pack and snapshot, so explicit context clearing remains a recovery path.

## Evaluation interpretation

The plugin uses a hybrid lifecycle. Thread identity and runtime settings are sent once during thread creation. Prompt and current Context Pack are sent on every message dispatch. The T3 thread history stores already dispatched messages. Obsidian persists the user's local context choices so that a restored tab can rebuild the same next-turn payload.

Provider-reported `cachedInputTokens` can show prompt-cache reuse when the provider reports it. The plugin cannot directly measure an internal provider KV-cache implementation. Cache observations must therefore be reported with provider, model, turn scope, input token count and cached token count, with cold-thread and same-thread runs separated.

## DeepSeek observation

The isolated T3 evaluation used commandcode/deepseek/deepseek-v4.1-flash through provider codex on T3 Server 0.1.19-nightly.20261227.6859. The same-thread second turn reported 15,650 input tokens and 15,488 cached input tokens, a provider prompt-cache observation of 98.96%. The tool-approval scenario reported 98.44% for its provider turn and 98.92% for the main-agent aggregate.

The harness used synthetic prompts. It did not read or mutate a real Vault and it did not capture a desktop-generated Context Pack in that run. The result supports the cache-observation method and same-thread reuse, while the Context Pack mutation matrix remains an open evaluation item.
