---
name: literature-review
description: Compare Obsidian paper notes using only the supplied Context Pack and verifiable wikilinks.
---

# Literature Review

Use this skill when the user asks for a literature matrix, method comparison, research-gap analysis, or a review draft based on Obsidian notes.

## Inputs

- A research question.
- Paper notes supplied through the Context Pack, usually in `related` mode with one-hop expansion.
- Optional user constraints such as venue, year, project, or comparison dimensions.

## Procedure

1. List the research question and the actual notes available. Do not assume unmentioned papers exist.
2. Build a matrix with method, evidence, limitations, and relevance to the question.
3. Every paper citation must be a real Obsidian wikilink or a path present in the Context Pack.
4. If evidence is missing, write `上下文不足` or `未在所给笔记中找到证据`; never invent a paper, result, quote, or link.
5. Separate facts stated by the notes from your synthesis. Describe ordinary links only as `linked`, not as support or contradiction.
6. Keep the draft inside the requested budget and propose next verification steps.

This build does not expose Obsidian native tools such as `search_notes` or `get_backlinks`. Use only the supplied Context Pack and its relation metadata. Do not scan the workspace or Vault with shell commands.

## Write boundary

Do not write files directly. If the user asks to save the review, emit one or more `t3c-edit` JSON proposals:

```t3c-edit
{"kind":"create-note","path":"Reviews/Topic.md","after":"# Topic\n\n...","reason":"Create literature review draft","risk":"low"}
```

The plugin will display a diff and require approval.

## Failure behavior

If the Context Pack is empty, mismatched, or lacks the requested papers, stop after reporting the missing evidence and the smallest useful next action. Do not scan the whole Vault.
