# Changelog

All notable changes to **T3-Codian** (`t-three-codian`) are documented in this file.

## [Unreleased]

## [0.4.2] - 2026-12-30

### Added
- **Context injection evaluation round**: completed a 100-row issue ledger covering reproducible context, session, editing, retrieval, runtime, and interaction contracts. The ledger records independent tracked product-entry contracts with red/green regression evidence.
- **DeepSeek evaluation harness**: added deterministic Context Pack marker checks and an 8-round isolated evaluation covering empty context, selections, revisions, path references, Related content, source removal, and clearing. The run passed 8/8 rounds with cleanup and no-tool assertions.
- **Runtime diagnostics and interaction recovery**: the capabilities view now exposes T3 Code runtime, protocol, and plugin versions. Reconnect exhaustion, tab-close draft protection, context cleanup, `@` completion semantics, and Shift+Enter behavior now have explicit feedback and regression coverage.

### Changed
- **Two-level context lifecycle**: `thread.create` carries thread identity and runtime configuration, while every `message.dispatch` carries the current prompt and Context Pack. Obsidian snapshots persist local context selections, drafts, bindings, and recovery identity without persisting bearer tokens.
- **Context Pack stability and freshness**: equivalent packs use a stable envelope nonce, prompt whitespace is preserved, stale packs are rejected before dispatch, relationship paths are validated as Vault-relative paths, metadata changes invalidate Related context, and missing note or anchor references remain visible as `unavailable`.
- **Knowledge and retrieval integration**: mention indexing and Related retrieval now handle aliases, tags, properties, headings, blocks, links, backlinks, Unicode previews, and duplicate metadata without leaking absolute paths or silently dropping sources.
- **Evaluation wording**: provider `cachedInputTokens` is documented as a prompt-cache observation. It is not presented as direct evidence of internal KV-cache block hits, TTL, GPU memory reuse, or service-side concurrency behavior.

### Fixed
- Prevented stale asynchronous context builds from being dispatched after a source is removed or changed.
- Preserved explicit references through snapshot restore when the file or section/block anchor is missing, so sending reports an unavailable source instead of silently omitting it.
- Added safe edit proposal parsing, approval identity checks, anchored write validation, concurrent-write detection, rollback handling, and Windows path/control-character rejection.
- Fixed knowledge-session binding restore sequencing, retry-state cleanup, frontmatter/code-fence/comment handling for note links, and the remaining context inspector and composer accessibility regressions.

## [0.4.1] - 2026-12-22

### Added
- **Custom plugin and agent icons**: T3-Codian now registers its own geometric "T3" plugin icon (left ribbon, sidebar tab, welcome screen) and renders brand-colored agent badges in the agent rail and in the model button — Codex/OpenAI, Claude, Antigravity, Gemini, and a first-letter badge for custom providers. The badges are built as safe SVG DOM nodes (no `innerHTML`), follow the active theme, and fall back to a neutral glyph when the provider cannot be identified.

### Changed
- **Vault-native binding**: the plugin now always binds to the Vault that is currently open in Obsidian. The **T3 项目目录** and **T3 项目 ID** settings, the "allow non-approval permissions inside the knowledge base" high-risk switch, the "⚠ 与 Vault 重叠" banner, the overlapping-Vault confirmation modal, the knowledge-base lock banner, and the backend overlap blocking were removed. New sessions still default to **需要审批 (approval-required)**, and the runtime mode can be switched freely in the permission popover. Write-path escape protection inside the Vault (`VaultSafetyGuard.assertInsideVault()`) is unchanged.
- **Compact composer**: the sidebar input no longer shows a persistent context panel, the "current / global default" labels, the character-budget bar, the "unbound note session" line, the standing pin/follow buttons, or the duplicated Vault-overlap warning. The advanced reference controls moved into the usage popover under **管理本轮引用**.
- **Path-first note references**: the current note is sent as its relative path only, and the whole note body is no longer attached to every message. A text selection is sent as the selected text plus its line range, an `@` mention sends the referenced path, and asking for a full summary leaves reading the file to the agent. The note line under the input shows the file name as its state: clicking toggles the reference (struck through and dimmed while disabled) and right-clicking offers **固定到此对话** / **取消固定**. A selection appears as its own `L2–3` chip that can be removed on its own while the path is kept.
- **Single context gauge**: context usage is shown only as a 26×16 gradient semicircle without ticks or numbers (green → blue → yellow → orange → red along the arc). Hovering shows the exact reading and clicking opens the **上下文与账号额度** popover with the session window and the account quota. The permission button stays the only permission entry point, and the model button shows just the brand icon and the model name, with the full source in its tooltip.
- **Note references on by default**: the "include the current note" preference now defaults to on, so a fresh install references the open note without extra setup.

