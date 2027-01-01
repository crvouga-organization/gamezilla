import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  multiplayerView,
  waitingSearchCount,
} from '@product/game-matchmaking-harness/multiplayer-reads';
import {
  openSpacesTab,
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-app-harness';

export const fresh = () => openHarness({ mode: 'fast', seed: 1 });
export const VISIT_MS = 15_000;
export const tap = scenarioAction({
  name: 'tapMatchControl',
  act: async (world, id: string) =>
    (await actorUi(world, 'alice')).get(id).tap(),
});

export async function online(s: OpenHarness) {
  await s.apply(openSpacesTab, 'alice');
  await s.apply(tap, Handles.spacesGamesTab);
  await s.apply(tap, 'browse-mode-online');
}

export async function searchOf(world: ProductHarness) {
  return (await multiplayerView(world, 'alice')).search;
}

export async function waiting(
  s: OpenHarness,
  control: string,
  stakes: 'casual' | 'rated' = 'casual'
) {
  const row = await s.until(searchOf, {
    maxMs: VISIT_MS,
    pred: (search) => search?.standing === 'waiting',
  });
  expect(row).toMatchObject({ time_control: control, stakes });
  expect(await s.read(waitingSearchCount)).toBe(1);
  return present(row, 'a waiting search').search_id;
}

export async function noSearch(s: OpenHarness, forMs = VISIT_MS) {
  await s.never(searchOf, { forMs, stepMs: 500 });
  expect(await s.read(waitingSearchCount)).toBe(0);
}

export async function staysWaiting(s: OpenHarness, searchId: string) {
  await s.never(searchOf, {
    forMs: VISIT_MS,
    stepMs: 500,
    pred: (row) => row?.search_id !== searchId || row.standing !== 'waiting',
  });
  expect(await s.read(waitingSearchCount)).toBe(1);
}

export async function cancel(s: OpenHarness, searchId: string) {
  await s.apply(tap, 'multiplayer-cancel-search');
  await s.until(searchOf, {
    maxMs: VISIT_MS,
    pred: (row) => row?.search_id === searchId && row.standing === 'ended',
  });
}

export async function chooseThreePlusTwo(s: OpenHarness) {
  await s.apply(tap, 'multiplayer-clock-select');
  await s.apply(tap, 'multiplayer-time-control-3-2');
}

export async function duringLaunch<T>(
  s: OpenHarness,
  phase: 'sync' | 'find',
  interrupt: () => Promise<T>,
  game = 'connect-four'
) {
  await online(s);
  return duringRequest(s, `browse-game-${game}`, phase, interrupt);
}

export function duringNewOpponent(
  s: OpenHarness,
  interrupt: () => Promise<void>
) {
  return duringRequest(s, 'multiplayer-new-opponent', 'find', interrupt);
}

async function duringRequest<T>(
  s: OpenHarness,
  trigger: string,
  phase: 'sync' | 'find',
  interrupt: () => Promise<T>
) {
  const { net, clock } = await s.read((world) => world.harness);
  const path = phase === 'sync' ? '/api/query' : '/api/mutations';
  const visible = phase === 'sync' ? 'multiplayer-find' : 'multiplayer-waiting';
  const ui = await s.read(actorUi, 'alice');
  const started = clock.now();
  const request = net.holdHttp('alice', path);
  try {
    await s.apply(tap, trigger);
    await s.until(() => request.requestsStarted() > 0, { maxMs: VISIT_MS });
    await ui.get(visible).expect.visible({ timeoutMs: VISIT_MS });
    expect(await s.read(waitingSearchCount)).toBe(0);
    if (phase === 'sync') expect(await s.read(searchOf)).toBeNull();
    const result = await interrupt();
    expect(clock.now() - started).toBeLessThan(VISIT_MS);
    return result;
  } finally {
    net.releaseHttp('alice', path);
  }
}

export async function shareWithLaptop(s: OpenHarness) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  present(await s.read(readSpaceLink, 'alice'), 'a shared space');
  await s.apply(signInWithGoogleAsAccount, 'laptop', 'alice');
  await s.apply(returnToOwnSpace, 'laptop');
}

export async function preferRated(s: OpenHarness) {
  await online(s);
  await s.apply(tap, 'match-settings-connect-four');
  await chooseThreePlusTwo(s);
  await s.apply(tap, 'multiplayer-stakes-rated');
  await s.apply(tap, Handles.navBack);
}
