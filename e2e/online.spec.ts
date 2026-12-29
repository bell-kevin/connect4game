import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test } from '@playwright/test';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import { card, column, discs, press, score, status } from './helpers.ts';
import { Services, breakableLinks } from './services.ts';

/** Two people in two browsers that share nothing: one like a phone, one like a computer. */
const PHONE = { ...devices['Pixel 7'], viewport: { width: 427, height: 795 }, colorScheme: 'dark' as const };
const COMPUTER = devices['Desktop Chrome'];

const presence = (page: Page) => page.locator('.presence');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cut = (...pages: Page[]) => Promise.all(pages.map((p) => p.evaluate(() => (window as unknown as { cut: () => void }).cut())));

async function open(browser: Browser, services: Services, device: object): Promise<BrowserContext> {
  const context = await browser.newContext({ ...device, baseURL: test.info().project.use.baseURL });
  await context.addInitScript(breakableLinks);
  await services.serve(context);
  return context;
}

async function host(context: BrowserContext, name = ''): Promise<{ page: Page; link: string }> {
  const page = await context.newPage();
  await page.goto('./');
  await button(page, 'Online').click();
  if (name) await page.getByLabel('Your name, if you like').fill(name);
  await button(page, 'Start a game and get a link').click();
  return { page, link: await page.getByLabel('Link to the game').inputValue() };
}

/** Starts a game between a host and a guest who opens the link. */
async function meet(browser: Browser, hostDevice: object = PHONE, guestDevice: object = COMPUTER) {
  const services = new Services();
  const hosting = await open(browser, services, hostDevice);
  const joining = await open(browser, services, guestDevice);
  const { page: red, link } = await host(hosting, 'Kevin');
  const yellow = await joining.newPage();
  await yellow.goto(link);
  await expect(status(red)).toHaveText('Your turn', { timeout: 20_000 });
  await expect(status(yellow)).toHaveText("Kevin's turn");
  return { services, hosting, joining, red, yellow, link };
}

/** One disc from a player whose turn it is. */
async function tap(page: Page, n: number) {
  const before = await discs(page);
  await expect(page.locator('.board.is-open')).toBeVisible();
  await press(page, n);
  await expect.poll(() => discs(page), { intervals: [30] }).toBe(before + 1);
}

/** Each player drops their own discs, and both boards must show every one of them. */
async function play(red: Page, yellow: Page, columns: string, first: 'red' | 'yellow' = 'red') {
  let mover = first === 'red' ? red : yellow;
  for (const c of columns) {
    const before = await discs(mover);
    await expect(mover.locator('.board.is-open')).toBeVisible();
    await press(mover, Number(c));
    for (const page of [red, yellow]) await expect.poll(() => discs(page), { intervals: [30] }).toBe(before + 1);
    mover = mover === red ? yellow : red;
  }
}