### Fixed
- The context usage gauge painted its gradient fill only inside a `requestAnimationFrame` callback. When the Obsidian window was occluded or unfocused, Chromium stopped delivering animation frames, so the gauge stayed an empty grey arc and the reading was never visible. The gauge now paints immediately for a known reading and settles on the target value through a 260 ms fallback when frames do not arrive.

## [0.4.0] - 2026-12-21

### Added
- **Remote T3 Code (experimental)**: configure an explicit `https://` server origin or paste a `t3 pair` pairing URL / `t3code://pair?pairingUrl=…` link / one-time code in settings. The plugin verifies `/.well-known/t3/environment` (protocol v2), exchanges the code for a memory-only Bearer token narrowed to `orchestration:read` and `orchestration:operate`, and connects over `wss://`. Remote servers are RPC-only (no local `t3` CLI issuance or fallback), require an explicit **T3 项目 ID**, reject plain-http remote origins, and never send the local workspace `cwd` to the remote host.
- **Community Plugins directory listing**: `README.md` and `README.zh-CN.md` now reflect that `t-three-codian` is listed in Obsidian's Community Plugins directory (install via Settings → Community plugins → Browse; directory page <https://community.obsidian.md/plugins/t-three-codian>) and note that the directory entry states the plugin has not been manually reviewed by Obsidian staff.
- **Security policy**: added `SECURITY.md` covering supported versions, scope (T3 Code upstream vulnerabilities belong to `pingdotgg/t3code`), and reporting; GitHub private vulnerability reporting is not enabled for this repository, so reports go to the maintainer on GitHub.
- **Tests**: new Vitest coverage for the deployment/rollback script safety guards (static contract assertions plus isolated dynamic checks on Windows when `pwsh` is available) and for the onboarding/contribution documentation surface (links, CI gates, issue/PR templates, and English/Chinese README symmetry).
- **Banner settings shortcut**: configuration-class errors that can be fixed in plugin settings (for example a missing T3 project ID, project directory, CLI path, server URL, or pairing requirement) now show an **打开设置** (*Open settings*) button—alongside Retry when retry is available—while transient connection errors keep Retry only and CLI-only overlapping-vault banners show the settings action instead of a no-op Retry. Saving a changed backend setting reconnects automatically; banner text keeps the normal text color with warning/error tone shown by the border.
- **Usage popover cache and totals**: the context-window usage popover (RPC mode) now also shows, when available, prompt-cache hit percentages computed by the plugin from provider-reported `cachedInputTokens` over `inputTokens` (cached input tokens are included within input tokens), the main-agent current-turn cumulative usage (`本轮累计`, from `turnTokenUsage`), and the session total across completed turns (`会话累计`), alongside the existing used/input/output figures. The current-turn and session totals cover the main agent only (subagent usage is excluded); the session total is scoped to the displayed provider thread, sums turns whose `usageStatus` is `complete` or missing, and is hidden when it would only repeat a single latest turn (complete or with a missing status). A latest turn whose status is not `complete` is excluded from the session total and marked on its line: `本轮累计（部分上报）：` for `partial` and `本轮累计（未知状态）：` for an unrecognized status (both without an inline hit rate, and omitted when no displayable figures are reported), and `本轮累计：未上报` for `unavailable`. Values the server or provider does not report are omitted, hit percentages are also omitted when input tokens are zero or cached tokens exceed input tokens, and the gauge percentage is unchanged.

### Changed
- **Deployment scripts**: `scripts/deploy-obsidian.ps1` and `scripts/rollback-obsidian.ps1` no longer default to a real vault; `-VaultPath` is now required and missing or blank values fail with a clear error. Both scripts include comment-based help, and `-DryRun` prints a warning about the target vault, while backup, SHA-256 verification, `data.json` preservation, `-MigrateLegacy`, and `-Latest` rollback behavior are preserved; a blank `-BackupDir` is now rejected explicitly.
- **Onboarding docs**: `README.md` and `README.zh-CN.md` now document T3 Code install channels (desktop and CLI) and agent sign-in (`claude auth login` / `codex login` / Settings → Providers), an Orchestration Protocol v2 self-check (PowerShell snippet plus a macOS/Linux note), a first-run checklist, an account and provider-fee disclosure, and that the plugin does not install or update T3 Code, AI agents, or Node.js; the license section adds an independence statement. The troubleshooting table replaces the `3425` port example with `<port>`, adds rows for no available agent/model, missing `t3` command, and unregistered projects, and quotes the actual error strings; Development adds `npm run lint:obsidian`.
- **Contribution surface**: rewrote `CONTRIBUTING.md` in English around the five CI gates (`typecheck`, `lint`, `lint:obsidian`, `test:coverage`, `build`); translated the issue forms and PR template to English with current version placeholders, a `t3 --version` hint, an optional PRD reference, and all five gates in the PR checklist; replaced the 4 remaining `file:///` links in active docs (`CONTRIBUTING.md`, `docs/TESTING.md`, `docs/WORKFLOW.md`) with repository-relative links.

