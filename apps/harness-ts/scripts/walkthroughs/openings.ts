// @io-wall-ok process clock
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { appBooted } from '@libs/runtime-harness-ts/anonymous-gestures';
import { openTab } from '@libs/runtime-harness-ts/journey-gestures';
import { movedScreens } from '@libs/runtime-harness-ts/moved-screens';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import type {
  Director,
  Plan,
  Player,
} from '@libs/walkthrough-harness-ts/director';
import { journey } from '@pkgs/experience-harness-ts/catalog';
import { expect } from '@playwright/test';
import * as z from 'zod';
import { open } from './actions/people';
import { root } from './environment';

const inventory = z.object({
  paths: z.array(z.string().regex(/^\/(?!\/)/)).min(1),
  observer: z.string().min(1),
});
const observation = z.object({
  documentStartedAt: z.number(),
  settled: z.boolean(),
  moved: z.array(z.string()),
  layoutShift: z.number(),
});
function screenInventory() {
  const result = execFileSync(
    'bun',
    [
      '-e',
      `
 import { liveScreenPaths } from './src/live-screen-paths';
 import { screenOpeningObserverScript } from './src/screen-opening-frames';
 console.log(JSON.stringify({paths:await liveScreenPaths(),observer:screenOpeningObserverScript()}));
 `,
    ],
    { cwd: join(root, 'apps/product-ts'), encoding: 'utf8' }
  );
  return inventory.parse(JSON.parse(result));
}
async function readOpening(a: Player) {
  const value: unknown = await a.page.evaluate(
    'globalThis.__observedScreenOpening?.()'
  );
  return observation.parse(value);
}
async function measure(a: Player, path: string) {
  await a.verify('Settled with zero layout shift', async () => {
    const before = await a.page.evaluate(() => performance.timeOrigin);
    await a.goto(path);
    if (path === '/space/sample') await a.see(H.spaceNotFound);
    await expect
      .poll(
        async () => {
          const current = await readOpening(a);
          return current.documentStartedAt !== before && current.settled;
        },
        {
          timeout: 20000,
          message: 'Wait for a new, settled document at ' + path,
        }
      )
      .toBe(true);
    const seen = await readOpening(a);
    expect(movedScreens([{ ...seen, path }])).toEqual([]);
    return `${path + ' · settled · '}${seen.layoutShift}` + ' layout shift';
  });
}
export async function checkLobbyNavigation(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['search', 'Navigation', 'A'],
    'Open Search from the guest lobby',
    'The guest can reach the search field',
    async () => {
      await openTab(a.ui, H.tabSearch);
      await a.see(H.searchInput);
    }
  );
  await d.step(
    ['spaces', 'Navigation', 'A'],
    'Return to Spaces',
    'The guest can start a space again',
    async () => {
      await openTab(a.ui, H.tabSpaces);
      await a.see(H.spaceStart);
    }
  );
}
async function revisit(d: Director) {
  const { paths, observer } = screenInventory();
  await open(d);
  await checkLobbyNavigation(d);
  const a = d.actor('A');
  await a.page.addInitScript({ content: observer });
  const failed: string[] = [];
  for (const path of paths) {
    const key = path === '/' ? 'spaces' : path.slice(1).replaceAll('/', '-');
    try {
      await d.step(
        ['reopen-' + key, 'Screen openings', 'A'],
        'Reopen ' + path,
        'The opening settles without moving any content',
        () =>
          new Promise<void>((resolve) => {
            resolve(measure(a, path));
          })
      );
    } catch (error) {
      if (a.page.isClosed()) throw error;
      failed.push(path);
    }
  }
  await d.step(
    ['return', 'Navigation', 'A'],
    'Reopen the lobby after measuring each route',
    'The original guest lobby is ready for navigation',
    async () => {
      await a.goto('/');
      await appBooted(a.ui);
      await a.see(H.spaceStart);
    }
  );
  await d.step(
    ['audit', 'Screen openings', 'A'],
    'Review the screen inventory',
    'Every screen was measured and stayed still',
    () =>
      a.verify(
        'No unsettled or shifted screens',
        () =>
          new Promise((resolve) => {
            expect(failed).toEqual([]);
            resolve(`${paths.length} screens measured`);
          })
      )
  );
}
export const openings: Plan = {
  spec: journey({
    id: 'screen-openings',
    title: 'Reopen every guest route',
    description:
      'Warm up one guest device and measure layout shifts on every path in the live screen inventory, including sample links and access gates.',
    roles: ['Returning guest'],
    features: ['navigation', 'recovery', 'spaces'],
    routes: ['/', '/search', '/space/:id'],
    states: ['warm start', 'guest search', 'settled', 'layout stability'],
    sources: ['runtime/opening-readiness'],
  }),
  perform: revisit,
};
