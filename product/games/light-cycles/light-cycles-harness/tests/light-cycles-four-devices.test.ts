import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  LIGHT_CYCLES_RIDER_NAMES,
  type LightCyclesDirection,
  type LightCyclesRiderName,
  lightCyclesBoard,
  lightCyclesBoardShown,
} from '@product/light-cycles-harness/light-cycles-board-view';
import {
  findPlayers,
  pairPeopleUp,
  riderFoundFor,
} from '@product/light-cycles-harness/light-cycles-modes';
import { steerLightCyclesRider } from '@product/light-cycles-harness/light-cycles-person-steering';
import {
  gameSeenBy,
  steeringShown,
} from '@product/light-cycles-harness/light-cycles-reads';
import { joinViaLink } from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openHarness } from './open-light-cycles-harness';

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;
const WATCHER = 'eve';
const EVERYONE = [...PEOPLE, WATCHER] as const;
const TURN: Readonly<Record<LightCyclesDirection, LightCyclesDirection>> = {
  up: 'right',
  right: 'down',
  down: 'left',
  left: 'up',
};
const ARROWS = ['up', 'right', 'down', 'left'] as const;

async function phaseSeenBy(
  s: ProductHarness,
  people: readonly string[]
): Promise<string | null> {
  const phases = new Set<string | undefined>();
  for (const person of people)
    phases.add((await lightCyclesBoard(s, person))?.phase);
  return phases.size === 1 ? ([...phases][0] ?? null) : null;
}

const phaseEveryoneSees = (s: ProductHarness) => phaseSeenBy(s, EVERYONE);
const phaseRidersSee = (s: ProductHarness) => phaseSeenBy(s, PEOPLE);

async function seeAlicesGame(
  s: ProductHarness,
  people: readonly string[]
): Promise<boolean> {
  const alice = JSON.stringify(await gameSeenBy(s, 'alice'));
  for (const person of people)
    if (JSON.stringify(await gameSeenBy(s, person)) !== alice) return false;
  return true;
}

const ridersSeeAlicesGame = (s: ProductHarness) =>
  seeAlicesGame(s, PEOPLE.slice(1));

async function nextHeadings(
  s: ProductHarness
): Promise<Record<string, LightCyclesDirection>> {
  return Object.fromEntries(
    (await lightCyclesBoardShown(s, 'alice')).riders.map((rider) => [
      rider.name,
      rider.next,
    ])
  );
}

async function assignRiders(
  s: OpenHarness
): Promise<Map<string, LightCyclesRiderName>> {
  const riders = new Map<string, LightCyclesRiderName>();
  for (const person of PEOPLE) {
    const rider = await s.read(riderFoundFor, person);
    expect(rider).not.toBeNull();
    riders.set(person, present(rider, 'rider'));
    const board = await s.read(lightCyclesBoardShown, person);
    expect(
      board.riders.filter((each) => each.steeredHere).map((each) => each.name)
    ).toEqual([present(rider, 'rider')]);
  }
  expect(new Set(riders.values())).toEqual(new Set(LIGHT_CYCLES_RIDER_NAMES));
  return riders;
}

async function watchFromAlicesLink(s: OpenHarness): Promise<void> {
  await s.apply(signInWithGoogle, WATCHER);
  const link = await s.read(readSpaceLink, 'alice');
  expect(link).not.toBeNull();
  await s.apply(joinViaLink, WATCHER, present(link, 'link'));
  await s.until(phaseEveryoneSees, {
    maxMs: 5000,
    stepMs: 100,
    pred: (phase) => phase === 'running',
  });
  const watched = await s.read(lightCyclesBoardShown, WATCHER);
  expect(watched.riders.some((each) => each.steeredHere)).toBe(false);
  expect(watched.steering).toBe('watching');
  expect(watched.live).toBe(true);
}

