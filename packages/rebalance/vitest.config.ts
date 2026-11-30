import { defineProject } from 'vitest/config';

export default defineProject({
  test: { name: 'rebalance', include: ['src/**/*.test.ts', 'test/**/*.test.ts'], environment: 'node' },
});