### Fixed
- Context Pack now reports unreadable attachments, missing pinned knowledge notes, and missing heading/block anchors as `unavailable` instead of counting them as budget `omitted` entries. Sending is blocked with a "cannot read" message and per-item status instead of a misleading budget-overflow error, and unreadable items no longer consume the 8,000-character budget.
- The explicit high-risk Vault setting now also unlocks non-approval threads when **T3 项目目录** is left empty (the vault root), matching the setting's description; previously such existing threads were blocked after the first send.
- CLI fallback now blocks **new** sessions on an overlapping Vault unless the explicit high-risk setting is enabled. `t3 thread start` cannot pass a runtime mode, so a new CLI thread would otherwise run under the T3 Code project default while the plugin assumed `approval-required`.
- Inserting a full reply or a history reply into a note now neutralizes unsafe Markdown constructs before the write: Vault embeds, images, raw HTML, links and reference definitions using schemes other than `http:`/`https:`/`mailto:`, non-passive code fences (rewritten to `text`), Obsidian `%%` comments, Templater `<% ... %>` tags, Dataview inline `$=`/`=` code, dangerous math commands, a leading `---` line, and unclosed fences (closed automatically) are neutralized or escaped instead of being written as raw Markdown. Code inside code blocks keeps its content; inside list, quote, task, or indented code blocks the active constructs (embeds, images, unsafe links, active tags) are neutralized as well, while ordinary Markdown and plain `[[wikilinks]]` are preserved. The insertion notice reports how many items were neutralized when anything changed, content over 40,000 characters is not inserted (the notice asks you to copy it and insert it in parts), and the insertion remains undoable with Ctrl/Cmd+Z.

## [0.3.2] - 2026-12-20

### Community plugin review fixes
- Removed the remaining direct inline style assignments in `ObsidianT3CodeView`: popover viewport fitting now writes the CSS custom property `--t3c-popover-max-height` via `setCssProps`, and the wide-sidebar width custom property also uses `setCssProps`. This clears the Obsidian directory review's `obsidianmd/no-static-styles-assignment` error at `src/ui/ObsidianT3CodeView.ts:1559`.
- `styles.css` now reads `max-height: var(--t3c-popover-max-height, calc(100vh - 160px))` for `.t3c-popover`.

## [0.3.1] - 2026-12-20

### UI polish (issues #68–#77)
- **#68** Popovers fit the visible plugin viewport and scroll internally; Skills and capabilities popovers gain close buttons and sticky headers.
- **#69** Friendly agent display names, a missing-model recovery card with recommended-model and settings actions, and keyboard navigation in the model filter.
- **#70** Context mode selection is now an accessible dropdown listing all four modes with descriptions.
- **#71** The `@` mention list marks the active note as already included and avoids duplicate context chips.
- **#72** Empty tabs show distinguishable names, long titles truncate in the middle, close controls appear on hover/focus, middle-click closes tabs, and an overflow list exposes all tabs.
- **#73** Compact skill cards with collapsible input/dependency/output details, install status, and post-install state.
- **#74** Compact context inspector header, hidden token estimates on narrow widths, shortened workspace paths with full tooltips, and removal of the duplicate active-note row.
- **#75** Usage empty states explain the reason and offer new-chat/settings actions; the placeholder gauge is hidden when no data exists.
- **#76** One knowledge-base lock banner in the permission popover, no per-row duplicate badges, and a visible settings button.
- **#77** Capabilities workspace snapshot search, current-workspace pinning with badge, collapsed other workspaces, shortened paths, and clamped descriptions.
- Added ADR-0009 raising the bundle hard gate from 256 KiB to 288 KiB; production `main.js` remains below the gate with no new dependencies.

### Community plugin review fixes
- Replaced the composer's inline `height` / `overflow-y` writes with a CSS custom property and `.is-scrolling` class, clearing the Obsidian directory review's `no-static-styles-assignment` error.
- Pointed `manifest.json` `authorUrl` at the maintainer profile (`https://github.com/sido-meet`) instead of the plugin repository.

## [0.3.0] - 2026-12-19

