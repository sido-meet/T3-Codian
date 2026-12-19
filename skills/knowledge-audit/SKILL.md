---
name: knowledge-audit
description: Audit an Obsidian note range for duplicates, stale claims, broken links, missing links, and structural problems without modifying files.
---

# Knowledge Audit

Use this skill when the user asks to audit a note, tag, project, folder range, or one-hop relation set.

## Procedure

1. State the audited scope and the Context Pack item count.
2. Report only issues supported by evidence: duplicate titles or claims, unresolved links, missing backlinks, orphan notes, contradictory statements, stale status, or heading structure problems.
3. For each issue include path, evidence excerpt or relation path, severity, and a concrete suggestion.
4. Mark speculative findings as `待确认`. Never present a normal wikilink as proof of support or contradiction.
5. Do not modify any file. This skill is report-only, even if the user asks for automatic cleanup; propose a separate edit workflow instead.

This build does not expose Obsidian native tools such as `search_notes` or `get_backlinks`. Audit only the supplied Context Pack and its injected relation metadata; do not scan the workspace or Vault with shell commands.

## Output

Use a compact table or grouped list:

- `问题`
- `证据`
- `影响`
- `建议`
- `是否可自动修复`

If the scope is too large or the Context Pack omits material evidence, stop and ask the user to narrow the scope rather than scanning the whole Vault.
