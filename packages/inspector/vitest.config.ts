import { defineProject } from 'vitest/config';

export default defineProject({
  esbuild: { jsx: 'automatic' },
  test: { name: 'inspector', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'], environment: 'jsdom' },
});
