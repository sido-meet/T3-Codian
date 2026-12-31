import { builtinModules } from 'node:module';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { summarizeBundleInputs } from './scripts/bundlePolicy.mjs';

const production = process.argv.includes('--production');
const repoRoot = fileURLToPath(new URL('.', import.meta.url));

async function productionOptions() {
  const { privateBundleProperties } = await import('./scripts/private-view-properties.mjs');
  const sourceDir = join(repoRoot, 'src');
  const sources = readdirSync(sourceDir, { recursive: true })
    .filter(name => name.endsWith('.ts'))
    .sort()
    .map(name => readFileSync(join(sourceDir, name), 'utf8'));
  return privateBundleProperties(sources);
}

const context = await esbuild.context({
  absWorkingDir: repoRoot,
  entryPoints: ['src/main.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  outfile: 'main.js',
  charset: 'utf8',
  legalComments: 'none',
  external: ['obsidian', 'electron', 'node:*', ...builtinModules],
  minify: production,
  write: !production,
  ...(production ? await productionOptions() : {}),
  sourcemap: production ? false : 'external',
  treeShaking: true,
  metafile: production,
  logLevel: 'info',
});

if (production) {
  const result = await context.rebuild();
  const { sharePropertyKeys } = await import('./scripts/share-property-keys.mjs');
  const main = result.outputFiles[0];
  const packed = sharePropertyKeys(main.text);
  await esbuild.transform(packed, { target: 'es2022' });
  writeFileSync(main.path, packed);
  console.log(`[bundle] main.js ${Buffer.byteLength(packed)} bytes`);
  const output = result.metafile?.outputs?.['main.js']
    ?? Object.values(result.metafile?.outputs ?? {})[0];
  if (output && result.metafile) {
    console.log(`[bundle] esbuild inputs before key sharing (${output.bytes} bytes)`);
    for (const input of summarizeBundleInputs(result.metafile).slice(0, 10)) {
      console.log(`[bundle] ${input.path} ${input.bytes} bytes`);
    }
  }
  await context.dispose();
} else {
  await context.watch();
}
