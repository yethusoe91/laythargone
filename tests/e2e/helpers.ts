import type { Browser, BrowserContext, Page } from '@playwright/test';

const open: BrowserContext[] = [];

export async function closeAll(): Promise<void> {
  await Promise.all(open.splice(0).map((c) => c.close()));
}

export async function newPlayer(browser: Browser, name: string, opts: { place?: string; viewport?: { width: number; height: number }; device?: Record<string, unknown> } = {}): Promise<Page> {
  const ctx = await browser.newContext({ viewport: opts.viewport ?? { width: 1100, height: 680 }, ...(opts.device ?? {}) });
  open.push(ctx);
  await ctx.addInitScript(() => {
    localStorage.setItem('installHidden', '1');
    localStorage.setItem('tipsSeen', '["letout","cut","wind","voice"]');
    localStorage.setItem('practiced', '1');
    sessionStorage.setItem('rotateSeen', '1');
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors: string[] }).errors = errors;
  await page.goto('/?debug');
  if (opts.place) await page.click(`[data-place="${opts.place}"]`, { force: true });
  await page.click('[data-act="toName"]', { force: true });
  await page.fill('#name', name);
  await page.click('[data-act="toKite"]', { force: true });
  await page.click('[data-act="toPlay"]', { force: true });
  return page;
}

export const errorsOf = (page: Page) => (page as Page & { errors: string[] }).errors;

export const roomOf = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { game: { room: { code: string; phase: string; settings: { location: string }; players: { id: string; name: string; team: string; bot: boolean }[] }; me: string } }).game;
    if (!g?.room) return { code: '', phase: 'none', place: '', myTeam: '', humans: [] as string[], size: 0 };
    const me = g.room.players.find((p) => p.id === g.me)!;
    return { code: g.room.code, phase: g.room.phase, place: g.room.settings.location, myTeam: me?.team ?? '', humans: g.room.players.filter((p) => !p.bot).map((p) => p.name), size: g.room.players.length };
  });
