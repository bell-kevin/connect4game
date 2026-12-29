import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

/** A full board with no four in a row. */
const DRAW = '557711322411616641762543265354737224356734';

const column = (page: Page, n: number) => page.locator('.column').nth(n - 1);
const status = (page: Page) => page.locator('.status');
const card = (page: Page, n: 1 | 2) => page.locator('.player').nth(n - 1);
const score = async (page: Page) => (await page.locator('.player-score').allInnerTexts()).join('-');

/** How many discs are on the board, going by what a screen reader is told. */
const discs = (page: Page) =>
  page.locator('.column').evaluateAll((all) =>
    all.reduce((n, el) => {
      const inside = el.getAttribute('aria-label')!.match(/from the bottom: (.*?)(, full|, suggested|$)/);
      return n + (inside ? inside[1].split(', ').length : 0);
    }, 0));

/** Taps or clicks a column where a finger or mouse would, even when it's full or the game is over. */
async function press(page: Page, n: number) {
  const box = (await column(page, n).boundingBox())!;
  const at = [box.x + box.width / 2, box.y + box.height * 0.6] as const;
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await page.touchscreen.tap(...at);
  else await page.mouse.click(...at);
}

/** Drops discs one after another, waiting for each to land: '44' is column 4 twice. */
async function drop(page: Page, columns: string) {
  for (const c of columns) {
    const before = await discs(page);
    await press(page, Number(c));
    await expect.poll(() => discs(page), { intervals: [20] }).toBe(before + 1);
    // The next hand, or the result, only shows once the disc has landed.
    await expect(page.locator('.hand, .status.done').first()).toBeVisible();
  }
}

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  (page as Page & { problems?: string[] }).problems = problems;
  await page.goto('./');
});

test.afterEach(async ({ page }) => {
  expect((page as Page & { problems?: string[] }).problems).toEqual([]);
});

for (const [name, moves] of [['across', '1122334'], ['up', '4545454'], ['diagonal, rising', '12233434414'], ['diagonal, falling', '76655454474']]) {
  test(`a win ${name}`, async ({ page }) => {
    await drop(page, moves.slice(0, -1));
    await expect(status(page)).toHaveText("Red's turn");
    await drop(page, moves.at(-1)!);
    await expect(status(page)).toHaveText('Red wins!');
    await expect(page.locator('.win-ring')).toHaveCount(4);
    expect(await score(page)).toBe('1-0');
    // The board is finished: another tap does nothing.
    await press(page, 7);
    await page.waitForTimeout(200);
    expect(await discs(page)).toBe(moves.length);
  });
}

test('yellow can win too', async ({ page }) => {
  await drop(page, '1212127');
  await expect(status(page)).toHaveText("Yellow's turn");
  await drop(page, '2');
  await expect(status(page)).toHaveText('Yellow wins!');
  expect(await score(page)).toBe('0-1');
});

test('a full board with no four in a row is a draw', async ({ page }) => {
  test.slow();
  await drop(page, DRAW);
  await expect(status(page)).toHaveText("It's a draw!");
  await expect(page.locator('.win-ring')).toHaveCount(0);
  expect(await score(page)).toBe('0-0');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(status(page)).toHaveText('Drop a disc in any column');
  expect(await discs(page)).toBe(0);
});

test('a full column says so and keeps the turn', async ({ page }) => {
  await drop(page, '444444');
  await press(page, 4);
  await expect(status(page)).toHaveText('Column 4 is full');
  expect(await discs(page)).toBe(6);
  await expect(status(page)).toHaveText("Red's turn");
  await drop(page, '1');
  await expect(status(page)).toHaveText("Yellow's turn");
});

test('two quick taps drop one disc, not one for each player', async ({ page }) => {
  await column(page, 4).evaluate((el: HTMLButtonElement) => {
    const box = el.getBoundingClientRect();
    const at = { clientX: box.x + 20, clientY: box.y + 100, pointerId: 1, isPrimary: true, bubbles: true, button: 0, pointerType: 'mouse' };
    for (let i = 0; i < 2; i++) {
      el.dispatchEvent(new PointerEvent('pointerup', at));
      el.click();
    }
  });
  await page.waitForTimeout(700);
  expect(await discs(page)).toBe(1);
  await expect(status(page)).toHaveText("Yellow's turn");
});

test('undo and redo, also after a win', async ({ page }) => {
  await drop(page, '1122334');
  expect(await score(page)).toBe('1-0');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(status(page)).toHaveText("Red's turn");
  expect(await score(page)).toBe('0-0');
  expect(await discs(page)).toBe(6);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(status(page)).toHaveText('Red wins!');
  expect(await score(page)).toBe('1-0');
});

test('undo while the disc is still falling', async ({ page }) => {
  await drop(page, '4');
  await press(page, 4);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForTimeout(600);
  expect(await discs(page)).toBe(1);
  await expect(status(page)).toHaveText("Yellow's turn");
});

