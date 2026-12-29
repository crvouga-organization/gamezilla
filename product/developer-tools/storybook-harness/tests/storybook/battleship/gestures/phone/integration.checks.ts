import { test } from '../../../../../storybook/browser-test';
import { failureRecording } from '../../../../../storybook/recording';
import { verifyDrag } from '../checks';

const viewport = { width: 390, height: 844 };
test.use({
  viewport,
  hasTouch: true,
  contextOptions: { reducedMotion: 'no-preference' },
  video: { mode: failureRecording, size: viewport },
});

// regression: battleship-touch-hover-shifts-board
// regression: battleship-drag-mounted-document
test('Battleship board gestures: drag the Carrier from C1 to C2 and cancel interrupted placement', async ({
  page,
}, info) => {
  await verifyDrag(page, info, viewport.width);
});
