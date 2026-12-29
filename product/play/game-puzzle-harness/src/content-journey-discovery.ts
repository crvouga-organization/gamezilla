import { wallClock, wallTimers } from '@platform/clock-shared/wall';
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
  let last = '';
  const began = wallClock.now();
  await waitUntil(
    async () => {
      const facts = JSON.stringify({ target: await target.isVisible(), more: await more.isVisible(), box: await target.layout().catch(() => 'none'), endBox: await device.ui.get('content-published-end').layout().catch(() => 'none'), text: (await library.text().catch(() => ''))?.slice(-90) });
      if (facts !== last) { last = facts; console.log('DISCOVER', new Date().toISOString(), wallClock.now() - began, facts); }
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