async function steerEachRiderOnOwnDevice(
  s: OpenHarness,
  riders: ReadonlyMap<string, LightCyclesRiderName>
): Promise<Map<LightCyclesRiderName, LightCyclesDirection>> {
  const turns = new Map<LightCyclesRiderName, LightCyclesDirection>();
  for (const [person, rider] of riders) {
    expect((await s.read(steeringShown, person, rider)).offered).toBe(true);
    const shown = await s.read(lightCyclesBoardShown, person);
    const heading =
      TURN[
        present(
          shown.riders.find((each) => each.name === rider),
          'shown.riders.find((each) => each.name === rider)'
        ).heading
      ];
    await s.apply(steerLightCyclesRider, { rider, heading, device: person });
    turns.set(rider, heading);
  }
  await s.until(lightCyclesBoardShown, {
    maxMs: 1000,
    stepMs: 10,
    pred: (board) =>
      board.riders.every((each) => each.heading === turns.get(each.name)),
  });
  await s.until(ridersSeeAlicesGame, {
    maxMs: 1000,
    stepMs: 5,
    pred: (same) => same,
  });
  return turns;
}

async function watcherSeesTurns(
  s: OpenHarness,
  turns: ReadonlyMap<LightCyclesRiderName, LightCyclesDirection>
): Promise<void> {
  const watched = await s.until(
    (world) => lightCyclesBoardShown(world, WATCHER),
    {
      maxMs: 4000,
      stepMs: 100,
      pred: (board) =>
        board.riders.every((each) => each.heading === turns.get(each.name)),
    }
  );
  expect(watched.steering).toBe('watching');
  expect(watched.live).toBe(true);
}

async function watcherCannotSteer(
  s: OpenHarness,
  riders: ReadonlyMap<string, LightCyclesRiderName>
): Promise<void> {
  const before = await s.read(nextHeadings);
  for (const rider of LIGHT_CYCLES_RIDER_NAMES) {
    expect((await s.read(steeringShown, WATCHER, rider)).offered).toBe(false);
    await s.apply(steerLightCyclesRider, {
      rider,
      heading: TURN[present(before[rider], 'before[rider]')],
      device: WATCHER,
    });
  }
  for (const arrow of ARROWS)
    await s.apply(steerLightCyclesRider, {
      rider: present(riders.get('alice'), "riders.get('alice')"),
      heading: arrow,
      device: WATCHER,
      way: { arrow },
    });
  const alicesRider = present(riders.get('alice'), "riders.get('alice')");
  expect((await s.read(steeringShown, 'bob', alicesRider)).offered).toBe(false);
  await s.apply(steerLightCyclesRider, {
    rider: alicesRider,
    heading: TURN[present(before[alicesRider], 'before[alicesRider]')],
    device: 'bob',
  });
  expect(await s.read(nextHeadings)).toEqual(before);
}

test('four people ride one found Quad on their own devices while a fifth person watches', async () => {
  await using s = await openHarness();
  await s.apply(findPlayers, PEOPLE, 4);
  await s.apply(pairPeopleUp);

  const riders = await assignRiders(s);
  await watchFromAlicesLink(s);
  const turns = await steerEachRiderOnOwnDevice(s, riders);
  await watcherCannotSteer(s, riders);
  await watcherSeesTurns(s, turns);

  await s.until(phaseRidersSee, {
    maxMs: 30_000,
    stepMs: 250,
    pred: (phase) => phase === 'round-over',
  });
  await s.until(ridersSeeAlicesGame, {
    maxMs: 1000,
    stepMs: 5,
    pred: (same) => same,
  });
  const result = await s.read(gameSeenBy, 'alice');
  expect(result.round).toBe(1);
  expect(result.riders.filter((each) => each.riding).length).toBeLessThan(2);

  const watched = await s.until(
    (world) => lightCyclesBoardShown(world, WATCHER),
    {
      maxMs: 4000,
      stepMs: 100,
      pred: (board) =>
        (board.round === 1 &&
          board.phase === 'round-over' &&
          board.riders.filter((each) => each.riding).length < 2) ||
        board.round > 1,
    }
  );
  expect(watched.steering).toBe('watching');
  expect(watched.live).toBe(true);
  expect(watched.riders.some((each) => each.steeredHere)).toBe(false);
}, 180_000);
