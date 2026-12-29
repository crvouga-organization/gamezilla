import { expect, test } from '../../../storybook/browser-test';
import {
  observeQuoridorInput,
  recordQuoridorState,
  warmQuoridorStory,
} from './evidence';
import { exerciseQuoridorNativeInput } from './native-input';
import { quoridorSweeps } from './sweeps';

test.use({
  hasTouch: true,
});

for (const { title, variant, width, journeys } of quoridorSweeps())
  test(title, async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.setViewportSize({
      width,
      height: width === 390 ? 844 : 1024,
    });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await observeQuoridorInput(page);
    await warmQuoridorStory(page, `screens-games-quoridor-${variant}--opening`);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', {
      rate: width === 390 ? 4 : 1,
    });
    for (const journey of journeys)
      await test.step(`${variant}: ${journey}`, async () => {
        await recordQuoridorState(
          page,
          info,
          `screens-games-quoridor-${variant}--${journey}`
        );
        if (journey === 'opening')
          await exerciseQuoridorNativeInput(page, info);
      });
    expect(errors).toEqual([]);
  });
