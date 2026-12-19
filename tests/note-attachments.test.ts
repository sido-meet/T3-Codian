import { expect, it } from 'vitest';
import { composeAttachments } from '../src/ui/note-attachments';
import { parseContextEnvelope } from '../src/context/context-pack';

it('sends attached notes with names and caps the total excerpt budget', () => {
  const prompt = composeAttachments('question', [
    { path: 'a.md', text: 'x'.repeat(7999) },
    { path: 'b.md', text: '甲乙' },
    { path: 'c.md', text: 'SHOULD BE EXCLUDED' },
  ]);
  const parsed = parseContextEnvelope(prompt);
  expect(parsed.prompt).toBe('question');
  expect(parsed.items.map(item => [item.path, item.status, item.chars])).toEqual([
    ['a.md', 'included', 7999],
    ['b.md', 'truncated', 1],
    ['c.md', 'omitted', 0],
  ]);
  expect(prompt).not.toContain('SHOULD BE EXCLUDED');
  expect(composeAttachments('question', [])).toBe('question');
});
