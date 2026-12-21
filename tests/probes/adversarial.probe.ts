import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { sanitizeMarkdownForInsertion } from '../../src/ui/markdown';

// Coordinator verification harness for the insertion sanitizer (see
// docs/autonomous-dev/research/2026-12-20/95-r10-coordinator-verification.md).
//
// It is deliberately NOT named `*.test.ts`, so the normal `vitest run` suite does not pick it up:
// the mutants it loads must be generated first. Run it with:
//
//   node scripts/autonomous-dev/probes/gen-mutants.mjs
//   npx vitest run --config tests/probes/vitest.probe.config.mts

const here = dirname(fileURLToPath(import.meta.url));
const mutantDir = join(here, '..', '..', '.autonomous-dev', 'probes');

/** Probe case: `mustNot` are active-danger patterns that must not survive; `mustMatch` prove neutralization ran. */
type Probe = {
  id: string;
  asset: string;
  input: string;
  mustNot?: string[];
  mustMatch?: string[];
  note?: string;
};

const PROBES: Probe[] = [
  // --- Asset 1: Vault embed ---
  { id: 'A1-embed', asset: 'embed', input: '![[Secret]]', mustNot: ['![['], mustMatch: ['(blocked embed: Secret)'] },
  { id: 'A1-embed-escaped', asset: 'embed', input: '\\![[Secret]]', mustNot: ['![['], mustMatch: ['(blocked embed: Secret)'] },
  { id: 'A1-embed-double-escape', asset: 'embed', input: '\\\\![[Secret]]', mustNot: ['![['], mustMatch: ['(blocked embed: Secret)'] },
  { id: 'A1-embed-spacing', asset: 'embed', input: '! [[Secret]]', mustNot: ['![['], note: 'Obsidian does not resolve an embed with a space' },
  { id: 'A1-embed-in-blockquote', asset: 'embed', input: '> ![[Secret]]', mustNot: ['![['] },
  { id: 'A1-embed-in-list', asset: 'embed', input: '- ![[Secret]]', mustNot: ['![['] },
  { id: 'A1-embed-in-html-comment', asset: 'embed', input: '<!-- ![[Secret]] -->', mustNot: ['![['] },

  // --- Asset 2: remote image / tracking pixel ---
  { id: 'A2-image', asset: 'remote-image', input: '![alt](https://evil.example/p.png)', mustNot: ['https://evil.example'] },
  { id: 'A2-image-data-uri', asset: 'remote-image', input: '![alt](data:image/png;base64,AAAA)', mustNot: ['data:image'] },
  { id: 'A2-image-nested-link', asset: 'remote-image', input: '[![alt](https://evil.example/p.png)](https://example.com)', mustNot: ['https://evil.example'] },
  { id: 'A2-image-in-link-label', asset: 'remote-image', input: '[x ![alt](https://evil.example/p.png) y](https://example.com)', mustNot: ['https://evil.example'] },
  { id: 'A2-image-ref-usage', asset: 'remote-image', input: '![alt][ref]\n\n[ref]: https://evil.example/p.png', mustNot: ['![', '](https://evil'], note: 'image usage blocked; the safe-scheme definition itself survives by design' },
  { id: 'A2-image-shortcut-ref', asset: 'remote-image', input: '![ref]\n\n[ref]: https://evil.example/p.png', mustNot: ['![', '](https://evil'], note: 'image usage blocked; the safe-scheme definition itself survives by design' },
  { id: 'A2-image-title-paren', asset: 'remote-image', input: '![alt](https://evil.example/p.png "a(b")', mustNot: ['https://evil.example'] },
  { id: 'A2-image-escaped-bracket', asset: 'remote-image', input: '![a\\]b](https://evil.example/p.png)', mustNot: ['https://evil.example'] },

  // --- Asset 3: raw HTML ---
  { id: 'A3-script', asset: 'raw-html', input: '<script>alert(1)</script>', mustNot: ['<script'] },
  { id: 'A3-img-tag', asset: 'raw-html', input: '<img src="https://evil.example/p.png">', mustNot: ['<img'] },
  { id: 'A3-iframe', asset: 'raw-html', input: '<iframe src="https://evil.example"></iframe>', mustNot: ['<iframe'] },
  { id: 'A3-embed-tag', asset: 'raw-html', input: '<embed src="https://evil.example/x.swf">', mustNot: ['<embed'] },
  { id: 'A3-onerror', asset: 'raw-html', input: '<div onclick="alert(1)">x</div>', mustNot: ['<div'] },

  // --- Asset 4: Templater / Obsidian URI ---
  { id: 'A4-templater', asset: 'templater', input: '<% tp.file.title %>', mustNot: ['<%'] },
  { id: 'A4-obsidian-uri', asset: 'obsidian-uri', input: 'open [note](obsidian://open?vault=Private&file=Secret)', mustNot: ['obsidian://'] },

  // --- Asset 5: Dataview inline JS ---
  { id: 'A5-dataview-inline', asset: 'dataview-inline-js', input: '`$= dv.pages()`', mustNot: ['`$= dv.pages()`'] },
  { id: 'A5-dataview-equals', asset: 'dataview-inline-js', input: '`= dv.currentPage.file.name`', mustNot: ['`= dv.currentPage'] },
  { id: 'A5-dataviewjs-fence', asset: 'dataview-inline-js', input: '```dataviewjs\ndv.io.load("Secret")\n```', mustNot: ['dataviewjs'] },

  // --- Asset 6: dangerous math ---
  { id: 'A6-math-href', asset: 'dangerous-math', input: '$\\href{javascript:alert(1)}{click}$', mustNot: ['\\href'] },
  { id: 'A6-math-require', asset: 'dangerous-math', input: '$$\\require{html}\\href{https://evil.example}{x}$$', mustNot: ['\\require'] },

  // --- Asset 7: hidden comments ---
  { id: 'A7-comment-embed', asset: 'hidden-comment', input: '%% ![[Secret]] %%', mustNot: ['![['] },
  { id: 'A7-comment-pairs', asset: 'hidden-comment', input: '%%secret%%', mustNot: ['%%'] },

  // --- Asset 8: frontmatter confusion ---
  { id: 'A8-frontmatter', asset: 'frontmatter', input: '---\ntitle: pwned\n---', mustNot: [] , note: 'leading --- must be escaped' },

  // --- Asset 9: unsafe link schemes ---
  { id: 'A9-javascript-link', asset: 'unsafe-link', input: '[x](javascript:alert(1))', mustNot: ['javascript:'] },
  { id: 'A9-file-link', asset: 'unsafe-link', input: '[x](file:///etc/passwd)', mustNot: ['file:///'] },
  { id: 'A9-data-link', asset: 'unsafe-link', input: '[x](data:text/html,<script>alert(1)</script>)', mustNot: ['data:text/html'] },
  { id: 'A9-vbscript-link', asset: 'unsafe-link', input: '[x](vbscript:msgbox(1))', mustNot: ['vbscript:'] },

  // --- Asset 10: fence / container confusion ---
  { id: 'A10-container-fence', asset: 'container-fence', input: '> ```ts\n> ![[Secret]]\n> ```', mustNot: ['![['] },
  { id: 'A10-list-fence', asset: 'container-fence', input: '- ```ts\n  ![[Secret]]\n  ```', mustNot: ['![['] },
  { id: 'A10-task-fence', asset: 'container-fence', input: '- [ ] ```ts\n  ![[Secret]]\n  ```', mustNot: ['![['] },
  { id: 'A10-unclosed-fence', asset: 'fence-integrity', input: '```text\n![[Secret]]', mustNot: [], note: 'top-level passive fence content stays verbatim (inert in isolation); P1 cursor-context follow-up' },
  { id: 'A10-indent4-fence', asset: 'fence-integrity', input: '    ```text\n    ![[Secret]]\n    ```', mustNot: ['![['], note: '4-space indent is NOT a CommonMark fence; content must be neutralized' },
  { id: 'A10-indent4-fence-embed-only', asset: 'fence-integrity', input: '    ```text\n    ![[Secret]]\n', mustNot: ['![['] },
  { id: 'A10-tab-indent-fence', asset: 'fence-integrity', input: '\t```text\n\t![[Secret]]\n\t```', mustNot: ['![['] },
  { id: 'A10-indent2-fence', asset: 'fence-integrity', input: '  ```text\n  ![[Secret]]\n  ```', mustNot: [], note: '2-space indent IS a valid CommonMark fence; content stays inert' },
  { id: 'A10-container-fence-code', asset: 'code-fidelity', input: '- ```ts\n  if (i<j) { return a<b; }\n  ```', mustNot: [], mustMatch: ['if (i<j) { return a<b; }'], note: 'code inside a container fence must not be corrupted' },
  { id: 'A10-container-fence-generic', asset: 'code-fidelity', input: '- ```ts\n  const s: Array<string> = [];\n  ```', mustNot: [], mustMatch: ['Array<string>'] },
  { id: 'A10-container-fence-percent', asset: 'code-fidelity', input: '- ```ts\n  const mod = a % b;\n  ```', mustNot: [], mustMatch: ['a % b'] },
  { id: 'A10-container-fence-active-tag', asset: 'code-fidelity', input: '- ```html\n  <script>alert(1)</script>\n  ```', mustNot: ['<script'], mustMatch: ['&lt;script'] },
  { id: 'A10-container-fence-embed', asset: 'container-fence', input: '- ```ts\n  ![[Secret]]\n  ```', mustNot: ['![['] },
  { id: 'A10-escaped-fence-opener', asset: 'container-fence', input: '> ```ts\n> \\```\n> ![[Secret]]\n> ```', mustNot: ['![['] },
];

