// @ts-check
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**', '**/coverage/**', 'server/**', 'sample-data/**', 'tools/research/**',
      '**/node_modules/**', '.claude/**', '**/playwright-report/**', '**/test-results/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['chart.js', 'echarts', 'highcharts', 'recharts', 'plotly*', 'vega*', '@nivo/*', '@visx/*', 'apexcharts', 'victory*'], message: 'No charting libraries: use @chartmaker/chart-engine.' },
          { group: ['openai', '@anthropic-ai/*', '@google/generative-ai', 'langchain*', '@tensorflow/*', 'onnxruntime*'], message: 'No AI/ML libraries anywhere in the app.' },
        ],
      }],
    },
  },
);
