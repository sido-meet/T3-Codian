## Related issue

<!-- Closes #N or Related #N -->

## What changed and why

<!-- Describe what this PR does and why. Keep it focused on one issue or closely related change. -->

## Verification evidence

<!-- Paste the real output of all five CI gate commands. "Passed" or similar claims without output are not accepted. -->

- `npm run typecheck`:
- `npm run lint`:
- `npm run lint:obsidian`:
- `npm run test:coverage`:
- `npm run build`:

## Checklist

- [ ] New or changed behavior is covered by tests, and bug fixes include a test that failed before the fix (TDD).
- [ ] An independent review was completed before opening this PR (required for AI-agent contributions).
- [ ] `docs/STATUS.md` was updated if this change completes a stage, milestone, or key task.
- [ ] Behavior that can write to a vault happens only after explicit user action; the diff contains no real vault content, tokens, or pairing codes.
- [ ] No new runtime dependency was added (explain in the issue if one is required).

## Merge

This PR is reviewed and merged by the repository maintainer. AI agents must not merge pull requests.