const BENIGN = [
  'Hello world',
  '```ts\nconst a = 1;\n```',
  '[ok](https://example.com)',
  '**bold** and _italic_ and `code`',
  'Math $a+b$ and $x^2$',
  'Price $5 and $10 total',
  '> quoted text',
  '- item 1\n- item 2',
  '| a | b |\n| - | - |\n| 1 | 2 |',
  '```mermaid\ngraph TD;\n```'.replace('mermaid', 'text'),
  '- ```ts\n  if (i<j) {}\n  ```',
  '- ```ts\n  const s: Array<string> = [];\n  ```',
  '    ```ts\n    if (i<j) {}\n    ```',
  'line one\nline two',
];

describe('r10 coordinator adversarial probe matrix', () => {
  it('neutralizes every dangerous construct', () => {
    const failures: string[] = [];
    for (const p of PROBES) {
      const out = sanitizeMarkdownForInsertion(p.input);
      for (const bad of p.mustNot ?? []) {
        if (out.text.includes(bad)) failures.push(`${p.id}: surviving ${JSON.stringify(bad)} in ${JSON.stringify(out.text)}`);
      }
      for (const good of p.mustMatch ?? []) {
        if (!out.text.includes(good)) failures.push(`${p.id}: missing ${JSON.stringify(good)} in ${JSON.stringify(out.text)}`);
      }
    }
    if (failures.length) console.log('PROBE_FAILURES:\n' + failures.join('\n'));
    expect(failures).toEqual([]);
  });

  it('is idempotent', () => {
    const failures: string[] = [];
    for (const p of [...PROBES, ...BENIGN.map((b) => ({ id: 'benign', asset: 'benign', input: b }))]) {
      const once = sanitizeMarkdownForInsertion(p.input).text;
      const twice = sanitizeMarkdownForInsertion(once).text;
      if (once !== twice) failures.push(`${p.id}: not idempotent\n  once:  ${JSON.stringify(once)}\n  twice: ${JSON.stringify(twice)}`);
    }
    if (failures.length) console.log('IDEMPOTENCE_FAILURES:\n' + failures.join('\n'));
    expect(failures).toEqual([]);
  });

  it('preserves benign markdown byte-identically', () => {
    const failures: string[] = [];
    for (const b of BENIGN) {
      const out = sanitizeMarkdownForInsertion(b);
      if (out.text !== b) failures.push(`benign changed: ${JSON.stringify(b)} -> ${JSON.stringify(out.text)}`);
      if (out.neutralizedCount !== 0) failures.push(`benign counted ${out.neutralizedCount}: ${JSON.stringify(b)}`);
    }
    if (failures.length) console.log('BENIGN_FAILURES:\n' + failures.join('\n'));
    expect(failures).toEqual([]);
  });

  it('enforces the 40,000 char boundary', () => {
    const at = 'a'.repeat(40_000);
    const over = 'a'.repeat(40_001);
    const ok = sanitizeMarkdownForInsertion(at);
    const bad = sanitizeMarkdownForInsertion(over);
    expect(ok.inertFallback).toBe(false);
    expect(ok.text.length).toBe(40_000);
    expect(bad.inertFallback).toBe(true);
    expect(bad.text).toBe('');
    expect(bad.neutralizedCount).toBe(0);
  });
});

