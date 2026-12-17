# Changelog

All notable changes to **T3-Codian** (`t-three-codian`) are documented in this file.

## [0.2.2] - Unreleased

### Community plugin directory compliance
- Changed the plugin ID from `t3-codian` to `t-three-codian`: the community directory accepts only lowercase letters and hyphens in an ID. Existing local installs keep their old plugin folder; the deploy script refuses to run while `.obsidian/plugins/t3-codian` exists and requires `-MigrateLegacy` to back it up outside the vault, carry `data.json` into the new folder, and remove the old one.
- Raised `minAppVersion` from `1.5.0` to `1.7.2` (required by `Workspace.revealLeaf`), updated both READMEs, and added `versions.json` mapping `0.2.2` to `1.7.2`.
- Removed the `T3-Codian` prefix from command names (`打开聊天面板`, `搜索并插入历史回复到当前笔记`, `搜索会话历史`) because Obsidian already prefixes commands with the plugin name.
- Removed the default `Alt+K` hotkey from the session search command; users can still bind one in **Settings → Hotkeys**. The composer tooltip no longer advertises it.
- Stopped detaching the chat view leaf in `onunload()` so Obsidian keeps the user's sidebar location across plugin reloads.
- Switched timers to `window.setTimeout` / `window.setInterval` (and their `clear*` counterparts) and default fetchers to `window.fetch` for popout-window compatibility.
- Replaced the composer textarea's inline `style.height` / `style.overflowY` writes with a measuring CSS class and `setCssProps()`.
- Removed unnecessary type assertions and one unbound method reference flagged by the official Obsidian ESLint rules, and added `eslint-plugin-obsidianmd` with `npm run lint:obsidian` (also run in CI).
- Added explicit **Network access** and **Files outside the vault** disclosures to both READMEs as required by the Obsidian developer policies.

## [0.2.1] - Unreleased

### Added
- Explicit high-risk setting **允许在知识库目录使用非「需要审批」权限（高风险）**, off by default. When enabled, projects that overlap the vault can use auto-accept-edits, auto, or full-access runtime modes, including permission preselection for new sessions; a warning explains that the agent may edit notes without per-action confirmation.

