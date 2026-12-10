import { devices, expect, test } from '@playwright/test';
import { closeAll, errorsOf, newPlayer, roomOf } from './helpers.ts';

test.afterEach(closeAll);

test('practice match starts and the kite flies', async ({ browser }) => {
  const page = await newPlayer(browser, 'Mya');
  await page.click('[data-mode="practice"]');
  await page.click('[data-act="practice"]');
  await expect.poll(async () => (await roomOf(page)).phase).toBe('playing');
  await page.keyboard.down('ShiftLeft');
  await page.waitForTimeout(2500);
  await page.keyboard.up('ShiftLeft');
  const len = await page.evaluate(() => {
    const g = (window as unknown as { game: { lastSnap: { kites: [string, number, number, number][] }; me: string } }).game;
    return g.lastSnap.kites.find((k) => k[0] === g.me)![3];
  });
  expect(len).toBeGreaterThan(20);
  expect(errorsOf(page)).toEqual([]);
});

test('friends can make a room, join it and switch team mid-match', async ({ browser }) => {
  const host = await newPlayer(browser, 'Mya');
  await host.click('[data-mode="friends"]');
  await host.click('[data-set="teamSize:2"]');
  await host.click('[data-bots="1"]');
  await host.click('[data-act="create"]');
  await expect(host.locator('.code-big')).toBeVisible();
  const code = (await host.textContent('.code-big'))!.trim();
  const guest = await newPlayer(browser, 'Su');
  await guest.click('[data-mode="friends"]');
  await guest.click('[data-ftab="join"]');
  await guest.fill('#code', code);
  await guest.click('.modal [data-team="red"]');
  await guest.click('[data-act="join"]');
  await expect.poll(async () => (await roomOf(host)).humans.length).toBe(2);
  await host.click('[data-act="start"]');
  await expect.poll(async () => (await roomOf(guest)).phase).toBe('playing');
  await host.keyboard.press('Escape');
  await host.click('[data-act="switch"]');
  await expect.poll(async () => (await roomOf(host)).myTeam).toBe('red');
  await expect.poll(async () => (await roomOf(guest)).size).toBe(4);
  expect([...errorsOf(host), ...errorsOf(guest)]).toEqual([]);
});

test('two strangers on quick play land in the same room', async ({ browser }) => {
  const tag = Math.random().toString(36).slice(2, 6);
  const a = await newPlayer(browser, `Mya${tag}`, { place: 'bagan' });
  await a.click('[data-act="quick"]');
  await expect.poll(async () => (await roomOf(a)).phase).toBe('playing');
  const b = await newPlayer(browser, `Su${tag}`, { place: 'putao' });
  await b.click('[data-act="quick"]');
  await expect.poll(async () => (await roomOf(b)).phase).toBe('playing');
  const [ra, rb] = [await roomOf(a), await roomOf(b)];
  expect(rb.code).toBe(ra.code);
  expect(rb.humans).toEqual(expect.arrayContaining([`Mya${tag}`, `Su${tag}`]));
});

test('sideways phones keep the middle of the view clear', async ({ browser }) => {
  const page = await newPlayer(browser, 'Mya', { device: devices['iPhone 13 landscape'] });
  await page.locator('[data-mode="bot"]').click();
  await page.locator('.modal [data-act="solo"]').click();
  await expect.poll(async () => (await roomOf(page)).phase).toBe('playing');
  await page.evaluate(() => {
    const h = (window as unknown as { game: { hud: { setTouching(on: boolean): void; cheer(a: string, b: string, k: string): void } } }).game.hud;
    h.setTouching(true);
    h.cheer('ပြတ်ပြီဟေ့!', 'CUT! +100', 'win');
  });
  await page.waitForTimeout(400);
  const covered = await page.evaluate(() => {
    const W = innerWidth;
    const H = innerHeight;
    const zone = { l: W * 0.25, r: W * 0.75, t: H * 0.15, b: H * 0.72 };
    let area = 0;
    document.querySelectorAll('#hud > *').forEach((el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (!r.width || st.display === 'none' || +st.opacity === 0 || (el as HTMLElement).hidden || el.classList.contains('hud-pointer')) return;
      const ix = Math.max(0, Math.min(r.right, zone.r) - Math.max(r.left, zone.l));
      const iy = Math.max(0, Math.min(r.bottom, zone.b) - Math.max(r.top, zone.t));
      area += ix * iy;
    });
    return area / ((zone.r - zone.l) * (zone.b - zone.t));
  });
  expect(covered).toBeLessThan(0.15);
});
