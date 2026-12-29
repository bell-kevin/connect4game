import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const column = (page: Page, n: number) => page.locator('.column').nth(n - 1);
export const status = (page: Page) => page.locator('.status');
export const card = (page: Page, n: 1 | 2) => page.locator('.player').nth(n - 1);
export const score = async (page: Page) => (await page.locator('.player-score').allInnerTexts()).join('-');

/** How many discs are on the board, going by what a screen reader is told. */
export const discs = (page: Page) =>
  page.locator('.column').evaluateAll((all) =>
    all.reduce((n, el) => {
      const inside = el.getAttribute('aria-label')!.match(/from the bottom: (.*?)(, full|, suggested|$)/);
      return n + (inside ? inside[1].split(', ').length : 0);
    }, 0));

/** Taps or clicks a column where a finger or mouse would, even when it's full or the game is over. */
export async function press(page: Page, n: number) {
  const box = (await column(page, n).boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height * 0.6] as const;
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(...at);
  else await page.mouse.click(...at);
}

/** Drops discs one after another, waiting for each to land: '44' is column 4 twice. */
export async function drop(page: Page, columns: string) {
  for (const c of columns) {
    const before = await discs(page);
    await press(page, Number(c));
    await expect.poll(() => discs(page), { intervals: [20] }).toBe(before + 1);
    // The next hand, or the result, only shows once the disc has landed.
    await expect(page.locator('.hand, .status.done').first()).toBeVisible();
  }
}
