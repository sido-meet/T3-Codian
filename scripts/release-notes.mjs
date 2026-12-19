import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractReleaseNotes, hasReleaseContent, isUnpublishedHeading } from './releasePolicy.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const tag = process.argv[2];
const outputPath = process.argv[3] ?? join(tmpdir(), 't3c-release-notes.md');

if (!tag) {
  console.error('usage: node scripts/release-notes.mjs <tag> [output-path]');
  process.exit(1);
}

const changelog = readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8');
const notes = extractReleaseNotes(changelog, tag);

if (!notes) {
  console.error(`[release-notes] FAIL: CHANGELOG.md has no section for ${tag}.`);
  process.exit(1);
}

if (isUnpublishedHeading(notes.heading)) {
  console.error(`[release-notes] FAIL: the CHANGELOG.md section for ${tag} is not a published release section.`);
  process.exit(1);
}

if (!notes.body) {
  console.error(`[release-notes] FAIL: the CHANGELOG.md section for ${tag} is empty.`);
  process.exit(1);
}

if (!hasReleaseContent(notes.body)) {
  console.error(`[release-notes] FAIL: the CHANGELOG.md section for ${tag} has no release content.`);
  process.exit(1);
}

writeFileSync(outputPath, `${notes.heading}\n\n${notes.body}\n`, 'utf8');
console.log(`[release-notes] OK: wrote ${outputPath} from the CHANGELOG.md section for ${tag}.`);
