import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync('styles.css', 'utf8');

describe('sidebar layering contracts', () => {
  it('R2 reserves selectable history rows even with a very long preview', () => {
    expect(styles).toMatch(/\.t3c-rp-list\s*\{[^}]*flex:\s*0 0 auto/s);
    expect(styles).toMatch(/\.t3c-rp-preview\s*\{[^}]*flex:\s*1 1 0/s);
    expect(styles).toMatch(/\.t3c-rp-item\s*\{[^}]*flex-shrink:\s*0/s);
  });

  it('keeps composer popovers above the textarea hit area', () => {
    const match = styles.match(/\.t3c-popover\s*\{[^}]*z-index:\s*(\d+)/s);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThanOrEqual(40);
  });

  it('keeps rendered conversation text selectable across Obsidian markdown styles', () => {
    expect(styles).toMatch(/\.t3c-markdown\s*\{[^}]*user-select:\s*text\s*!important/s);
    expect(styles).toMatch(/\.t3c-markdown\s*\{[^}]*-webkit-user-select:\s*text\s*!important/s);
  });
});
