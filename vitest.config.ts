import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    {
      // Bun imports a `.txt` asset as its text (`with { type: 'text' }`); Vite ignores import attributes, so the
      // tests get the same string this way.
      name: 'text-asset',
      enforce: 'pre',
      load: (id) => (id.endsWith('.txt') ? `export default ${JSON.stringify(readFileSync(id, 'utf8'))}` : null)
    }
  ],
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    reporters: ['tree'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'html'],
      reportsDirectory: 'reports/coverage',
      include: ['src/**/*.ts'],
      // The source-mirror helper is vendored byte for byte from ki-agent-backpack's ki-repo-kb, under a frozen receipt,
      // so it can neither lose an unreachable guard nor carry a v8 ignore here: its `match[1] ?? ''` fallback is
      // unreachable because the capture group is mandatory. Its behaviour stays pinned by source-mirrors.test.ts.
      exclude: ['src/**/*.test.ts', 'src/tests/**', 'src/core/kb/source-mirrors.ts'],
      thresholds: {
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100
      }
    }
  }
})