### Knowledge workspace foundation (issues #50–#63)
- This release also carries the unreleased `0.2.2` community-plugin compliance work (plugin ID `t-three-codian`, `minAppVersion` 1.7.2, `eslint-plugin-obsidianmd` gate, network/filesystem disclosures), which was never published on its own.
- Replaced the separate note/selection budgets with one **Context Pack** used by both the Context Inspector and the wire payload. Items carry `kind`, `path`, `anchor`, `revision`, retrieval reasons, relation provenance, character/token estimates, and `included` / `truncated` / `omitted` status.
- Added a **Context Inspector** with a Unicode-aware 8,000-character budget, per-item removal, clear-all, overflow blocking before send, and an origin label (`全局默认` / `已恢复` / `本轮覆盖`) so users can tell why context was included.
- Wrapped Vault content in a random-nonce, JSON-escaped untrusted-data envelope. Chat bubbles and thread titles now show the user prompt only, not injected note text.
- Added relationship-aware retrieval from Obsidian metadata: aliases, tags, headings, block references, outgoing links, backlinks, frontmatter, and body snippets. Related mode expands one hop by default; switching to two hops shows an estimated extra-note/token preflight before running.
- Added note- and project-bound knowledge sessions with Pinned and Follow modes. Follow switches the binding when the active note changes, updates the local session metadata, and moves the short `t3c:*` T3 tags instead of leaving stale associations.
- Added an approved **native edit protocol** (`t3c-edit`): replace selection, insert/complete section, create note (with an optional wikilink from an existing note), and update Properties. Every write requires a Diff review, checks the prepared revision, rejects path traversal/symlink escapes, preserves CRLF/LF/CR, and records an audit entry. Properties use `processFrontMatter`. Writes are locked when the T3 Code connection is disconnected or not ready.
- Added Obsidian knowledge-work Skills (`literature-review`, `project-resume`, `knowledge-audit`) with a user-confirmed installer into `<workspace>/.agents/skills/<id>/SKILL.md`.

### Fixed
- `@` search now matches aliases, tags, headings, blocks, properties, body text, outgoing links, and backlinks instead of only path/name.
- Closing the note-context toggle or removing an item updates the Context Pack and prevents hidden Vault content from being sent.
- Approval cards show the real command, tool, working directory, and risk; capability panels state unknown/unsupported upstream abilities honestly.
- Added a p95 performance guard for `@` search and relationship expansion on a 5,000-note metadata index.
- Hardened the native edit path against revision TOCTOU (checks now run inside `vault.process` / `processFrontMatter`), rejected symlink/junction escapes in the Skills installer, and ignored headings/block markers inside fenced code when resolving sections.
- Cancelling a Pinned/Follow binding now persists `bindingMode: "none"`, removes stale T3 tags, and survives reload; clearing context also persists `includeCurrentNote: false` plus `contextMode: "explicit"` so the active note does not silently return.
- Approval cards no longer guess a command from ordinal position when no `providerTurnId`/`nodeId` association exists; ambiguous requests are shown without a fabricated command. Diffs over 240 lines must be fully expanded before the accept button is enabled.
- `create-note + linkFrom` now rolls the new note into Obsidian's trash if the link source changes or the append fails, instead of leaving a half-written create. Skills are written through a verified temporary file and rename so a pre-existing `SKILL.md` symlink cannot be followed.
- Replaced every native `window.confirm` with an Obsidian `Modal` confirmation (Skills install, two-hop relation preflight, Vault-overlap disclosure), clearing the community-plugin lint blocker.
- Skills installation now validates each existing ancestor with `lstat`/`realpath` before creating nested directories, and writes to the T3 server's resolved workspace when available.
- The metadata index now invalidates on `metadataCache` `changed` events even when file mtimes are unchanged, and relationship expansion no longer treats the noisy shared `status` property as a relation.
- `create-note` creates missing parent folders and refuses to continue when a parent segment is occupied by a file.
- Added regression coverage for the edit-review write gates, `setThreadTag` validation/forwarding, and the native metadata/backlink/related-source helpers.

### Known blocker
- Issue #60 remains blocked upstream: no public T3 Code API was found for an Obsidian plugin to register per-thread tools. The plugin does not simulate tool cards; see `docs/adr/0006-native-tool-bridge-blocker.md`.

### Verified
- `npm run typecheck`, `npm run lint`, `npm run test:coverage`, and `npm run build` pass.
- `npm run lint:obsidian`: 0 errors / 1 warning.
- `npm run test:coverage`: 35 files / 255 tests, 86.30% statements / 80.18% branches / 89.95% functions.
- Production bundle: `main.js` 259,698 bytes, below the documented 262,144-byte (256 KiB) hard gate (2,446 bytes remaining).
- Real-machine agent-browser run with `codex · minimax-cn/MiniMax-M3.1-Flash`: Context Pack 1/2-hop expansion, `ConfirmModal`, Skills install, Diff-approved `create-note`, and clear/unbind persistence after reload all passed.

## [0.2.2] - Not published (superseded by 0.3.0)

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

## [0.2.1] - 2026-12-17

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
