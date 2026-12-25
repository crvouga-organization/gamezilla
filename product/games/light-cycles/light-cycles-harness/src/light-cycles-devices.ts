import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { joinViaLink } from '@product/spaces-harness/space-actions';
import {
  deviceControlStatus,
  useThisDevice,
} from '@product/spaces-harness/space-device-control-ui';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { otherDevice } from '@product/test-world-harness/other-device';
import { lightCyclesBoardId } from './light-cycles-board-view';
import {
  lightCyclesGameId,
  lightCyclesLineup,
  startedLightCycles,
} from './light-cycles-lineup';

const riding = new WeakMap<ProductHarness, Map<string, string>>();

function ridingDevice(s: ProductHarness, person: string): string {
  return riding.get(s)?.get(person) ?? person;
}

export function deviceOf(person: string, which: 'first' | 'other'): string {
  return which === 'first' ? person : otherDevice(person);
}

export const switchDevices = scenarioAction({
  name: 'switchDevices',
  act: async (s, person: string) => {
    await startedLightCycles(s);
    const from = ridingDevice(s, person);
    const to = from === person ? otherDevice(person) : person;
    const { host, count, practice } = lightCyclesLineup(s);
    if ((await lightCyclesBoardId(s, to)) === null) {
      const link = await readSpaceLink(s, host);
      if (link === null) throw new Error(`${host} has no space link`);
      await Promise.resolve(joinViaLink.act(s, to, link));
      await Promise.resolve(
        openGameSessions.act(s, to, lightCyclesGameId(count))
      );
    }
    if (practice) return;
    await Promise.resolve(useThisDevice.act(s, to));
    await pollUntil(
      s,
      async () =>
        (await deviceControlStatus(s, to)) === 'controlling' ? true : null,
      { maxMs: 5000, stepMs: 50, description: `${to} taking control` }
    );
    const devices = riding.get(s) ?? new Map<string, string>();
    devices.set(person, to);
    riding.set(s, devices);
  },
});
