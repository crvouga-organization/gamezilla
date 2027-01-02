// @io-wall-ok timers
import {
  BROWSER_FAILURE_LAYOUT,
  browserFailureLog,
  browserFailureSummary,
  readBrowserStorageEvidence,
} from '@apps/stack/browser-failure-summary';
import { readSyncResponseEvidence } from '@apps/stack/browser-network-evidence';
import type { LiveDevices } from '@apps/stack/live-journey-devices';
import { wallTimers } from '@platform/clock-shared/wall-timers';

export async function printBrowserState(devices: LiveDevices): Promise<void> {
  const details: string[] = [];
  const summaries: string[] = [];
  for (const [name, current] of [
    ['host', devices.host],
    ['peer', devices.guest],
    ...devices.previousPeers.map(
      (device, index) => [`earlier peer ${index + 1}`, device] as const
    ),
  ] as const) {
    if (current !== null) {
      const storage = await readBrowserStorageEvidence(
        (script) => current.view.evaluate(script),
        wallTimers
      );
      summaries.push(`browser failure storage (${name}): ${String(storage)}`);
    }
    const layout = await current?.view
      .evaluate(BROWSER_FAILURE_LAYOUT)
      .catch((error: unknown) => {
        summaries.push(
          `browser failure geometry error (${name}): ${String(error)}`
        );
        return null;
      });
    if (layout !== null && layout !== undefined)
      summaries.push(`browser failure geometry (${name}): ${String(layout)}`);
    const html = await current?.driver
      .snapshotHtml()
      .catch((error: unknown) => {
        summaries.push(
          `browser failure snapshot error (${name}): ${String(error)}`
        );
        return null;
      });
    if (typeof html === 'string')
      summaries.push(
        `browser failure state (${name}): ${browserFailureSummary(html)}`
      );
    if (current !== null) {
      const transport = [...current.network];
      const responses = await readSyncResponseEvidence(current.view, transport);
      details.push(
        `browser failure transport (${name}): ${[...transport, ...responses].join('\n')}`
      );
      details.push(
        `browser failure console (${name}): ${current.console.slice(-40).join('\n')}`
      );
    }
  }
  console.error(browserFailureLog(details, summaries));
}
