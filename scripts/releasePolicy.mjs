// The release workflow publishes the CHANGELOG.md section of the pushed tag, so
// the GitHub Release body stays the curated changelog instead of an
// auto-generated commit list that nobody has reviewed.

const SECTION_HEADING = /^##\s+\[([^\]]+)\]/;
const RELEASE_HEADING = /^##\s+/;

/**
 * Finds the `## [tag] - <date>` section of a changelog and returns its heading
 * and body. The body stops before the next release heading.
 *
 * @param {string} changelogText
 * @param {string} tag
 * @returns {{ heading: string, body: string } | null} null when the tag has no section
 */
export function extractReleaseNotes(changelogText, tag) {
  const lines = changelogText.split(/\r?\n/);

  const start = lines.findIndex((line) => {
    const match = SECTION_HEADING.exec(line);
    return match !== null && match[1] === tag;
  });
  if (start === -1) {
    return null;
  }

  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (RELEASE_HEADING.test(lines[index])) {
      end = index;
      break;
    }
  }

  return {
    heading: lines[start].trim(),
    body: lines.slice(start + 1, end).join('\n').trim(),
  };
}
