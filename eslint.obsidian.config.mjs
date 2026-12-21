import { defineConfig, globalIgnores } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

// Mirrors the Obsidian community plugin scanner: lint only the plugin source code.
// Tests, scripts, docs, and tool configs are excluded the same way the scanner excludes them.
export default defineConfig([
  globalIgnores([
    'node_modules',
    'dist',
    'main.js',
    'coverage',
    '.research_repos',
    '.claude',
    '.autonomous-dev',
    'test-vault',
    'docs',
    'tests',
    'scripts',
    '**/*.mjs',
    '**/*.mts',
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: process.cwd(),
      },
    },
  },
]);
