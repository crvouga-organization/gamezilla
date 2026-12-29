import type { Clock, Timers } from '@platform/clock-shared/types';
import type { BrowserCall } from './remote-browser-driver';

export const PAGE_ANSWERS_MS = 300;
const LOOK_AGAIN_MS = 16;
const MOST_LOOKS = 100;

const PRESSES: ReadonlySet<string> = new Set([
  'tap',
  'tapAt',
  'drag',
  'key',
  'input',
  'clear',
  'selectFile',
]);

export type LookAfterPress = (
  call: BrowserCall,
  run: () => Promise<unknown>
) => Promise<unknown>;

function actsOnThePage(call: BrowserCall): boolean {
  return call.target !== 'view' && PRESSES.has(call.method);
}

function asksWhetherShown(call: BrowserCall): boolean {
  return call.target !== 'view' && call.method === 'isVisible';
}

export function lookAfterPress(clock: Clock, timers: Timers): LookAfterPress {
  let answeredBy = 0;
  const pause = () =>
    new Promise<void>((resolve) => {
      timers.setTimeout(resolve, LOOK_AGAIN_MS);
    });

  async function press(run: () => Promise<unknown>): Promise<unknown> {
    try {
      return await run();
    } finally {
      answeredBy = clock.now() + PAGE_ANSWERS_MS;
    }
  }

  async function look(run: () => Promise<unknown>): Promise<unknown> {
    for (let looks = 1; looks < MOST_LOOKS; looks += 1) {
      const shown = await run();
      if (shown !== false || clock.now() >= answeredBy) return shown;
      await pause();
    }
    return run();
  }

  return (call, run) => {
    if (actsOnThePage(call)) return press(run);
    return asksWhetherShown(call) ? look(run) : run();
  };
}
