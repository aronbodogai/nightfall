import { expect, test, type Browser, type Page } from '@playwright/test';
import type { ServerMessage } from '../../src/shared/protocol';

function track(page: Page) {
  const frames: ServerMessage[] = [];
  page.on('websocket', (socket) => {
    if (!socket.url().includes('/api/rooms/')) return;
    socket.on('framereceived', ({ payload }) => frames.push(JSON.parse(payload.toString()) as ServerMessage));
  });
  return frames;
}

async function phone(browser: Browser, locale = 'en') {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, locale });
  return context.newPage();
}

test('the How to Play walkthrough plays, pauses and jumps between scenes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'How to play' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const scenes = dialog.getByRole('group', { name: 'Scenes' });
  await expect(scenes.getByRole('button')).toHaveCount(9);
  const audio = dialog.locator('audio');
  await dialog.getByRole('button', { name: /Play/ }).click();
  await expect(dialog.getByRole('button', { name: /Pause/ })).toBeVisible();
  await expect.poll(() => audio.evaluate((element) => (element as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
  await dialog.getByRole('button', { name: /Pause/ }).click();
  await expect(audio).toHaveJSProperty('paused', true);
  await dialog.getByRole('slider', { name: 'Narration volume' }).fill('37');
  await expect(audio).toHaveJSProperty('volume', 0.37);
  await scenes.getByRole('button', { name: 'Scene 6' }).click();
  await expect(scenes.getByRole('button', { name: 'Scene 6' })).toHaveAttribute('aria-current', 'step');
  await expect(audio).toHaveAttribute('src', /s6.*\.mp3/);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // Hungarian has its own captions and no recorded narration.
  await page.getByRole('combobox', { name: 'Language' }).selectOption('hu');
  await page.getByRole('button', { name: 'Játékszabály' }).click();
  await expect(page.getByRole('dialog').locator('audio')).toHaveCount(0);
  await expect(page.getByRole('dialog').locator('.rules-caption')).not.toBeEmpty();
});

test('a Storyteller runs a full game with five phones, a spectator and a TV', async ({ browser, page: host }) => {
  const names = ['Anna', 'Bence', 'Csilla', 'Dani', 'Eszter'];
  const players = await Promise.all(names.map((_, index) => phone(browser, index === 1 ? 'hu' : 'en')));
  const watcher = await phone(browser);
  const tvContext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await tvContext.newPage();
  const streams = players.map(track);
  const audienceStreams = [track(watcher), track(tv)];
  const errors: string[] = [];
  for (const page of [host, ...players, watcher, tv]) page.on('pageerror', (error) => errors.push(error.message));
  host.on('dialog', (dialog) => void dialog.accept());

  await host.goto('/');
  await host.getByRole('button', { name: 'Create a room' }).click();
  await host.getByRole('button', { name: /I.m ready/ }).click();
  const code = (await host.locator('.code').first().textContent())!.trim();
  expect(code).toMatch(/^[A-Z]{4}$/);

  for (const [index, page] of players.entries()) {
    await page.goto(`/?room=${code}`);
    await page.getByLabel(index === 1 ? 'Neved' : 'Your name').fill(names[index]!);
    await page.getByRole('button', { name: index === 1 ? 'Csatlakozás' : 'Join', exact: true }).click();
    await page.getByRole('button', { name: index === 1 ? 'Készen állok' : /I.m ready/ }).click();
  }
  await watcher.goto(`/?room=${code}`);
  await watcher.getByRole('button', { name: 'Watch as a spectator' }).click();
  await watcher.getByRole('button', { name: /I.m ready/ }).click();
  await expect(host.getByText('Seats (5)')).toBeVisible();

  // Pair the TV.
  await host.getByRole('button', { name: 'More' }).click();
  await host.getByRole('button', { name: 'Get a TV pairing code' }).click();
  const pairing = (await host.locator('p .code').textContent())!.trim();
  await tv.goto('/tv');
  await tv.getByLabel('Room code').fill(code);
  await tv.getByLabel('Pairing code').fill(pairing);
  await tv.getByRole('button', { name: 'Pair this TV' }).click();
  await expect(tv.locator('.board.tv')).toBeVisible();
  await expect(tv.getByText(code).first()).toBeVisible();

  // Characters: random pick, deal, start.
  await host.getByRole('button', { name: 'Characters' }).click();
  await host.getByRole('button', { name: 'Random pick' }).click();
  await host.getByRole('button', { name: 'Deal' }).click();
  await host.getByRole('button', { name: 'Start the game' }).click();
  await expect(host.getByRole('heading', { name: /Night 1/ })).toBeVisible();
  for (const page of players) await expect(page.getByText(/Night 1|1\. éjszaka/).first()).toBeVisible();

  // Every phone sees only its own character.
  const anna = players[0]!;
  await anna.getByRole('button', { name: 'Character' }).click();
  await anna.getByRole('button', { name: /Tap to see your character/ }).click();
  await expect(anna.locator('.rolecard .rname')).not.toBeEmpty();

  // Night 1: walk the night order to dawn.
  const current = host.locator('[aria-current="step"]');
  while (await host.getByRole('button', { name: /Start the day/ }).count() === 0) {
    const before = (await current.textContent()) ?? '';
    await host.getByRole('button', { name: /^Next/ }).click();
    await expect(current).not.toHaveText(before);
  }
  await host.getByRole('button', { name: /Start the day/ }).click();
  await expect(host.getByRole('heading', { name: /Day 1/ })).toBeVisible();

  // Day 1: Anna asks to nominate Bence, the Storyteller accepts, three hands go up, the vote is counted.
  await host.getByRole('button', { name: 'Open nominations' }).click();
  await anna.getByRole('button', { name: 'Town' }).click();
  await anna.getByRole('button', { name: /^\d+\. Bence/ }).click();
  await anna.getByRole('button', { name: 'Nominate', exact: true }).click();
  await expect(anna.getByText(/Your nomination of Bence/)).toBeVisible();
  await host.getByRole('button', { name: 'Accept' }).click();
  await expect(tv.getByRole('heading', { name: 'Anna nominated Bence' })).toBeVisible();
  for (const page of players.slice(2)) await page.getByRole('button', { name: /Raise hand/ }).click();
  await expect(tv.locator('.votebig')).toContainText('3');
  await host.getByRole('button', { name: 'Count the vote' }).click();
  await expect(watcher.getByText(/On the block: Bence/)).toBeVisible();
  await host.getByRole('button', { name: 'End the day' }).click();
  await host.getByRole('button', { name: /Execute Bence/ }).click();

  // The random deal can make Bence the Demon. Wait for the execution to resolve
  // before switching tabs: either Good already won or Night 2 just started.
  const nightTwo = host.getByRole('heading', { name: /Night 2/ });
  const revealed = watcher.getByRole('heading', { name: 'Characters', exact: true });
  await expect.poll(async () => await nightTwo.isVisible() || await revealed.isVisible()).toBe(true);
  const declare = await nightTwo.isVisible();
  await host.getByRole('button', { name: 'More' }).click();
  if (declare) await host.getByRole('button', { name: 'Good wins' }).click();
  await expect.poll(() => audienceStreams[0]!.some(frame => frame.type === 'view' && frame.view.kind === 'audience' && frame.view.winner === 'good')).toBe(true);
  for (const page of [anna, watcher, tv]) await expect(page.getByRole('heading', { name: 'Characters', exact: true })).toBeVisible();
  await expect(host.getByRole('button', { name: 'Export replay' })).toBeVisible();

  // Before the end, no phone or audience screen received another player's character or the grimoire.
  for (const [index, frames] of streams.entries()) {
    const views = frames.flatMap((frame) => frame.type === 'view' ? [frame.view] : []);
    expect(views.length, `${names[index]} got views`).toBeGreaterThan(0);
    for (const view of views) {
      expect(view.kind).toBe('player');
      if (view.kind !== 'player') continue;
      if (view.phase !== 'over') expect(view.reveal).toBeNull();
      expect(view.seats.every((seat) => !('role' in seat) && !('alignment' in seat))).toBe(true);
      expect(JSON.stringify(view)).not.toMatch(/"fakeRole"|"grimoire"|"players":\{/);
    }
  }
  for (const frames of audienceStreams) {
    for (const frame of frames) if (frame.type === 'view') expect(frame.view.kind).toBe('audience');
  }
  expect(errors).toEqual([]);
});
