// Generates mutation copies of src/ui/markdown.ts into .autonomous-dev/probes/mutant-<name>.ts.
// Each mutation removes exactly one defense so the probe suite can prove that defense is load-bearing.
//
// Usage (from the repository root):
//   node scripts/autonomous-dev/probes/gen-mutants.mjs
//   npx vitest run --config tests/probes/vitest.probe.config.mts
//
// The generated mutants are throwaway copies and stay in .autonomous-dev/ (gitignored).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const src = readFileSync(join(repoRoot, 'src', 'ui', 'markdown.ts'), 'utf8');

/** @type {{name: string, find: string, replace: string}[]} */
const MUTATIONS = [
  {
    name: 'no-container-fence-content',
    find: '      if (!fence.s) {\n        result.push(line);\n        continue;\n      }',
    replace: '      if (true) {\n        result.push(line);\n        continue;\n      }',
  },
  {
    name: 'no-comment-collapse',
    find: "    chunk = chunk.replace(/%(?=%)/g, () => {\n      state.n++;\n      return '% ';\n    });",
    replace: '    // mutant: comment collapse disabled',
  },
  {
    name: 'no-templater-escape',
    find: "  text = text.replace(/<%/g, () => {\n    state.n++;\n    return '&lt;%';\n  });",
    replace: '  // mutant: templater escape disabled',
  },
  {
    name: 'no-frontmatter-guard',
    find: "  if (/^---[ \\t]*(?:\\n|$)/.test(text)) {\n    text = `\\\\${text}`;\n    state.n++;\n  }",
    replace: '  // mutant: frontmatter guard disabled',
  },
  {
    name: 'no-unclosed-fence-close',
    find: '  if (fence && insertion) {\n    result.push(`${fence.p}${fence.c.repeat(fence.l)}`);\n    state.n++;\n  }',
    replace: '  // mutant: unclosed fence auto-close disabled',
  },
  {
    name: 'no-dataview-inline-escape',
    find: "      if (insertion && /^\\$?=/.test(trimmedStart)) {",
    replace: '      if (false) {',
  },
  {
    name: 'no-dangerous-math',
    find: "  return chunk.replace(DANGEROUS_MATH, () => {\n    state.n++;\n    return '(blocked math)';\n  });",
    replace: '  return chunk;',
  },
  {
    name: 'no-indent4-container',
    find: '  if (/\\S/.test(prefix)) return true;\n  return /(?:^|\\s)\\t/.test(prefix) || / {4}/.test(prefix);',
    replace: '  if (/\\S/.test(prefix)) return true;\n  return false;',
  },
  {
    name: 'no-code-tag-escape',
    find: "  if (code) {\n    return s.replace(CODE_ACTIVE_TAG_RE, () => {\n      state.n++;\n      return '&lt;';\n    });\n  }",
    replace: '  if (code) {\n    return s;\n  }',
  },
];

const missing = [];
const outDir = join(repoRoot, '.autonomous-dev', 'probes');
mkdirSync(outDir, { recursive: true });
for (const m of MUTATIONS) {
  if (!src.includes(m.find)) {
    missing.push(m.name);
    continue;
  }
  const out = src.replace(m.find, m.replace);
  if (out === src) missing.push(m.name);
  writeFileSync(join(outDir, `mutant-${m.name}.ts`), out, 'utf8');
}

if (missing.length) {
  console.error('MUTATION_ANCHORS_MISSING: ' + missing.join(', '));
  process.exit(2);
}
console.log(`MUTANTS_GENERATED ${MUTATIONS.length}`);
