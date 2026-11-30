import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: 'data-engine',
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    environment: 'node',
  },
});
