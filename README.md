<div align="center">

<img src="docs/images/logo.svg" width="72" height="72" alt="T3-Codian logo">

# T3-Codian

**Bring your local coding agents into Obsidian.**

A native Obsidian sidebar for [T3 Code](https://github.com/pingdotgg/t3code) — stream replies, attach notes, approve tool calls, and write results back without leaving your vault.

[![Latest release](https://img.shields.io/github/v/release/sido-meet/T3-Codian?style=flat-square&label=release&color=7C3AED)](https://github.com/sido-meet/T3-Codian/releases)
[![License](https://img.shields.io/github/license/sido-meet/T3-Codian?style=flat-square&color=7C3AED)](LICENSE)
[![Stars](https://img.shields.io/github/stars/sido-meet/T3-Codian?style=flat-square&color=7C3AED)](https://github.com/sido-meet/T3-Codian/stargazers)
[![CI](https://github.com/sido-meet/T3-Codian/actions/workflows/ci.yml/badge.svg)](https://github.com/sido-meet/T3-Codian/actions/workflows/ci.yml)
[![Obsidian 1.7.2+](https://img.shields.io/badge/Obsidian-1.7.2%2B-7C3AED?style=flat-square&logo=obsidian&logoColor=white)](https://obsidian.md)
[![Desktop only](https://img.shields.io/badge/platform-desktop%20only-475569?style=flat-square)](#requirements)

[Quick start](#quick-start) · [Install](#installation) · [Usage](#usage) · [Configuration](#configuration) · [Privacy](#privacy--security) · [Troubleshooting](#troubleshooting) · [简体中文](README.zh-CN.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.svg">
  <img src="docs/images/hero-light.svg" alt="T3-Codian: note context flows from an Obsidian vault through the T3-Codian sidebar to a local T3 Code server and the agents it drives" width="100%">
</picture>

> Illustration, not a screenshot.

## Why T3-Codian

- **Your agents, your machine.** T3-Codian does not resell tokens or run a cloud proxy. It drives the T3 Code instance and agents already signed in on your computer — Codex, Claude Agent, Antigravity, or any ACP agent T3 Code supports.
- **Notes are context, not copy-paste.** Send the current note or selection, or `@`-mention notes by name, alias, tag, heading, block, property, body text, link, or backlink. A Context Inspector shows exactly what will be sent before you press Send.
- **Approvals where you work.** Tool calls and runtime permission changes appear inline in the sidebar, with the same approval model as T3 Code.
- **Nothing written behind your back.** Agent edit proposals use a `t3c-edit` protocol with a Diff preview, per-proposal approval, revision checks, and an audit log. There are no background writes; Properties go through Obsidian's `processFrontMatter`.
- **Knowledge-aware sessions.** Pin a session to a note or project, or let it follow your workspace. Approved edit outputs are recorded on the linked note- or project-bound session (stored in plugin data) instead of a free-floating chat list.
- **Built for long conversations.** Multi-tab sessions, searchable history, older-session pagination, per-session draft stash, and reload recovery.

## Bridge contract

T3-Codian is an Obsidian bridge for an already running T3 Code server. The plugin does not start, install, update, or embed a T3 server and it does not implement an Agent runtime. HTTP discovery and WebSocket RPC are the only chat, session, approval, stop, model, and status channels.

The `t3` CLI is an auxiliary local tool used for server discovery and short-lived authentication commands (`t3 auth session issue` / `revoke`). It is never a chat fallback. If RPC is unavailable, the sidebar stays disconnected, preserves drafts, and offers retry after T3 Code is running again. Remote pairing credentials stay in memory and are cleared when the plugin reloads.


## RPC-only runtime boundary

The runtime boundary is intentionally small. Obsidian owns note context, drafts, rendering, and explicit editor insertion. T3 Code owns agents, provider authentication, tools, approvals, threads, and execution. T3-Codian forwards those operations through the T3 Orchestration Protocol v2 and keeps a single client-side projection cache. There is no CLI chat mode, no local Agent runtime, and no independent T3 server lifecycle inside the plugin.

When the server disappears, the bridge reports `disconnected`, clears live providers and threads, keeps unsent drafts and uncertain-write records, and requires an explicit RPC retry. An uncertain write is inspected and replayed only through the same RPC identity with the original command and message IDs.

## Features

- **RPC streaming.** Connects to the local or explicitly paired remote T3 Code server over WebSocket RPC. A failed connection is shown as disconnected with a retry action.
- **Agent, model, and reasoning pickers.** Switch agent, model, and reasoning effort per thread. The context-window gauge and quota indicators make limits visible.
- **Context Pack and Inspector.** Attach the current note, a selection, a heading, or a block; type `@` for alias/tag/heading/body/backlink search. One Unicode-aware 8,000-character budget governs every source, with `included` / `truncated` / `omitted` / `unavailable` states, per-item removal, clear-all, and a hard block when context overflows or a selected source cannot be read.
- **Relationship-aware retrieval.** Related mode expands one hop across links, backlinks, block/heading references, shared tags, and project properties. Two-hop expansion shows an estimated extra-note/token preflight first.
- **Note-bound sessions.** Pinned sessions keep a fixed note; Follow sessions move with the active note while preserving the current Vault context.
- **Structured native edits.** Review and approve selection rewrites, section inserts, note creation (optionally linked from an existing note), and Properties updates. CRLF/LF/CR and heading/block anchors are preserved; stale revisions and path escapes abort the write.
- **Knowledge-work Skills.** `literature-review`, `project-resume`, and `knowledge-audit` install as T3 `SKILL.md` files after explicit confirmation.
- **Inline approvals and stop.** Approve or deny commands in the sidebar, and stop a run mid-stream. Tool calls and thinking blocks collapse into inspectable pills.
- **Copy or insert replies.** Copy a full reply as Markdown or insert it at the editor cursor with `editor.replaceRange` (Ctrl/Cmd+Z restores it); before inserting, the plugin neutralizes unsafe Markdown constructs (Vault embeds, images, raw HTML, unsafe links, non-passive code fences, Obsidian comments, Templater tags, Dataview inline code, dangerous math commands, a leading `---` line, and unclosed fences) and shows a notice reporting how many items were neutralized.
- **History reply picker.** Search past assistant replies and insert neutralized Markdown into the note without starting a new conversation or sending a message.
- **Session history search.** Search session history from the command palette (bind a hotkey in **Settings → Hotkeys** if you want one); older settled sessions load on demand.
- **Draft protection.** Unsent drafts and `@` attachments are stashed per session when you switch threads, with a one-click return.
- **Reload recovery.** Tabs, the active tab, drafts, and `@` note paths are restored per Vault. Note bodies, pairing codes, and credentials are never saved.
- **RPC permission fidelity.** Runtime modes and approvals are supplied by T3 Code over RPC. The plugin does not invent a second permission policy or silently downgrade requests.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sidebar-illustration-dark.svg">
  <img src="docs/images/sidebar-illustration-light.svg" alt="Illustrative sidebar layout with a session list, streamed reply, tool call, inline approval card, and a composer with an attached note" width="100%">
</picture>

> Illustrative layout, not a screenshot.

## Requirements

- **Obsidian 1.7.2 or later**, desktop only (Windows, macOS, Linux). Mobile is not supported.
- **T3 Code with Orchestration Protocol v2**, running locally, or an explicit HTTPS remote server that you pair with a one-time code (for example `t3 pair --tailscale` over Tailscale Serve). Install the desktop app from [t3.codes/download](https://t3.codes/download) (macOS, Windows, Linux), a package manager (`brew install --cask t3-code`; `winget install T3Tools.T3Code`; `scoop install extras/t3code` after `scoop bucket add extras`; `.deb` from [T3 Code Releases](https://github.com/pingdotgg/t3code/releases); `yay -S t3code-bin`; Nix), or the `t3` CLI (`curl -fsSL https://t3.codes/install.sh | sh` on macOS/Linux; `irm https://t3.codes/install.ps1 | iex` in Windows PowerShell; or `npx t3@latest` without installing (requires Node.js)). The desktop app includes `t3` (**Settings → About → t3 command**); more channels and details are in the [upstream install docs](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md). The v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2 in source. This plugin is a client; it does not start or bundle a T3 server. T3-Codian does not install, bundle, or update T3 Code, AI agents, or Node.js; run these commands yourself.
- **An agent signed in to T3 Code**, such as Codex, Claude Agent, or Antigravity — sign in through T3 Code **Settings → Providers** (or the Welcome page), or from a terminal with `claude auth login` (Claude Code) or `codex login` (Codex CLI).
- **Node.js 22** if you build from source; the `npx t3@latest` option also requires Node.js.

### Before you start: T3 Code self-check

T3-Codian is a client for T3 Code. For the default local setup, confirm the following before installing the plugin. If you connect to a remote T3 Code server, T3 Code and the signed-in agent only need to be set up on the host — skip the local self-check and follow **Remote T3 Code (experimental)** below.

- [ ] **T3 Code is installed and running.** Start the desktop app, or run `t3` (starts the server and opens the web app) or `t3 serve` (starts the server without opening the browser).
- [ ] **The `t3` command is available** (local mode). On Windows the plugin looks for `%USERPROFILE%\.t3\bin\t3.cmd`. The desktop app includes `t3` and sets it up on first launch under **Settings → About → t3 command**, where you can add it to `PATH`.
- [ ] **Orchestration Protocol v2 is declared.** Run `t3 --version` (if the command is not found, fix the `t3` command item first), then check the running server with the PowerShell snippet below (macOS/Linux note follows it): `orchestrationProtocolVersion` must be `2`. The v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2 in source; if yours is older, run `t3 update` (updates the CLI and any installed background service only) or install a newer desktop build from [t3.codes/download](https://t3.codes/download).
- [ ] **An agent is signed in.** Sign in through T3 Code **Settings → Providers** (or the Welcome page), or from a terminal with `claude auth login` (Claude Code) or `codex login` (Codex CLI).
- [ ] **The current Vault is registered in T3 Code** (for example with `t3 project add <path>` or in the T3 Code UI), so the RPC server can resolve the project used by the plugin.

In Windows PowerShell, check the running server:

```powershell
try {
  $t3Home = if ($env:T3CODE_HOME) { $env:T3CODE_HOME } else { Join-Path $env:USERPROFILE '.t3' }
  $runtimePath = @((Join-Path $t3Home 'userdata\server-runtime.json'), (Join-Path $t3Home 'userdata\dev\server-runtime.json')) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if (-not $runtimePath) { throw "server-runtime.json not found under $t3Home\userdata (start T3 Code first)" }
  $runtime = Get-Content -LiteralPath $runtimePath -Raw | ConvertFrom-Json
  Invoke-RestMethod "$($runtime.origin.TrimEnd('/'))/.well-known/t3/environment" -TimeoutSec 5 |
    Select-Object serverVersion, orchestrationProtocolVersion
} catch {
  Write-Host "T3 Code self-check failed: $($_.Exception.Message)"
}
```

The output must show `orchestrationProtocolVersion` = `2`; for example `serverVersion 0.1.18-nightly.20261219.6491` and `orchestrationProtocolVersion 2`. If the snippet prints `T3 Code self-check failed: ...`, start T3 Code and run it again. On macOS/Linux, read `origin` from `~/.t3/userdata/server-runtime.json` (or `$T3CODE_HOME/userdata/server-runtime.json`) and request `<origin>/.well-known/t3/environment`. Some dev setups use `userdata/dev/server-runtime.json` instead. `t3 status --json` reports only the `service`, `connect`, and `lan` fields and does not test the connection (`service.installed = false` does not mean the server is not running). `t3 update` updates the CLI and any installed background service only; update the desktop app through its own update flow or by installing a newer build.

## Installation

T3-Codian is listed in the Obsidian Community directory (plugin ID **`t-three-codian`**). Install it from **Settings → Community plugins → Browse**, or use one of the other options below.

### Option A — Community plugins (recommended)

1. Open **Settings → Community plugins** and click **Browse**.
2. Search for **T3-Codian**, select **Install**, then **Enable**.

The directory page is [community.obsidian.md/plugins/t-three-codian](https://community.obsidian.md/plugins/t-three-codian). The directory entry currently states that the plugin has not been manually reviewed by Obsidian staff.

### Option B — BRAT

1. Install and enable the **BRAT** community plugin.
2. Run **BRAT: Add a beta plugin for testing** from the command palette.
3. Enter `sido-meet/T3-Codian` and confirm.
4. Enable **T3-Codian** in **Settings → Community plugins**.

BRAT installs the latest GitHub release assets (`main.js`, `manifest.json`, `styles.css`).

### Option C — Manual install

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/sido-meet/T3-Codian/releases).
2. Create `<your-vault>/.obsidian/plugins/t-three-codian/`.
3. Copy the three files into that folder.
4. Reload Obsidian and enable **T3-Codian** in **Settings → Community plugins**.

> Test in a dedicated sandbox vault first, and back up `.obsidian` before replacing files.

### Option D — From source

```bash
git clone https://github.com/sido-meet/T3-Codian.git
cd T3-Codian
npm ci
npm run build
```

Copy the generated `main.js`, together with `manifest.json` and `styles.css`, into `.obsidian/plugins/t-three-codian/`.

On Windows you can use [scripts/deploy-obsidian.ps1](scripts/deploy-obsidian.ps1) (`-DryRun` supported, backs up existing plugin files and verifies SHA-256) and [scripts/rollback-obsidian.ps1](scripts/rollback-obsidian.ps1) to roll back. The scripts have no default vault: `-VaultPath` is required, so point it at a test vault unless you really intend to update your real vault. Both scripts work in Windows PowerShell 5.1 and PowerShell 7 (`pwsh`); on Windows PowerShell 5.1 use `powershell` instead of `pwsh`. From the repository root:

```powershell
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -DryRun
pwsh -NoProfile -File scripts/deploy-obsidian.ps1 -VaultPath 'C:\path\to\test-vault'
pwsh -NoProfile -File scripts/rollback-obsidian.ps1 -VaultPath 'C:\path\to\test-vault' -Latest
```

If an earlier local install still lives in `.obsidian/plugins/t3-codian` (the former plugin ID), the script refuses to deploy until you pass `-MigrateLegacy`, which backs up the old folder outside the vault, copies its `data.json` into the new folder, and removes the old one.

## Quick start

1. **Start T3 Code** on the same computer and sign in to at least one agent (open the desktop app, or run `t3` / `t3 serve`; if T3 Code is not set up yet, complete the self-check above first). For a remote server, T3 Code and the agent run on the host instead — see **Remote T3 Code (experimental)** below.
2. **Register the current Vault.** Add the Vault as a project in T3 Code (for example with `t3 project add <path>` or in the T3 Code UI; on a remote host, run it there). The plugin binds RPC sessions to the current Vault context.
3. **Install the plugin** using one of the options above.
4. **Open the sidebar** from the ribbon icon, or run the command **打开聊天面板** (*Open chat panel*).
5. **Ask something.** Toggle the note button to attach the current note or selection, type `@` to mount another note, then press Enter.
6. **Approve, copy, or insert.** Tool calls appear inline; finished replies can be copied as Markdown or inserted at the cursor.

### First-run checklist

- [ ] The sidebar shows RPC connected, or a clear disconnected state with **重试** (*Retry*) when T3 Code is unavailable. The plugin does not switch to a second chat protocol.
- [ ] The **Agent** and **Model** pickers list the agent you signed in to and its models. Until real entries are chosen, the selection may show the plugin defaults (`codex` / `gpt-6-astra`); pick an available agent/model if those are missing.
- [ ] The current Vault is registered in T3 Code and matched by the RPC server; if a send reports that no project is registered, add the Vault to T3 Code and retry.
- [ ] In a test vault, send a short message with a note attached and confirm that any note edit arrives as an approvable `t3c-edit` diff.

## Usage

### Layout and sessions

The sidebar is responsive. At 600 px or wider it opens a persistent session list beside the chat; narrower panels collapse to a single column.

- The header can open a new tab, start a new session in the current tab, and show a history popover.
- Inactive tabs show a shortened title with a tooltip and can be closed directly.
- Sessions are grouped by time (or Inbox) and can be filtered by keyword.
- When the server reports older settled sessions, **Load older sessions (N left)** fetches the next page.
- Run the **搜索会话历史** (*Search session history*) command from the command palette. T3-Codian ships no default hotkey; assign one in **Settings → Hotkeys** if you want it.

### Context from your notes

- The composer footer has a toggle for **Include current note**. The current note is sent as a Vault-relative path. With a selection, the same reference also carries the selected text and line range. The agent can read the full note by path when it needs the body.
- Type `@` to open an inline note picker. Keep typing to filter, use `↑`/`↓` to move, `Enter`/`Tab` to attach, and `Esc` to close.
- Attached notes appear as removable chips. The current note is listed first and labelled.
- Attaching the current note while a selection is active keeps the path reference alongside the selection. Ordinary `@` note, heading, and block references also send their relative path and locator, while Related sources may include body text within the shared budget.

### Agents, models, and permissions

- The toolbar provides **Agent**, **Model**, and **Reasoning** pickers. In narrow panels they reflow into compact rows.
- The context-window gauge and account quota indicator report what the server actually exposes. The usage popover opened from the gauge also shows, when available, prompt-cache hit percentages computed by the plugin from provider-reported token counts (`cachedInputTokens` over `inputTokens`; cached input tokens are included within input tokens), the main agent's current-turn cumulative usage (`本轮累计`), and the session total across completed turns (`会话累计`; turns with a missing status count as complete and the session line is hidden when it would only repeat the single latest turn); the current-turn and session totals cover the main agent only (subagent usage is excluded), the gauge and `已用` figure describe the current context-window snapshot rather than those totals, a current turn with a `partial` or unrecognized status is marked on its line (`本轮累计（部分上报）：` / `本轮累计（未知状态）：`) without an inline hit rate when it reports displayable figures, an `unavailable` turn shows `本轮累计：未上报`, and unreported values are omitted.
- The permission chip opens a popover that explains the current effective runtime mode; in RPC mode new sessions default to `approval-required` unless you preselect another mode, and the selected mode is sent to T3 Code over RPC.
- The permission chip reflects the runtime mode and approval policy reported by T3 Code. The plugin sends the selected mode over RPC and does not provide a separate high-risk override.

### Streaming, approvals, and replies

- Replies stream token by token over RPC, with a streaming cursor at the end of the line.
- **Stop** cancels the active run.
- Approval requests render as inline cards; approve or deny without switching to T3 Code.
- Consecutive assistant paragraphs are grouped into one reply. Copy or insert actions appear only on the last block of the reply.
- Tool calls and thinking output are collapsible pills with command, text, or output summaries.
- **Insert at cursor** neutralizes unsafe Markdown constructs first, then writes the resulting Markdown through the editor API: Vault embeds (`![[...]]`), images (inline, reference, remote, or local), raw HTML, links and reference definitions using schemes other than `http:`, `https:`, or `mailto:`, non-passive code fences (rewritten to `text`), Obsidian `%%` comments, Templater `<% ... %>` tags, Dataview inline `$=`/`=` code, dangerous math commands, and a leading `---` line are neutralized or escaped, and an unclosed fence at the end of the inserted text is closed automatically. Code inside code blocks keeps its content; inside list, quote, task, or indented code blocks the active constructs (embeds, images, unsafe links, active tags) are neutralized as well. Ordinary Markdown (headings, lists, emphasis, quotes, tables, callouts, highlights, normal links, passive code fences, inline code, math, and footnotes) and plain `[[wikilinks]]` are preserved. The change is undoable with Ctrl/Cmd+Z; the confirmation notice also reports how many items were neutralized when anything changed; content over 40,000 characters is not inserted, and the notice asks you to copy it and insert it in parts.

### History and drafts

- The **搜索并插入历史回复到当前笔记** (*Search and insert a history reply*) command searches assistant replies in the current project, previews sanitized Markdown, and inserts the neutralized Markdown at the current cursor; it applies the same neutralization as reply insertion, and replies over 40,000 characters are not inserted.
- Unsent drafts and `@` references are stashed per session. A banner above the composer shows the source session, character count, and attachment count, with a **Return** action.
- After reloading Obsidian, tabs, the active tab, drafts, and note references are restored and never sent automatically.
- If a restored session no longer exists, the draft is kept and the sidebar says so; sending creates a new session.

## Configuration

Open **Settings → Community plugins → T3-Codian**. The plugin UI is currently in Chinese; the table below maps each label to its behavior. Click **保存设置** (*Save settings*) after changes. When a configuration error can be fixed in plugin settings, the sidebar banner offers **打开设置** (*Open settings*) and **重试** (*Retry*) when retry is meaningful. A transient RPC disconnect keeps **重试** only. Saving a changed server or model setting reconnects or refreshes the view automatically.

| Setting (UI label) | What it does |
| --- | --- |
| **连接方式** | Fixed to WebSocket RPC. The `t3` CLI is used only for local discovery and short-lived authentication, never for chat or sessions. |
| **T3 服务地址（可选）** | Leave empty to auto-discover the local runtime from `<T3CODE_HOME>/userdata/server-runtime.json` (or `userdata/dev/server-runtime.json`; `T3CODE_HOME` defaults to `~/.t3`). A custom URL may be loopback (`127.0.0.1`, `localhost`, or `[::1]`) or an explicit `https://` remote server (for example a Tailscale Serve address); plain `http://` is only allowed on loopback. Remote servers must be paired below. The remote T3 Code server resolves the project for the current Vault context. |
| **T3 CLI 路径** | Windows defaults to `%USERPROFILE%\.t3\bin\t3.cmd`; other platforms search `~/.local/bin/t3`, `/usr/local/bin/t3`, and `/opt/homebrew/bin/t3`, then `PATH`. |
| **默认 Provider 实例 ID** | Provider instance used for new sessions, for example `codex`. |
| **默认模型** | Model used for new sessions, for example `gpt-6-astra`. |
| **本地模型预设** | Local choices shown before the RPC catalog is available. Each line is `provider \| model \| option=value`; the active session model is still confirmed by T3 Code RPC. |
| **手动一次性配对码（仅内存有效）** | Accepts a one-time code, a `t3 pair` pairing URL (`https://…/pair#token=…`), or a `t3code://pair?pairingUrl=…` link. For a remote pairing URL the plugin saves the HTTPS origin and switches to RPC mode; credentials are memory-only. Pairing always establishes RPC; plain codes use the configured or discovered server origin. |

### Remote T3 Code (experimental)

By default T3-Codian talks to a local T3 Code server. You can also connect to an explicit remote T3 Code server over HTTPS (for example a `t3 pair --tailscale --scope orchestration:read --scope orchestration:operate` pairing URL on the host):

1. Put the host and this computer in the same tailnet (or share the host both ways) so the host's MagicDNS name resolves and is reachable; `t3 pair --tailscale` publishes the running server over Tailscale Serve HTTPS on a dedicated port.
2. Open the T3-Codian sidebar at least once first (ribbon icon or command **打开聊天面板**); pairing from settings requires an open chat panel. Paste the pairing URL (or the 12-character code with the `https://` origin already saved) into **手动一次性配对码** and click **配对连接**. The plugin verifies `/.well-known/t3/environment` (protocol v2), exchanges the code for a memory-only Bearer token narrowed to `orchestration:read` and `orchestration:operate`, and opens a `wss://` RPC connection.
3. Remote servers are RPC-only: they never use the local `t3` CLI for sign-in. The server resolves the current Vault project context. Plain `http://` remote URLs are rejected.
4. Cross-machine boundary: the Agent's terminal and file tools only see the **host's** file system. Your local vault is shared only as Context Pack text you send, and `t3c-edit` proposals still require local Diff approval before writing. Pair again after restarting Obsidian; the host can list and revoke sessions with `t3 auth session list` / `t3 auth session revoke`.

## Privacy & security

- **Account required.** Full functionality requires T3 Code and a signed-in AI agent provider account (for example OpenAI/Codex or Anthropic/Claude). T3-Codian itself has no account system; agent providers may charge for usage under their own terms. T3-Codian is free and open source (MIT).
- **Security reports.** Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.
- **Default read-only; Agent writes need approval.** Notes are resolved through Obsidian's API and the vault file list. The plugin never edits a note on its own: agent writes go only through `t3c-edit` proposals you approve in the Diff review (see **Structured native edits** above). You can also insert a reply or a history reply yourself via the editor API; unsafe Markdown constructs are neutralized before the write, and those edits are undoable with Ctrl/Cmd+Z.
- **Explicit sends only.** A request contains your message plus the note or selection you attached (capped at 8,000 characters). It goes to the configured T3 Code server (local by default, or the explicit remote server you paired), which forwards it to the provider you configured there.
- **No persisted credentials; local metadata in plugin data.** Local CLI-issued session tickets are short-lived; a remote pairing token is a memory-only Bearer token with the server-provided expiry (normally about 30 days) and is dropped when the plugin reloads. Pairing codes are not written to `data.json`, the vault, or logs. Plugin `data.json` stores settings and session snapshots keyed by Vault path (tabs, thread IDs, drafts, note paths, anchored refs, context mode, relation depth, include-current-note flag, knowledge binding, model selection and whether it was set explicitly, and extra options), knowledge-session metadata (bindings, note/project paths, task titles, status, approved output paths and kinds, last-visited times), and the last 100 edit-audit entries (paths, times, proposal IDs, kinds, results, undoable flags). Note bodies are not stored.
- **RPC permission boundary.** T3 Code owns runtime modes, approvals, and provider permissions. T3-Codian sends the selected mode over RPC and never silently changes it or adds a local high-risk override.
- **Sanitized rendering.** Assistant Markdown is pre-sanitized and DOM-hardened; executable fences and unsafe embeds are blocked. Very large replies fall back to plain text. Replies and history replies are also neutralized before they are inserted into a note: unsafe constructs are rewritten or escaped instead of being written as raw Markdown, and content over 40,000 characters is not inserted.
- **Network access.** By default the plugin only contacts loopback addresses on this computer (`127.0.0.1`, `localhost`, or `[::1]`). If you explicitly configure an `https://` remote T3 Code server (or paste a remote pairing URL), the plugin contacts only that origin over HTTPS/WSS; plain `http://` remote origins are rejected. It checks the configured T3 Code server over HTTP (`/.well-known/t3/environment`, `/api/auth/session`, `/oauth/token`, `/api/auth/websocket-ticket/rpc` (with `/api/auth/websocket-ticket` fallback), `/api/orchestration/shell` and `/api/orchestration/threads/.../bounded`), streams over WebSocket (`/ws` for local, `wss://…/ws` for remote), and uses the local `t3` CLI only for discovery and short-lived authentication. Your messages and attachments are sent to the configured T3 Code server, which forwards them to the AI provider you configured there (Codex, Claude Agent, Antigravity, or another ACP agent). The plugin does not contact any other server. The **在 T3 Code 中调整权限** link opens `https://app.t3.codes` in your browser only when you click it.
- **Files outside the vault.** In local mode, to find and drive the local T3 Code runtime, the plugin reads `<T3CODE_HOME>/userdata/server-runtime.json` (or `userdata/dev/server-runtime.json`) and the T3 CLI launcher (the configured path; on Windows `%USERPROFILE%\.t3\bin\t3.cmd` or `t3.exe` and the bundled T3 desktop `resources\t3.exe`; elsewhere `~/.local/bin/t3`, `/usr/local/bin/t3`, `/opt/homebrew/bin/t3`, or `t3` from `PATH`). It launches only the T3 CLI authentication commands (`t3 auth session issue` / `revoke`) with `shell: false`, and on Windows may run `taskkill.exe` to stop a timed-out or cancelled CLI process. In remote mode it does not read the local runtime file or launch the local T3 CLI. When you open the Skills panel or confirm installing the bundled Knowledge-work Skills, it checks for and (after confirmation) writes `SKILL.md` files at `<workspace>/.agents/skills/<skill-id>/SKILL.md` so T3 Code can load them as agent skills; if the bound local workspace is outside the vault, those files are read/written outside the vault. Beyond the paths listed above, the plugin reads or writes no other files outside the vault.
- **No telemetry.** The plugin contains no analytics, crash reporting, ads, or self-update mechanism, and no background network calls beyond the configured T3 Code connection (loopback, or the explicit HTTPS remote origin you paired).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/architecture-dark.svg">
  <img src="docs/images/architecture-light.svg" alt="Architecture: Obsidian vault context flows through the T3-Codian bridge to a local T3 Code server and agents; replies stream back into the sidebar or editor" width="100%">
</picture>

> Illustration, not a screenshot. Implementation notes live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (Chinese).

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| **RPC disconnected / no service found** | Start T3 Code, confirm the configured loopback or HTTPS origin, then click **重试** (*Retry*). The plugin does not switch to a second chat protocol. |
| **"本地 T3 Code 服务不支持 Orchestrator 协议 v2。"** (*The local T3 Code server does not support Orchestrator protocol v2.*) | The T3 Code server is too old. Upgrade the CLI with `t3 update` (updates the CLI and any installed background service only), or install a newer desktop app from [t3.codes/download](https://t3.codes/download) — the v0.1.17 stable release and v0.1.18 nightly builds declare protocol 2 in source — then re-run the self-check above. For remote servers the message starts with `远程 T3 Code 服务不支持 Orchestrator 协议 v2。`, and the upgrade applies on the host. |
| **No agents or models available** | T3 Code has no signed-in agent. The plugin may show "尚未发现可用 Provider；请先在 T3 Code 中完成配置并连接。" (*No provider found; configure and connect one in T3 Code first.*) or "当前模型 … 未在目录中找到" (*the current model was not found in the catalog*). Sign in through T3 Code **Settings → Providers** (or the Welcome page), or run `claude auth login` (Claude Code) or `codex login` (Codex CLI) in a terminal, then reopen the chat panel or reload Obsidian. Pick an available agent and model, or update **默认 Provider 实例 ID** / **默认模型** and click **保存设置** (*Save settings*). |
| **`t3` command not found during local discovery or auth** | The plugin launches the CLI path from **T3 CLI 路径** (Windows default `%USERPROFILE%\.t3\bin\t3.cmd`; macOS/Linux default `t3` from `PATH`). In RPC mode, when the setting is literally `t3`, macOS/Linux additionally checks `~/.local/bin/t3`, `/usr/local/bin/t3`, and `/opt/homebrew/bin/t3` first. A missing CLI shows up as "无法运行 T3 CLI，请检查插件设置中的 CLI 路径。" (*cannot run the T3 CLI; check the CLI path in settings*). The T3 Code desktop app includes `t3`: open **Settings → About → t3 command**, click **Add to PATH**, then reopen Obsidian. To install the CLI yourself, run `irm https://t3.codes/install.ps1 \| iex` in Windows PowerShell or `curl -fsSL https://t3.codes/install.sh \| sh` on macOS/Linux; you can also point **T3 CLI 路径** at the executable directly. |
| **Paired but still disconnected** | Confirm the server origin and protocol version, then click **重试** (*Retry*). Pairing credentials are memory-only and must be entered again after the plugin reloads. |
| **Send is disabled and asks for approval** | T3 Code requires approval for this session. Review or approve the request in the sidebar, or change the runtime mode through the RPC permission popover when the server allows it. |
| **Project not registered** | Sending reports that no registered T3 project matches the current Vault. Register the Vault in T3 Code on the host (`t3 project add <path>` or the T3 Code UI), then retry the RPC connection. |

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run lint:obsidian
npm run test:coverage
npm run build
```

The build produces `main.js` and runs `scripts/verify-bundle.mjs` (size limit, Obsidian externals, version consistency). Tests use Vitest with coverage thresholds.

Project documentation is currently in Chinese: [PRD](docs/PRD.md) · [Architecture](docs/ARCHITECTURE.md) · [Status](docs/STATUS.md) · [Testing](docs/TESTING.md) · [Workflow](docs/WORKFLOW.md).

## Roadmap

- English UI and settings labels.
- More layout and accessibility polish informed by real vault workflows.

## Contributing

Issues and focused pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR. Every PR must include real typecheck, lint, lint:obsidian, test:coverage, and build output — see the pull request template. Please report security vulnerabilities privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## License

[MIT](LICENSE) © 2026 T3-Codian Team. T3-Codian is an independent project and is not affiliated with or endorsed by T3 Tools, Inc. (T3 Code) or Obsidian.