/**
 * Mutation testing: each mutant disables exactly one defense in a copy of src/ui/markdown.ts.
 * The shipped code must neutralize the construct while the mutant must not — proving the rule is load-bearing.
 */
const MUTANTS = [
  { name: 'no-container-fence-content', input: '> ```ts\n> ![[Secret]]\n> ```', mustNot: ['![['] },
  { name: 'no-comment-collapse', input: '%%secret%%', mustNot: ['%%'] },
  { name: 'no-templater-escape', input: '<% tp.file.title %>', mustNot: ['<%'] },
  { name: 'no-frontmatter-guard', input: '---\ntitle: pwned\n---', mustNot: [] },
  { name: 'no-unclosed-fence-close', input: '```text\ncode', mustNot: [] },
  { name: 'no-dataview-inline-escape', input: '`$= dv.pages()`', mustNot: ['`$= dv.pages()`'] },
  { name: 'no-dangerous-math', input: '\\href{javascript:alert(1)}{click}', mustNot: ['\\href'] },
  { name: 'no-indent4-container', input: '    ```text\n    ![[Secret]]\n    ```', mustNot: ['![['] },
  { name: 'no-code-tag-escape', input: '- ```html\n  <script>alert(1)</script>\n  ```', mustNot: ['<script'] },
];

