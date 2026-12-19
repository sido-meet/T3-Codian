---
name: project-resume
description: Resume an Obsidian project from its project entry and approved work metadata without treating old decisions as current facts.
---

# Project Resume

Use this skill when the user returns to a project and asks what happened, what remains, or what to do next.

## Inputs

- The project entry note, identified by `t3_project`, `project_id`, or `project` frontmatter.
- Current Context Pack items and, when available, the plugin's small session metadata (status, decisions, open questions, approved outputs).
- Existing T3 thread history only when the user explicitly asks to inspect it.

## Output

Produce these sections:

1. `当前状态`
2. `已确认决策`
3. `未完成事项`
4. `下一步`
5. `需要用户确认`

For each claim, include the source note path or approved output path and the date when the note provides one. Mark old or undated statements as `历史记录，需确认`.

## Boundaries

- Do not infer that an old decision is still active.
- Do not treat paths mentioned in chat as approved outputs.
- Do not read unrelated notes merely to fill the report.
- This build does not expose Obsidian native tools; use the supplied Context Pack and approved session metadata only. Do not scan the workspace or Vault with shell commands.
- Read-only by default. Any write must be emitted as a `t3c-edit` proposal and approved in the Diff UI.
- If the project entry or goal cannot be found, report the missing field or path and stop.
