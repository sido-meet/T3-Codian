// The release workflow publishes the CHANGELOG.md section of the pushed tag, so
// the GitHub Release body stays the curated changelog instead of an
// auto-generated commit list that nobody has reviewed.

// A release section is `## [x.y.z] - <date>`; `###` is used for subsections.
const SECTION_HEADING = /^##\s+\[([^\]]+)\]/;
const ANY_SECTION_HEADING = /^##\s+/;
const FENCE = /^\s*(?:```|~~~)/;
const UNPUBLISHED = /unreleased|not published/i;

/**
 * Finds the `## [tag] - <date>` section of a changelog and returns its heading
 * and body. Fenced code blocks are skipped, so a `## ` line inside a fence
 * neither matches a section nor ends one. The body ends at the next `## `
 * heading, which is the version boundary in this changelog.
 *
 * @param {string} changelogText
 * @param {string} tag
 * @returns {{ heading: string, body: string } | null} null when the tag has no section
 */
export function extractReleaseNotes(changelogText, tag) {
  const lines = changelogText.split(/\r?\n/);
  const wanted = tag.trim();

  let inFence = false;
  const start = lines.findIndex((line) => {
    if (FENCE.test(line)) {
      inFence = !inFence;
      return false;
    }
    if (inFence) {
      return false;
    }
    const match = SECTION_HEADING.exec(line);
    return match !== null && match[1].trim() === wanted;
  });
  if (start === -1) {
    return null;
  }

  inFence = false;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && ANY_SECTION_HEADING.test(line)) {
      end = index;
      break;
    }
  }

  return {
    heading: lines[start].trim(),
    body: lines.slice(start + 1, end).join('\n').trim(),
  };
}

/**
 * A release body is only publishable when it carries at least one line that is
 * neither blank nor a heading. A section holding just a `###` title would
 * otherwise publish an empty release.
 *
 * @param {string} body
 * @returns {boolean}
 */
export function hasReleaseContent(body) {
  return body
    .split(/\r?\n/)
    .some((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

/**
 * Sections marked as unreleased or never published must not become a release
 * body, otherwise a stray tag would publish a placeholder section verbatim.
 *
 * @param {string} heading
 * @returns {boolean}
 */
export function isUnpublishedHeading(heading) {
  return UNPUBLISHED.test(heading);
}
