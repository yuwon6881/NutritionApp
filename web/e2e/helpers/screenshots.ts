import type { Locator, Page } from '@playwright/test';

/**
 * Debug screenshots are opt-in (`NUTRITION_SAVE_SCREENSHOTS=1`) so routine local and CI
 * runs do not spend minutes encoding hundreds of uncompared PNGs to disk.
 */
export const saveDebugScreenshots = process.env.NUTRITION_SAVE_SCREENSHOTS === '1';

export async function debugScreenshot(
  target: Page | Locator,
  options: Parameters<Page['screenshot']>[0] & Parameters<Locator['screenshot']>[0]
) {
  if (!saveDebugScreenshots) return;
  await target.screenshot(options as never);
}
