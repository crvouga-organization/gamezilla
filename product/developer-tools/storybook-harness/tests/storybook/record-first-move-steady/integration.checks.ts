import { expect, test } from '../../../storybook/browser-test';
import { checkMoveMenu } from '../move-menu';

test.use({
  video: 'retain-on-failure',
  trace: 'retain-on-failure',
  hasTouch: true,
});

// regression: record-empty-well-grows-on-first-move
test('storybook integration: the phone record keeps the board still on the first move', async ({
  page,
}, info) => {
  const measured: { width: number; story: string; top: number }[] = [];
  for (const width of [320, 390]) {
    for (const story of ['opening', 'drop-a-disc']) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(
        `/iframe.html?id=screens-games-connect-four-board--${story}&viewMode=story`
      );
      await expect(page.locator('#storybook-root')).toHaveAttribute(
        'data-story-ready',
        'true'
      );
      const { boardTop } = await checkMoveMenu(
        page,
        story === 'opening' ? 0 : 2
      );
      measured.push({ width, story, top: boardTop });
      const path = info.outputPath(`first-move-${story}-${String(width)}.png`);
      await page.screenshot({ path });
      await info.attach(`first-move-${story}-${String(width)}`, {
        path,
        contentType: 'image/png',
      });
    }
  }
  await info.attach('board-tops', {
    body: JSON.stringify(measured, null, 2),
    contentType: 'application/json',
  });
  for (const width of [320, 390]) {
    const tops = measured.filter((m) => m.width === width).map((m) => m.top);
    expect(new Set(tops).size).toBe(1);
  }
});
