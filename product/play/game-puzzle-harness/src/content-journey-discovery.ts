import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { waitUntil } from '@platform/ui-testing-shared/wait';
import {
  type ContentJourneyDevice,
  contentTap,
  openContentSection,
} from './content-journey-device';

const SCROLL_TO_LIST_END = 1_000_000;

export async function discoverJourneyContent(
  device: ContentJourneyDevice,
  revisionId: string
): Promise<void> {
  const target = device.ui.get(`content-published-${revisionId}`);
  const more = device.ui.get('content-more-published');
  const library = device.ui.get('content-library');
  await openContentSection(device, 'play');
  await waitUntil(
    async () => {
      if (await target.isVisible()) return true;
      if (await more.isVisible()) {
        await library.scroll('down', SCROLL_TO_LIST_END);
      }
      return false;
    },
    {
      now: wallClock.now,
      timers: wallTimers,
      timeoutMs: device.timeoutMs,
      description: `published edition ${revisionId}`,
    }
  );
  await contentTap(device, `content-published-${revisionId}`);
}