### Fixed
- Removed an unused `deltaSnapshot` fixture in `tests/rpc-backend.test.ts` that failed `@typescript-eslint/no-unused-vars` and kept `main` (and PR #45) red after merge.

### UI & Accessibility (issues #34–#43)
- Reconnect handling now merges enriched shell snapshots by id, replaces authoritative snapshots, keeps cached projects/threads, and falls back to a full snapshot when project resolution fails.
- Session lists refresh from store updates; older settled sessions load on demand with cursor/count state and a retry path.
- Narrow model picker reflows into a single column with a full-width filter; selected models expose `aria-pressed` and a check mark.
- Permission chips always carry accessible names and tooltips; new-session permission popovers explain the T3 Code project default.
- `Alt+K` opens session history search via an Obsidian command instead of a document-level `Mod+K` handler.
- `@` mentions use an inline, input-anchored picker with filtering, `↑`/`↓`/`Enter`/`Tab`/`Esc`, current-note priority, and duplicate suppression.
- Consecutive assistant paragraphs group into one reply; tool and thinking pills expand with `aria-expanded` and restore keyboard focus.
- Inactive tabs show an abbreviated title, an accessible switch label, and a close button; composer placeholders adapt to narrow and wide layouts.

### Documentation
- Rewrote the README in English with a Chinese companion (`README.zh-CN.md`), added badges, original schematic illustrations, install paths, configuration, privacy, and troubleshooting.
- Added release and unreleased entries to this changelog.

## [0.2.0] - 2026-12-17

### UI & Interaction
- Added per-session draft stashing with a return banner for unsent drafts and `@` attachments.
- Added session snapshots keyed by vault and T3 project: tabs, active tab, drafts, note paths, and model selection survive reloads; note bodies, pairing codes, and credentials are never stored.
- Added the **Insert history reply** command: search assistant replies, preview sanitized Markdown, and insert at the captured cursor without creating a session or sending a message.
- Added context-aware empty-state prompt chips, an auto-growing composer (44–180 px), streaming cursors, hover/focus reply actions, and two-line session rows with `Agent · model · relative time` metadata.
- Bumped the plugin version to `0.2.0` and published the `0.2.0` GitHub release.

### Verified
- `npm run typecheck`, `npm run lint`, and `npm run test:coverage` pass (27 test files, 170 tests at release prep).
- Production bundle: `main.js` 182,004 bytes, below the 204,800-byte limit.

## [0.1.0] - 2026-11-28 (`feat/sidebar-v2-redesign` Release Candidate)

### Architecture & Backend (`RPC First + CLI Fallback`)
- Adopted [ADR-0003](docs/adr/0003-rpc-first-cli-fallback.md): implemented a zero-`effect` Effect-RPC JSON WebSocket + HTTP v2 primary client (`RpcBackend`) paired with `T3BackendManager` and automatic fallback to `CliBackend` (`t3 thread list/start/send/show`) when no compatible local T3 Server v2 is reachable.
- Added local loopback server discovery (`src/t3/discovery.ts`) validating `server-runtime.json`, `/.well-known/t3/environment` (`orchestrationProtocolVersion === 2`), `t3` CLI binary discovery, and strict 14-line Windows `t3.cmd` launcher verification.
- Implemented in-memory short-lived scoped session management (`T3AuthManager`, `src/t3/auth.ts`) via `t3 auth session issue/revoke` and `/oauth/token` one-time pairing codes without persisting credentials to disk, `data.json`, or logs.
- Fixed real T3 Server v2 incremental text streaming by reducing `turn-item.updated` (`type: 'assistant_message'`) events and mid-turn `turnItems` snapshots into `ThreadDetail.messages`, with completion finalization guards against stale/compacted overrides and terminal `run.updated` cleanup (`src/t3/protocol-v2.ts`).
- Enforced deterministic `commandId` / `messageId` dispatch tracking, pre-dispatch stream synchronization (`onThreadReady` + `synchronized`), `afterSequence` reconnect recovery with HTTP bounded fallback, and `UncertainWriteError` replay checks that never replay unconfirmed RPC writes via CLI.
- Hardened `CliBackend` with workspace path fallback when `projectId` is empty, active `openThread` poller wake-up on multi-turn `sendMessage` with bounded grace polling, centralized poller cancellation on `disconnect()`, and workspace project-binding validation.

### UI & Rendering (Obsidian Native V2 Sidebar)
- Migrated Markdown rendering from bundled `markdown-it` + `highlight.js` to Obsidian native `MarkdownRenderer.render()` (`src/ui/markdown.ts`), reducing candidate `main.js` bundle size from `192,306` bytes to `150,112` bytes (`< 204,800` bytes).
- Connected zero-header V2 sidebar (`src/ui/ObsidianT3CodeView.ts`, `styles.css`) to `T3BackendManager` and `T3Store`:
  - Live multi-Agent (`codex`, `claudeAgent`, `antigravity`, etc.), large model search/filtering with caret/focus preservation, dynamic reasoning effort & boolean extra options, and mid-thread model/mode/permission switching.
  - Live 240° SVG context window gauge and token breakdown (`input`, `cachedInput`, `output`, `reasoning`), plus honest five-state quota display (`available`, `unsupported`, `unknown`, etc.).
  - Real-time streaming Stop button, compact tool-call pills, inline runtime approval cards (respecting `responseCapability.supportsFeedback`), scroll-position preservation when reading history, and scoped Obsidian CSS overrides across dark/light themes and narrow (`< 300px`), single, and wide (`>= 600px`) dual-pane layouts.

### Security & Deployment Tooling
- Strengthened three-layer security boundaries:
  1. `VaultSafetyGuard` (`realpath` ancestor walk + Windows NTFS Junction/symlink overlap checks), fail-closed `VaultSecurityError` when `projectId` resolves to the Vault on mismatched `projectPath`, cross-client runtime escalation prevention, and CLI workspace binding checks.
  2. Unprivileged AI Markdown pre-sanitization (blocking `dataviewjs`/`templater`/executable fences including nested blockquotes/lists, `![[...]]` embeds, external tracking images, unsafe HTML tags, and non-`http(s)/mailto` links) + post-render DOM hardening + lazy plain-text fallback above 40,000 chars.
  3. Complete token/ticket/pairing-code redaction (`redactSensitiveText`) and strict in-memory credential handling.
- Added [scripts/deploy-obsidian.ps1](scripts/deploy-obsidian.ps1) and [scripts/rollback-obsidian.ps1](scripts/rollback-obsidian.ps1) supporting pre-deploy integrity backups, untouched `data.json` preservation, preflight + post-copy SHA-256 verification, automatic failure rollback, `-DryRun`, and Windows PowerShell 5.1 + PowerShell 7 compatibility.
