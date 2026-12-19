import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../scripts/releasePolicy.mjs';

const changelog = `# Changelog

All notable changes to **T3-Codian** are documented in this file.

## [0.3.0] - 2026-12-19

### Knowledge workspace foundation
- First bullet.

### Fixed
- Second bullet.

## [0.3.10] - 2026-01-01

### Patch
- A later patch release must not be matched by the 0.3.0 tag.

## [0.2.1] - 2026-12-17

### Added
- Older release.
`;

describe('release notes policy', () => {
  it('extracts the body of the requested tag section', () => {
    const notes = extractReleaseNotes(changelog, '0.3.0');
    expect(notes).not.toBeNull();
    expect(notes?.heading).toBe('## [0.3.0] - 2026-12-19');
    expect(notes?.body).toContain('### Knowledge workspace foundation');
    expect(notes?.body).toContain('### Fixed');
  });

  it('stops at the next release heading', () => {
    const notes = extractReleaseNotes(changelog, '0.3.0');
    expect(notes?.body).not.toContain('A later patch release');
    expect(notes?.body).not.toContain('Older release');
  });

  it('does not match a longer version with the same prefix', () => {
    const notes = extractReleaseNotes(changelog, '0.3.10');
    expect(notes?.body).toContain('A later patch release');
    expect(notes?.body).not.toContain('First bullet.');
  });

  it('returns null when the tag has no section', () => {
    expect(extractReleaseNotes(changelog, '0.9.9')).toBeNull();
  });

  it('returns null for a tag that only appears in the body text', () => {
    expect(extractReleaseNotes(changelog, '0.3.0 ')).toBeNull();
  });

  it('reports an empty body for a section without content', () => {
    const empty = '## [1.0.0] - 2026-01-01\n\n## [0.9.0] - 2025-01-01\n';
    const notes = extractReleaseNotes(empty, '1.0.0');
    expect(notes?.body).toBe('');
  });

  it('handles CRLF line endings', () => {
    const crlf = changelog.replace(/\n/g, '\r\n');
    const notes = extractReleaseNotes(crlf, '0.3.0');
    expect(notes?.body).toContain('### Fixed');
    expect(notes?.body).not.toContain('\r');
  });
});
