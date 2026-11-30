import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'chart-engine', include: ['src/**/*.test.ts', 'test/**/*.test.ts'], environment: 'node' },
});
