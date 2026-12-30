import { builtinModules } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const production = process.argv.includes('--production');
const repoRoot = fileURLToPath(new URL('.', import.meta.url));

async function productionOptions() {
  const { privateViewProperties } = await import('./scripts/private-view-properties.mjs');
  const sourceDir = join(repoRoot, 'src');
  const view = join('ui', 'ObsidianT3CodeView.ts');
  const read = name => readFileSync(join(sourceDir, name), 'utf8');
  const others = readdirSync(sourceDir, { recursive: true })
    .filter(name => name.endsWith('.ts') && name !== view);
  return privateViewProperties(read(view), others.map(read).join('\n'));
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
  external: ['obsidian', 'electron', 'node:*', ...builtinModules],
  minify: production,
  ...(production ? await productionOptions() : {}),
  sourcemap: production ? false : 'external',
  treeShaking: true,
  logLevel: 'info',
});

if (production) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
