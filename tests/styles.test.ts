import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const styles = readFileSync('styles.css', 'utf8');

describe('sidebar layering contracts', () => {
  it('keeps composer popovers above the textarea hit area', () => {
    const match = styles.match(/\.t3c-popover\s*\{[^}]*z-index:\s*(\d+)/s);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThanOrEqual(40);
  });
});
