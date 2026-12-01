/**
 * Re-export of `@playwright/test` for specs that live outside apps/web (tests/perf): bare imports resolve from the
 * importing file, and only apps/web has Playwright installed.
 */
export { expect, test } from '@playwright/test';
export type { Locator, Page, TestInfo } from '@playwright/test';
