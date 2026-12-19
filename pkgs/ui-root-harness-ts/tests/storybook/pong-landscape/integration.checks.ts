import { expect, test } from '../../../storybook/browser-test';
import { openPong, recordPong } from '../pong-overhaul/evidence';
import { logSummary, logVideo } from '../pong-overhaul/log-evidence';

test.use({ video: 'retain-on-failure', trace: 'retain-on-failure' });

// regression: pong-landscape-court-overflows-window
// regression: pong-landscape-court-below-fold-on-load
// regression: pong-landscape-court-under-floor
test('storybook integration: pong-overhaul landscape court and the points fit after keyboard focus', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openPong(page, 'paddle-movement');
  const court = page.getByRole('application', { name: 'Pong court' });
  const firstView = await court.evaluate((element) => ({
    bottom: element.getBoundingClientRect().bottom,
    height: innerHeight,
  }));
  expect(firstView.bottom).toBeLessThanOrEqual(firstView.height);
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press('Tab');
    if (await court.evaluate((element) => element === document.activeElement))
      break;
  }
  await expect(court).toBeFocused();
  const fit = await court.evaluate((element) => {
    const frame = element.parentElement?.parentElement;
    const scoreboard = frame?.querySelector('[data-testid$="-scoreboard"]');
    if (!scoreboard) throw new Error("Missing the court's scoreboard");
    const seats = [
      ...document.querySelectorAll('[data-component="GamePlayerChip"]'),
    ].filter((seat) => seat.getClientRects().length > 0).length;
    const play = element.getBoundingClientRect();
    const scores = ['first', 'second'].map((side) => {
      const score = scoreboard.querySelector(
        `[data-testid$="-court-score-${side}"]`
      );
      if (!score) throw new Error(`Missing the ${side} score`);
      const { x, y, width, height, bottom, right } =
        score.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return {
        visible:
          x >= 0 &&
          y >= 0 &&
          width > 0 &&
          height > 0 &&
          right <= innerWidth &&
          bottom <= play.top,
        unobstructed: hit !== null && score.contains(hit),
      };
    });
    return {
      viewport: { width: innerWidth, height: innerHeight },
      scores,
      court: { top: play.top, bottom: play.bottom, height: play.height },
      seats,
    };
  });
  await info.attach(`landscape-fit-dark`, {
    body: JSON.stringify(fit, null, 2),
    contentType: 'application/json',
  });
  logSummary('PONG_FIT', { ...fit });
  await recordPong(page, info, `landscape-focus-dark`);
  for (const score of fit.scores) {
    expect(score.visible).toBe(true);
    expect(score.unobstructed).toBe(true);
  }
  expect(fit.seats).toBeGreaterThan(0);
  expect(fit.court.bottom).toBeLessThanOrEqual(fit.viewport.height);
  expect(fit.court.height).toBeGreaterThan(0);

  await logVideo(page, 'landscape-focus');
});