test.describe('with a browser that can', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', "the test browser for WebKit can't make these connections");
  test.skip(({ isMobile }) => isMobile, 'both devices are already in here');
  test.describe.configure({ timeout: 90_000 });

  for (const [hosts, a, b] of [['the phone', PHONE, COMPUTER], ['the computer', COMPUTER, PHONE]] as const) {
    test(`two whole games, when ${hosts} hosts`, async ({ browser }) => {
      const { red, yellow } = await meet(browser, a, b);
      await expect(red.getByRole('dialog')).toHaveCount(0);
      await expect(presence(red)).toHaveText('Your friend is here.');
      await expect(presence(yellow)).toHaveText('Kevin is here.');
      // Out of turn, nothing happens.
      await press(yellow, 4);
      await yellow.waitForTimeout(300);
      expect(await discs(yellow)).toBe(0);

      await card(yellow, 2).click();
      await yellow.getByLabel('Your name, if you like').fill('Robin');
      await button(yellow, 'Save').click();
      await expect(card(red, 2)).toContainText('Robin');

      await play(red, yellow, '1122334');
      await expect(status(red)).toHaveText('You win!');
      await expect(status(yellow)).toHaveText('Kevin wins');
      for (const page of [red, yellow]) {
        await expect(page.locator('.win-ring')).toHaveCount(4);
        expect(await score(page)).toBe('1-0');
      }
      await button(yellow, 'Play again').click();
      await expect(presence(red)).toHaveText('Robin wants to play again.');
      expect(await discs(red)).toBe(7);
      await button(red, 'Play again').click();
      await expect(status(yellow)).toHaveText('Your turn');
      await expect(status(red)).toHaveText("Robin's turn");
      await play(red, yellow, '1122334', 'yellow');
      await expect(status(yellow)).toHaveText('You win!');
      expect(await score(red)).toBe('1-1');

      await button(red, 'Leave').click();
      await expect(status(yellow)).toHaveText('Kevin left the game');
      await button(yellow, 'Done').click();
      await expect(status(yellow)).toHaveText('Drop a disc in any column');
      for (const page of [red, yellow]) {
        await page.getByRole('button', { name: 'Past games' }).click();
        await expect(page.locator('.past li')).toHaveCount(2);
      }
      await expect(yellow.locator('.past li').first()).toContainText('You won');
      await expect(yellow.locator('.past li').first()).toContainText('Online against Kevin');
      await expect(yellow.locator('.past li').nth(1)).toContainText('Kevin won');
    });
  }

  test('the line dies in the middle of a game without a word, and both get back in', async ({ browser }) => {
    const { red, yellow } = await meet(browser);
    await play(red, yellow, '443');
    await cut(red, yellow);
    // Yellow drops a disc into a dead line.
    await tap(yellow, 3);
    expect(await discs(red)).toBe(3);
    await expect.poll(() => discs(red), { timeout: 30_000 }).toBe(4);
    await expect(presence(red)).toHaveText('Your friend is here.');
    await play(red, yellow, '55');
  });

  for (const who of ['red', 'yellow'] as const) {
    for (const forgetful of [false, true]) {
      test(`${who} reloads the page in the middle of a game${forgetful ? ', and the server did not notice' : ''}`, async ({ browser }) => {
        const all = await meet(browser);
        const { red, yellow } = all;
        await play(red, yellow, '4433');
        all.services.introductions.forgetful = forgetful;
        await all[who].reload();
        expect(await discs(all[who])).toBe(4);
        await expect(presence(all[who])).toHaveText(/is here/, { timeout: 40_000 });
        await expect(presence(who === 'red' ? yellow : red)).toHaveText(/is here/, { timeout: 40_000 });
        await play(red, yellow, '56');
      });
    }
  }

  test('red closes the page for a while, yellow waits, and the game goes on', async ({ browser }) => {
    const { red, yellow, hosting } = await meet(browser);
    await play(red, yellow, '4');
    await red.close();
    await expect(presence(yellow)).toHaveText(/Kevin is away/, { timeout: 25_000 });
    // It's yellow's turn, so yellow can play on meanwhile.
    await tap(yellow, 4);
    await yellow.waitForTimeout(7000);
    const back = await hosting.newPage();
    await back.goto('./');
    await expect.poll(() => discs(back), { timeout: 40_000 }).toBe(2);
    await play(back, yellow, '35');
  });

  test('a phone put away and picked up again', async ({ browser }) => {
    const { red, yellow } = await meet(browser);
    await play(red, yellow, '4');
    const show = (page: Page, state: string) => page.evaluate((s) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await show(yellow, 'hidden');
    await expect(presence(red)).toHaveText(/looking at something else/);
    await expect(card(red, 2)).toContainText('Away');
    await yellow.waitForTimeout(4000);
    await show(yellow, 'visible');
    await expect(presence(red)).toHaveText('Your friend is here.');
    await show(red, 'hidden');
    await red.waitForTimeout(4000);
    await show(red, 'visible');
    await expect(presence(yellow)).toHaveText('Kevin is here.');
    await play(yellow, red, '43');
  });

  test('the host sends the link from another app, and the browser puts the page to sleep meanwhile', async ({ browser }) => {
    const services = new Services();
    const hosting = await open(browser, services, PHONE);
    const joining = await open(browser, services, COMPUTER);
    const { page: red, link } = await host(hosting);
    // The page does nothing at all for a while, like one the phone has put to sleep.
    const asleep = red.evaluate(() => { for (const end = Date.now() + 14_000; Date.now() < end;); });
    const yellow = await joining.newPage();
    await yellow.goto(link);
    await expect(status(yellow)).toHaveText('Joining the game');
    await asleep;
    await expect(status(yellow)).toHaveText('Their turn', { timeout: 30_000 });
    await expect(status(red)).toHaveText('Your turn');
    await play(red, yellow, '44');
  });

  test('taking back a disc, with the other player saying yes and then no', async ({ browser }) => {
    const { red, yellow } = await meet(browser);
    await play(red, yellow, '4');
    await button(red, 'Undo').click();
    await expect(yellow.getByText('Your friend wants')).toHaveCount(0);
    await expect(yellow.getByText('Kevin wants to take back the last disc.')).toBeVisible();
    await button(yellow, 'Let them').click();
    await expect.poll(() => discs(red)).toBe(0);
    await expect(status(red)).toHaveText('Your turn');
    await play(red, yellow, '3');
    await button(red, 'Undo').click();
    await button(yellow, 'No').click();
    await expect(presence(red)).toHaveText('Your friend said no to taking that back.');
    await expect(button(red, 'Undo')).toBeDisabled();
    await play(yellow, red, '3');
    expect(await discs(red)).toBe(2);
  });

  test('the free server is down: it says so, keeps trying, and a running game does not mind', async ({ browser }) => {
    const services = new Services();
    services.goDown();
    const hosting = await open(browser, services, PHONE);
    const joining = await open(browser, services, COMPUTER);
    const { page: red, link } = await host(hosting);
    await red.keyboard.press('Escape');
    await expect(presence(red)).toHaveText(/Can't reach the free connection service/, { timeout: 15_000 });
    services.comeUp();
    await expect(presence(red)).toHaveText(/It starts when/, { timeout: 25_000 });
    const yellow = await joining.newPage();
    await yellow.goto(link);
    await expect(status(red)).toHaveText('Your turn', { timeout: 25_000 });
    services.goDown();
    await play(red, yellow, '4433');
    await yellow.waitForTimeout(12_000);
    await expect(presence(yellow)).toHaveText(/is here/);
    services.comeUp();
    await play(red, yellow, '56');
  });

  test('a third person, and a code with nobody behind it', async ({ browser }) => {
    const { red, yellow, services, link } = await meet(browser);
    await play(red, yellow, '4');
    const third = await (await open(browser, services, PHONE)).newPage();
    await third.goto(link);
    await expect(status(third)).toHaveText('This game has two players already', { timeout: 20_000 });
    await button(third, 'Done').click();
    await button(third, 'Online').click();
    await third.getByLabel('Got a code from someone?').fill('nope');
    await button(third, 'Join').click();
    await expect(third.getByRole('alert')).toHaveText('A code has 8 letters and numbers.');
    await third.getByLabel('Got a code from someone?').fill('abcd-2345');
    await button(third, 'Join').click();
    await expect(presence(third)).toHaveText(/Game ABCD 2345 isn't answering/, { timeout: 20_000 });
    await expect(presence(red)).toHaveText('Your friend is here.');
  });

  test('joining by typing the code, or pasting the whole link', async ({ browser }) => {
    for (const how of ['code', 'link']) {
      const services = new Services();
      const { page: red, link } = await host(await open(browser, services, COMPUTER));
      const yellow = await (await open(browser, services, PHONE)).newPage();
      await yellow.goto('./');
      await button(yellow, 'Online').click();
      const code = new URL(link).searchParams.get('join')!;
      await yellow.getByLabel('Got a code from someone?').fill(how === 'code' ? ` ${code.toLowerCase()} ` : link);
      await button(yellow, 'Join').click();
      await expect(status(red)).toHaveText('Your turn', { timeout: 20_000 });
    }
  });

  test('the same game in a second tab, and back', async ({ browser }) => {
    const { red, yellow, hosting } = await meet(browser);
    await play(red, yellow, '44');
    const second = await hosting.newPage();
    await second.goto('./');
    await expect(status(red)).toHaveText('This game is open in another tab');
    await expect.poll(() => discs(second)).toBe(2);
    await play(second, yellow, '33');
    await button(red, 'Play here').click();
    await expect(status(second)).toHaveText('This game is open in another tab');
    await expect.poll(() => discs(red)).toBe(4);
    await play(red, yellow, '55');
  });

  test('going on from another device when the first one is away', async ({ browser }) => {
    const { red, yellow, services, link } = await meet(browser);
    await play(red, yellow, '4433');
    await yellow.close();
    await expect(presence(red)).toHaveText(/is away/, { timeout: 25_000 });
    const other = await (await open(browser, services, PHONE)).newPage();
    await other.goto(link);
    await expect(status(other)).toHaveText(/is playing this game/, { timeout: 20_000 });
    await button(other, 'Play here').click();
    await expect.poll(() => discs(other), { timeout: 20_000 }).toBe(4);
    await play(red, other, '56');
  });

  test('copying the link, calling it off, and the game on this phone is still there', async ({ browser }) => {
    const context = await open(browser, new Services(), COMPUTER);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();
    await page.goto('./');
    await column(page, 4).click();
    await expect.poll(() => discs(page)).toBe(1);
    await button(page, 'Online').click();
    await button(page, 'Start a game and get a link').click();
    await button(page, 'Copy the link').click();
    await expect(button(page, 'Copied')).toBeVisible();
    const link = await page.getByLabel('Link to the game').inputValue();
    expect(link).toMatch(/^http:\/\/localhost:\d+\/connect4game\/\?join=[A-Z2-9]{8}$/);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    await button(page, 'Call it off').click();
    await expect(status(page)).toHaveText("Yellow's turn");
    expect(await discs(page)).toBe(1);
    await page.reload();
    expect(await discs(page)).toBe(1);
  });

  test('it all fits on small screens and with large text, with no accessibility findings', async ({ browser }) => {
    test.slow();
    const { red, yellow } = await meet(browser, COMPUTER, COMPUTER);
    const check = async (page: Page, what: string) => {
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.waitForTimeout(200);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map((v) => `${what}, ${colorScheme}: ${v.id} ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      }
    };
    const fits = async (page: Page, what: string) => {
      for (const [width, height, text] of [[320, 568, 1], [360, 640, 1.3], [427, 795, 1.56], [412, 915, 2], [844, 390, 1], [1366, 768, 1]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate((k) => { document.documentElement.style.fontSize = `${k * 100}%`; }, text);
        // A page behind another one draws a moment later.
        await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));
        const seen = await page.evaluate(() => {
          const all = [...document.querySelectorAll('.app :not(svg *), dialog[open], dialog[open] *')];
          return {
            wide: document.documentElement.scrollWidth - innerWidth,
            out: all.filter((e) => { const b = e.getBoundingClientRect(); return b.left < -1 || b.right > innerWidth + 1; }).map((e) => `${e.tagName}.${e.className} ${e.textContent}`),
            tall: document.documentElement.scrollHeight - innerHeight,
          };
        });
        const where = `${what} at ${width}x${height}, text ${text}`;
        expect(seen.out, where).toEqual([]);
        expect(seen.wide, where).toBeLessThanOrEqual(0);
        if (text < 1.5) expect(seen.tall, `${where}: no scrolling`).toBeLessThanOrEqual(1);
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
      await page.setViewportSize({ width: 427, height: 795 });
    };
    await fits(red, 'my turn');
    await check(red, 'my turn');
    await check(yellow, 'their turn');
    await play(red, yellow, '4');
    await button(red, 'Undo').click();
    await expect(yellow.getByText('Kevin wants to take back the last disc.')).toBeVisible();
    await fits(yellow, 'asked to let them undo');
    await check(yellow, 'asked to let them undo');
    await card(red, 1).click();
    await check(red, 'name');
    await red.keyboard.press('Escape');
    await button(red, 'Leave').click();
    await check(red, 'leave');
    await red.getByRole('dialog').getByRole('button', { name: 'Leave' }).click();
    await expect(status(yellow)).toHaveText('Kevin left the game');
    await fits(yellow, 'they left');
    await check(yellow, 'they left');
    await button(red, 'Online').click();
    await red.getByText('How it works, and what the free services see').click();
    await fits(red, 'play online');
    await check(red, 'play online');
    await button(red, 'Start a game and get a link').click();
    await fits(red, 'send the link');
    await check(red, 'send the link');
  });
});

test.describe('when the two cannot reach each other directly', () => {
  test.describe.configure({ timeout: 90_000 });

  test('the backup carries the whole game, through a reload and a relay going down', async ({ browser }) => {
    const services = new Services();
    services.introductions.blocked = true;
    const { page: red, link } = await host(await open(browser, services, {}), 'Kevin');
    const yellow = await (await open(browser, services, {})).newPage();
    await yellow.goto(link);
    await expect(status(red)).toHaveText('Your turn', { timeout: 40_000 });
    await expect(presence(yellow)).toHaveText('Kevin is here.');
    await play(red, yellow, '4433');
    await card(red, 1).click();
    await expect(red.locator('.note.after')).toContainText('connected through the backup');
    await red.keyboard.press('Escape');
    await yellow.reload();
    await expect(presence(yellow)).toHaveText('Kevin is here.', { timeout: 40_000 });
    await play(red, yellow, '55');
    services.relays.goDown();
    await tap(red, 6);
    services.relays.comeUp();
    await expect(status(yellow)).toHaveText('Kevin wins', { timeout: 40_000 });
    // Two phones that say hello every ten seconds and drop a few discs don't need many messages.
    expect(services.relays.passed).toBeLessThan(1000);
  });

  test('one browser that has no direct connections at all plays one that does', async ({ browser }) => {
    const services = new Services();
    const context = await open(browser, services, {});
    await context.addInitScript(() => {
      for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'mozRTCPeerConnection']) {
        Object.defineProperty(window, name, { value: undefined, configurable: true, writable: true });
      }
    });
    const { page: red, link } = await host(await open(browser, services, {}), 'Kevin');
    const yellow = await context.newPage();
    await yellow.goto(link);
    await expect(status(red)).toHaveText('Your turn', { timeout: 40_000 });
    await play(red, yellow, '44');
  });

  test('with every free service down, it says so and can be left', async ({ browser }) => {
    const services = new Services();
    services.goDown();
    const page = await (await open(browser, services, {})).newPage();
    await page.goto('./?join=ABCD2345');
    await expect(presence(page)).toHaveText(/Can't reach the free connection service|This browser can't play online/, { timeout: 20_000 });
    await button(page, 'Leave').click();
    await expect(status(page)).toHaveText('Drop a disc in any column');
    expect(new URL(page.url()).search).toBe('');
  });
});
