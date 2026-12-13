import { expect, test, type Locator } from '@playwright/test';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, locale: 'en', serviceWorkers: 'block' });

async function checkTargets(root: Locator) {
  // The wrapping label, not just the checkbox glyph, is clickable.
  const small = await root.locator('button, select, a, input:not([type=checkbox]), label.check, summary').evaluateAll(elements =>
    elements.flatMap(el => {
      const { width, height } = el.getBoundingClientRect();
      return width && height && Math.min(width, height) < 44
        ? [`${el.getAttribute('aria-label') || el.textContent}: ${width}×${height}`] : [];
    }));
  expect.soft(small).toEqual([]);
}

test('phone controls fit, retain their labels and meet touch and contrast targets', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!);
  await page.route('**/*', route => new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
  await page.routeWebSocket(url => url.host !== origin.host, socket => socket.close());
  await page.goto('/');
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
  await expect(button('How to play')).toBeVisible();
  await checkTargets(page.locator('body'));
  await button('How to play').tap();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await checkTargets(dialog);
  await page.keyboard.press('Escape');
  await button('Create a room').tap();
  await button(/I.m ready/).tap();
  await button('Characters').tap();
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 740 });
    await expect.soft(button('More')).toBeInViewport({ ratio: 1, timeout: 1000 });
    expect.soft(await page.locator('nav').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  }
  for (const theme of ['light', 'dark']) {
    if (await page.locator('html').getAttribute('data-theme') !== theme) await button(/theme/i).tap();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await button('Import a script').tap();
    const author = dialog.locator('.scriptbtn span').first();
    await expect(author).toBeVisible();
    const contrast = await author.evaluate(el => {
      const rgb = (color: string) => color.match(/\d+/g)!.map(Number);
      const luminance = (channels: number[]) => channels.reduce((sum, channel, index) => {
        const v = channel / 255;
        return sum + [0.2126, 0.7152, 0.0722][index]! * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      }, 0);
      const style = getComputedStyle(el);
      const bg = rgb(getComputedStyle(el.closest('button')!).backgroundColor);
      const fg = rgb(style.color).map((c, i) => bg[i]! + Number(style.opacity) * (c - bg[i]!));
      const a = luminance(bg), b = luminance(fg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect.soft(contrast, theme).toBeGreaterThanOrEqual(4.5);
    if (theme === 'light') await page.keyboard.press('Escape');
  }
  await button('Trouble Brewing').tap();
  const chef = button('About Chef');
  await expect(chef).toBeVisible();
  await expect.soft(chef).toHaveText('Chef', { timeout: 1000 });
  await checkTargets(page.locator('body'));
});
