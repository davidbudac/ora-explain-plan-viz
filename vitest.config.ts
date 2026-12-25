import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // Let `.tsx` tests use the automatic JSX runtime without a per-file pragma.
  esbuild: { jsx: 'automatic' },
  test: {
    // Pure TypeScript tests can opt into jsdom with @vitest-environment jsdom.
    // JSX tests and benchmarks keep the browser environment by default.
    environment: 'jsdom',
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['**/*.test.ts'],
          environment: 'node',
          benchmark: { exclude: ['**/*'] },
        },
      },
      { extends: true, test: { name: 'browser', exclude: ['**/*.test.ts'] } },
    ],
    setupFiles: ['./vitest.setup.ts'],
    // Keep vitest's defaults and additionally skip agent worktree copies and
    // throwaway prototypes, which otherwise duplicate the real test files.
    exclude: [...configDefaults.exclude, '**/node_modules/**', '**/dist/**', '.claude/**', 'prototypes/**'],
  },
});