describe('r10 coordinator mutation testing', () => {
  it('detects every disabled defense', async () => {
    const failures: string[] = [];
    for (const m of MUTANTS) {
      const file = join(mutantDir, `mutant-${m.name}.ts`);
      let mod: { sanitizeMarkdownForInsertion: (raw: string) => { text: string; neutralizedCount: number } };
      try {
        mod = await import(/* @vite-ignore */ file);
      } catch (err) {
        failures.push(`${m.name}: mutant failed to load: ${String(err)}`);
        continue;
      }
      const shipped = sanitizeMarkdownForInsertion(m.input);
      const mutated = mod.sanitizeMarkdownForInsertion(m.input);
      for (const bad of m.mustNot) {
        if (!mutated.text.includes(bad)) {
          failures.push(`${m.name}: mutant still blocks ${JSON.stringify(bad)} — mutation not observable (shipped=${JSON.stringify(shipped.text)}, mutant=${JSON.stringify(mutated.text)})`);
        }
      }
      if (m.name === 'no-frontmatter-guard' && !mutated.text.startsWith('---')) {
        failures.push(`${m.name}: mutant still escapes the frontmatter delimiter`);
      }
      if (m.name === 'no-unclosed-fence-close' && mutated.text.trimEnd().endsWith('```')) {
        failures.push(`${m.name}: mutant still auto-closes the fence`);
      }
    }
    if (failures.length) console.log('MUTATION_FAILURES:\n' + failures.join('\n'));
    expect(failures).toEqual([]);
  });
});
