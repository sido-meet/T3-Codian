import { describe, expect, it } from 'vitest';
import {
  extractReleaseNotes,
  hasReleaseContent,
  isUnpublishedHeading,
} from '../scripts/releasePolicy.mjs';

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
    const withBodyMention = '## [1.0.0] - 2026-01-01\n\n- Fixed for 2.0.0 users.\n';
    expect(extractReleaseNotes(withBodyMention, '2.0.0')).toBeNull();
  });

  it('trims surrounding whitespace in the requested tag', () => {
    expect(extractReleaseNotes(changelog, ' 0.3.0 ')?.heading).toBe('## [0.3.0] - 2026-12-19');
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

  it('does not end a section at a heading inside a fenced code block', () => {
    const fenced = [
      '## [1.0.0] - 2026-01-01',
      '',
      '### Added',
      '- A change.',
      '',
      '```md',
      '## [2.0.0] - 2025-01-01',
      '## not a heading',
      '```',
      '',
      '- Trailing bullet after the fence.',
      '',
      '## [0.9.0] - 2025-12-01',
      '',
      '### Old',
      '- Old change.',
    ].join('\n');
    const notes = extractReleaseNotes(fenced, '1.0.0');
    expect(notes?.body).toContain('```md');
    expect(notes?.body).toContain('## [2.0.0] - 2025-01-01');
    expect(notes?.body).toContain('- Trailing bullet after the fence.');
    expect(notes?.body).not.toContain('- Old change.');
  });

  it('does not match a version heading inside a fenced code block', () => {
    const fenced = ['```md', '## [3.0.0] - 2024-01-01', '```', '', '## [4.0.0] - 2024-06-01', '', '- Real.'].join('\n');
    expect(extractReleaseNotes(fenced, '3.0.0')).toBeNull();
    expect(extractReleaseNotes(fenced, '4.0.0')?.body).toContain('- Real.');
  });

  it('matches a tag whose heading has inner spaces', () => {
    const spaced = '## [ 1.0.0 ] - 2026-01-01\n\n- Change.\n';
    expect(extractReleaseNotes(spaced, '1.0.0')?.body).toContain('- Change.');
  });
});

describe('release body content policy', () => {
  it('accepts a body with a bullet', () => {
    expect(hasReleaseContent('### Added\n- A change.')).toBe(true);
  });

  it('rejects a body that only holds headings', () => {
    expect(hasReleaseContent('### Added\n\n### Fixed')).toBe(false);
  });

  it('rejects an empty body', () => {
    expect(hasReleaseContent('')).toBe(false);
  });
});

describe('unpublished heading policy', () => {
  it('rejects an unreleased section', () => {
    expect(isUnpublishedHeading('## [0.2.2] - Unreleased')).toBe(true);
  });

  it('rejects a section that was never published', () => {
    expect(isUnpublishedHeading('## [0.2.2] - Not published (superseded by 0.3.0)')).toBe(true);
  });

  it('accepts a dated section', () => {
    expect(isUnpublishedHeading('## [0.3.0] - 2026-12-19')).toBe(false);
  });
});