test('several games: names, score, who starts, past games and replay', async ({ page }) => {
  test.slow();
  await card(page, 1).click();
  await page.getByLabel("Red player's name").fill('Sam');
  await page.getByLabel("Yellow player's name").fill('Alex');
  await page.getByRole('button', { name: 'Save' }).click();
  await drop(page, '1122334');
  await expect(status(page)).toHaveText('Sam wins!');
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(card(page, 2)).toContainText('Your turn');
  await drop(page, '1122334');
  await expect(status(page)).toHaveText('Alex wins!');
  expect(await score(page)).toBe('1-1');

  await page.getByRole('button', { name: 'Past games' }).click();
  await expect(page.locator('.past li')).toHaveCount(2);
  await expect(page.locator('.past li').first()).toContainText('Alex won');
  await page.locator('.past button').nth(1).click();
  await expect(page.locator('.replay-text')).toHaveText('Disc 7 of 7: Sam, column 4');
  await page.getByRole('button', { name: 'One disc back' }).click();
  await expect(page.locator('.replay-text')).toHaveText('Disc 6 of 7: Alex, column 3');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('hold, slide to another column and let go', async ({ page }) => {
  const box = (await page.locator('.board').boundingBox())!;
  const at = (n: number) => box.x + (box.width * (22 + (n - 0.5) * 100)) / 744;
  const y = box.y + box.height / 2;
  await page.mouse.move(at(1), y);
  await page.mouse.down();
  await page.mouse.move(at(6), y, { steps: 5 });
  await page.mouse.up();
  await expect(column(page, 6)).toHaveAttribute('aria-label', /Red/);
  await expect(status(page)).toHaveText("Yellow's turn");
  // Sliding off the board and letting go there changes nothing.
  await page.mouse.move(at(2), y);
  await page.mouse.down();
  await page.mouse.move(at(2), Math.max(1, box.y - 100), { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(await discs(page)).toBe(1);
});

test('closing the page keeps the game', async ({ page }) => {
  await drop(page, '4453');
  await page.reload();
  expect(await discs(page)).toBe(4);
  await expect(status(page)).toHaveText("Red's turn");
  await drop(page, '1');
});

test('the whole game with only a keyboard', async ({ page }) => {
  await column(page, 4).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(column(page, 3)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText("Yellow's turn");
  for (const key of ['3', '4', '4', '5', '5', '6']) {
    const before = await discs(page);
    await page.keyboard.press(key);
    await expect.poll(() => discs(page)).toBe(before + 1);
    await expect(page.locator('.hand, .status.done').first()).toBeVisible();
  }
  await expect(status(page)).toHaveText('Red wins!');
  await page.keyboard.press('u');
  await expect(status(page)).toHaveText("Red's turn");
});

test('against the computer: a full game, with a hint', async ({ page }) => {
  test.slow();
  await page.getByRole('button', { name: 'New game' }).click();
  await page.getByRole('button', { name: 'Computer', exact: true }).click();
  await page.getByRole('button', { name: /^Expert/ }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Hint' }).click();
  await expect(status(page)).toHaveText('Try column 4');
  for (let turn = 0; turn < 21; turn++) {
    await expect(status(page)).toHaveText(/Your turn|Try column|Drop a disc|wins|win!|draw/, { timeout: 10_000 });
    if (/win|draw/.test(await status(page).innerText())) break;
    const before = await discs(page);
    // Always the first column with room: the computer should win quickly.
    for (let n = 1; n <= 7; n++) {
      if ((await column(page, n).getAttribute('aria-disabled')) === 'false') { await press(page, n); break; }
    }
    await expect.poll(() => discs(page), { timeout: 10_000 }).toBeGreaterThan(before);
  }
  await expect(status(page)).toHaveText('The computer wins');
  expect(await score(page)).toBe('0-1');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(status(page)).toHaveText('Your turn');
});

test('it opens again with no connection', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', "the test browser's offline switch also stops saved copies in WebKit");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await drop(page, '44');
  await context.setOffline(true);
  await page.reload();
  expect(await discs(page)).toBe(2);
  await drop(page, '3');
});

test('with less motion switched on, discs are simply there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await drop(page, '1122334');
  await expect(status(page)).toHaveText('Red wins!');
  await expect(page.locator('.confetti')).toHaveCount(0);
});

test('nothing sticks out or gets cut off, on small screens and with large text', async ({ page }) => {
  for (const [width, height, text] of [[320, 568, 1], [360, 640, 1], [427, 795, 1], [427, 795, 1.56], [412, 915, 2], [820, 1180, 1], [844, 390, 1], [1366, 768, 1]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate((k) => { document.documentElement.style.fontSize = `${k * 100}%`; }, text);
    const seen = await page.evaluate(() => {
      const board = document.querySelector('.board')!.getBoundingClientRect();
      const boxes = [...document.querySelectorAll('.player, .action, .icon-button, .board')].map((e) => e.getBoundingClientRect());
      return {
        wide: document.documentElement.scrollWidth - innerWidth,
        out: boxes.filter((b) => b.left < -1 || b.right > innerWidth + 1).length,
        column: board.width * (100 / 744),
        tall: document.documentElement.scrollHeight - innerHeight,
      };
    });
    const where = `${width}x${height} text ${text}`;
    expect(seen.wide, where).toBeLessThanOrEqual(0);
    expect(seen.out, where).toBe(0);
    expect(seen.column, `${where}: columns wide enough for a thumb`).toBeGreaterThan(36);
    if (text < 2) expect(seen.tall, `${where}: no scrolling`).toBeLessThanOrEqual(1);
  }
});

test('no accessibility findings, light and dark, in every box', async ({ page }) => {
  test.slow();
  const check = async (what: string) => {
    // Colors are only right once everything has stopped moving.
    await page.waitForTimeout(200);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => `${what}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  };
  await drop(page, '1122334');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await check(`${colorScheme}, the board`);
    for (const name of ['Past games', 'How to play', 'Settings', 'Replay']) {
      await page.getByRole('button', { name }).click();
      await check(`${colorScheme}, ${name}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  }
  await page.getByRole('button', { name: 'Play again' }).click();
  await page.getByRole('button', { name: 'New game' }).click();
  await check('New game');
  await page.getByRole('button', { name: 'Computer', exact: true }).click();
  await check('New game, computer');
});
