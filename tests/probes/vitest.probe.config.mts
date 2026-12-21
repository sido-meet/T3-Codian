import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Dedicated config for the coordinator verification probe suite. The regular suite
// (`vitest.config.mts`) is untouched; this one only runs the probe files.
export default defineConfig({
  resolve: {
    alias: {
      obsidian: fileURLToPath(new URL('../../tests/__mocks__/obsidian.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    setupFiles: [fileURLToPath(new URL('../../tests/setup.ts', import.meta.url))],
    include: ['tests/probes/*.probe.ts'],
  },
});
