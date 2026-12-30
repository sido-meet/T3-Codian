# Security Policy

T3-Codian (`t-three-codian`) is an Obsidian desktop plugin that connects to a local or explicitly configured remote T3 Code server. It can read vault content that the user attaches as context, and it can propose note edits through the native edit protocol (`t3c-edit`), which require explicit user approval. We take reports about the plugin's security boundaries seriously.

## Supported versions

Security fixes are made on the latest release on `main` only.

| Version | Supported |
| --- | --- |
| `0.4.2` (latest release) | Yes |
| Earlier versions (`0.4.1`, `0.4.0`, `0.3.x`, `0.2.x`, and older) | No |

T3-Codian requires Obsidian desktop 1.7.2 or newer (`minAppVersion`) and is desktop-only (`isDesktopOnly: true`).

## Reporting a vulnerability

**GitHub private vulnerability reporting is currently not enabled for this repository**, so there is no "Report a vulnerability" button under the Security tab. Please do not open a public issue that contains exploit details, proof-of-concept code, logs with secrets, or private note content.

Instead:

1. Contact the maintainer [@sido-meet](https://github.com/sido-meet) on GitHub to arrange a private channel. If you must open a public issue to make contact, keep it to a short request for a private channel with no vulnerability details.
2. Share the details privately once the channel is arranged.

Include as much of the following as you can:

- The affected T3-Codian version (`manifest.json` `version`), Obsidian version, and T3 Code version (`t3 --version`).
- Whether the connection is local or the experimental remote T3 Code connection.
- The plugin-specific security boundary you believe is broken, with impact and minimal reproduction steps using an isolated test vault.
- Any relevant logs or screenshots with tokens, pairing codes, API keys, personal paths, and real note content removed.
- Whether you plan to disclose publicly, and whether you would like credit.

**Never include real vault content, note text, API tokens, bearer tokens, or T3 pairing codes** in issues, pull requests, logs, screenshots, or reproduction files. Use an isolated test vault and synthetic fixtures.

This project is maintained through the `sido-meet` GitHub account on a best-effort basis. There is no bug bounty and no guaranteed response time or disclosure deadline.

## Scope

### In scope (T3-Codian plugin)

- Bypassing the vault safety guard, the overlapping-vault protection, or the approval-required send rules (for example, a send or CLI fallback that should have been blocked).
- Path traversal or symlink/junction escapes in the native edit protocol, note creation, Skills installation, or any other write path.
- Persistence or leakage of secrets: T3 API/bearer tokens, one-time pairing codes, or pairing URLs written to `data.json`, logs, exports, screenshots, or sent to an unintended origin (remote tokens are intended to be memory-only).
- Remote connection validation flaws: accepting plain `http://` origins, downgrade or non-TLS WebSocket connections, connecting to an unintended host, or sending the local workspace `cwd` to a remote host.
- Markdown/HTML sanitization escapes that allow script execution or data exfiltration through rendered chat or note content.
- Unsafe defaults or failures in the deployment and rollback scripts (`scripts/deploy-obsidian.ps1`, `scripts/rollback-obsidian.ps1`), such as writing without an explicit `-VaultPath` or mishandling backups.
- Supply-chain or release-pipeline weaknesses in this repository (workflows, tag/bundle verification, release notes generation).

### Out of scope

- Vulnerabilities in **T3 Code** itself (server, CLI, desktop app, agents): report them to the upstream project [pingdotgg/t3code](https://github.com/pingdotgg/t3code) (private vulnerability reporting is enabled there).
- Vulnerabilities in **Obsidian** desktop or its plugin sandbox: report them to Obsidian.
- Vulnerabilities in model providers or agent CLIs (for example Codex, Claude, Antigravity, or other providers): report them to the respective provider.
- Malicious or vulnerable third-party vault plugins, themes, or snippets, or a host that is already compromised (an attacker who controls the operating system, the vault files, or the T3 Code server).
- The documented, user-initiated behavior of reading selected vault notes, sending attached context to the configured local T3 Code server/provider, or writing notes after explicit Diff approval.
- Hardening suggestions without a concrete attack scenario; these are welcome as normal feature or documentation issues.

## Good-faith research

We welcome good-faith security research that respects user privacy and does not damage data or disrupt services. Test only against your own isolated test vault and local T3 Code instance; do not access other users' vaults, accounts, or servers. Do not use the experimental remote connection against servers you do not own or operate.
