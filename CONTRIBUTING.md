# Contributing to T3-Codian

Thanks for your interest in T3-Codian (Obsidian plugin ID `t-three-codian`), an Obsidian-native Agent client built on T3 Code. This repository contains the plugin source, tests, release scripts, and documentation. Chinese-language reports and descriptions are welcome.

> **Security issues:** do not open a public issue with exploit details. Follow [SECURITY.md](SECURITY.md) instead.

## Ground rules

1. **Never push to `main` directly.** All work happens on short-lived feature branches; `main` only receives reviewed pull requests merged by the repository owner.
2. **Never force-push** to any shared branch.
3. **Protect user data.** Never commit real Obsidian vault content, tokens, API keys, or T3 pairing codes. Reproduce issues with an isolated test vault (for example a throwaway `test-vault` folder you create locally; it is gitignored) and synthetic fixtures.
4. **Define acceptance criteria and a plan first.** Each change should state what "done" means in measurable, testable terms before code is written.
5. **AI agents follow [AGENTS.md](AGENTS.md)** (written in Chinese; it is the repository's normative 15-rule engineering guide). AI agents must not merge pull requests, create tags, or publish releases.
6. **Independent review.** Every functional change receives a review from someone who did not implement it before it is proposed for merge.

## Branching and workflow

We use trunk-based development with short-lived branches created from the latest `main`.

| Prefix | Use for |
| --- | --- |
| `feat/<issue-id>-<short-description>` | New features |
| `fix/<issue-id>-<short-description>` | Bug fixes |
| `refactor/<short-description>` | Code restructuring without behavior change |
| `docs/<short-description>` | Documentation updates |
| `chore/<short-description>` | Build, tooling, and maintenance |

Typical flow: open or reference an issue → create a branch from `main` → write tests first → run all five quality gates below → open a pull request with real command output → the repository owner reviews and merges.

## Development setup

Prerequisites: **Node.js 22** (the version used by CI) and npm.

```bash
npm ci
```

## Testing and quality gates

Run all five commands locally before opening a pull request. CI runs the same commands on both `ubuntu-latest` and `windows-latest`.

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | TypeScript type checking |
| `npm run lint` | ESLint across the source and tests |
| `npm run lint:obsidian` | Obsidian community plugin guidelines lint |
| `npm run test:coverage` | Vitest suite with coverage thresholds |
| `npm run build` | Production bundle (`main.js`) |

CI additionally runs:

- `npm audit --omit=dev --audit-level=high` to fail on high-severity vulnerabilities in production dependencies;
- an artifact presence check that `main.js`, `manifest.json`, and `styles.css` exist after the build;
- a stray-gitlink guard that rejects mode `160000` entries before `npm ci` (see [Releases](#releases-maintainers-only)).

Rules:

- **TDD / red-green.** New behavior and bug fixes need automated tests. Bug fixes must include a test that fails before the fix and passes after it.
- **No skipped or no-op tests.** Do not comment out tests, skip suites, or write assertions that cannot fail to make a gate pass.
- **No unverified claims.** Do not report a task as complete without running the gates and pasting their real output.
- **No new runtime dependencies** without prior discussion in the issue. The plugin ships a single `main.js`; dependencies must be bundled or avoided.
- **Bundle budget.** `main.js` must stay under the 288 KiB hard gate; see [ADR 0009](docs/adr/0009-bundle-budget-288kib.md).
- **Windows note:** run `npm run test:coverage` from PowerShell. Under Git Bash, drive-letter casing can make coverage report duplicate entries and miss the thresholds.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <short description>

[optional body explaining why]

[optional footer, e.g. Closes #123]
```

Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.

## Pull requests

- Keep each pull request focused on one issue or closely related change.
- Fill in the [pull request template](.github/PULL_REQUEST_TEMPLATE.md) and paste the real output of all five quality-gate commands.
- Reference the issue with `Closes #N` or `Related #N`.
- Update [docs/STATUS.md](docs/STATUS.md) when the change completes a stage, milestone, or key task.
- Behavior that can write to a vault must happen only after explicit user action; diffs must not contain vault content or secrets.
- AI-agent contributions require an independent review before the pull request is opened. AI agents must not merge pull requests.
- Wait for CI to pass on both platforms before requesting review.

## Releases (maintainers only)

Only the repository owner creates tags and publishes releases. Contributors and AI agents must not create tags, publish GitHub Releases, or publish to npm or the Obsidian community directory.

1. Merge the approved pull request into `main` and confirm CI is green.
2. Make `manifest.json` and `package.json` versions agree and bump them to `x.y.z`; update `versions.json` if `minAppVersion` changes (tests require the current version to map to `minAppVersion`).
3. In `CHANGELOG.md`, ensure the section header is `## [x.y.z] - <date>`. The heading and date are copied verbatim into the GitHub Release body, so fix the date before tagging if needed. `scripts/release-notes.mjs` rejects sections titled `Unreleased` or `Not published`, missing sections, empty sections, and heading-only sections.
4. Run the local pre-flight checks (the same ones used by the release workflow):

   ```bash
   npm run build
   node scripts/verify-bundle.mjs x.y.z
   node scripts/release-notes.mjs x.y.z
   ```

   `verify-bundle.mjs` checks that `main.js` exists and is below 294,912 bytes, that `obsidian` stays external, that `manifest.json` and `package.json` versions match, and that the tag (when present) equals `x.y.z` and matches the manifest. `release-notes.mjs` writes the release body to a temporary directory when no output path is given, leaving no untracked files in the repository root. The commands are identical in Git Bash and PowerShell.
5. Create an annotated tag and push it to trigger the release workflow:

   ```bash
   git tag -a x.y.z -m "T3-Codian x.y.z - <one-line summary>"
   git push origin x.y.z
   ```

   The workflow rebuilds, verifies the tag, generates the release notes, creates the GitHub Release, and uploads `main.js`, `manifest.json`, and `styles.css`.
6. Add or update the release report for that version in [docs/releases/](docs/releases/) and record the artifact sizes and SHA-256 hashes shown on the Release page.

**Stray gitlink warning:** a mode `160000` entry on `main` without a `.gitmodules` entry makes `actions/checkout` fail with exit code 128 and aborts the release workflow. Check before tagging:

```bash
# Git Bash
git ls-files -s | awk '$1 == 160000'

# Windows PowerShell
git ls-files -s | Where-Object { $_ -match '^160000' }
```

Fix any stray gitlink before tagging.

## Issues and feature requests

- Use the GitHub issue templates (bug report or feature request).
- Report security vulnerabilities through [SECURITY.md](SECURITY.md), never in a public issue with exploit details.
- For significant architecture or protocol decisions, propose an [Architecture Decision Record (ADR)](docs/adr/README.md).
