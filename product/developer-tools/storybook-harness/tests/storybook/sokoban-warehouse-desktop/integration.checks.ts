import { test } from '../../../storybook/browser-test';
import { failureRecording } from '../../../storybook/recording';
import { inspectWarehouse } from '../sokoban-warehouse/inspect-warehouse';

const viewport = { width: 1440, height: 900 };
test.use({
  viewport,
  hasTouch: false,
  video: { mode: failureRecording, size: viewport },
});

test('storybook integration: Sokoban desktop wheel passthrough, keyboard push and undo', async ({
  page,
}, info) => {
  await inspectWarehouse(page, info, 'desktop');
});
