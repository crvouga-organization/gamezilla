import { expect, test } from 'bun:test';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import { begun, createBelief } from '../src/belief';
import type { SpaceFacts } from '../src/journey-model';
import {
  createJourneyModel,
  mayBeBlocked,
  tieBetween,
} from '../src/journey-model';
import type { JourneyWorld } from '../src/journey-world';
import { isHosting } from '../src/journey-world';
import { OUTAGE_COMMANDS } from '../src/outages';
import {
  gameAfter,
  LEFT_OUT_GAMES,
  PLAYABLE_GAMES,
} from '../src/playable-games';
import { JOURNEY_TARGETS, PERSONAL_COMMANDS } from '../src/targets';

test.each(JOURNEY_TARGETS.map((target) => [target.id, target] as const))(
  '%s is described completely',
  (_id, target) => {
    expect(catalogProblems(target)).toEqual([]);
  }
);

test('a command only leads to commands that exist', () => {
  const commands = [...PERSONAL_COMMANDS, ...OUTAGE_COMMANDS];
  const names = new Set(commands.map(({ name }) => name));
  expect(
    commands
      .flatMap(({ leadsTo }) => leadsTo)
      .filter((name) => !names.has(name))
  ).toEqual([]);
});

test.each(
  PLAYABLE_GAMES.map(({ id, refusedOpenings }) => [id, refusedOpenings])
)(
  '%s has opening moves that can be sent and that its rules refuse',
  (_id, refusedOpenings) => {
    expect(refusedOpenings.length).toBeGreaterThan(0);
    expect(refusedOpenings).not.toContain('');
  }
);

const MORE_THAN_TWO = 'it needs more than two people';
const NO_TURNS = 'it has no discrete turns';

test('a registered game is played here unless it is known why not', () => {
  expect(
    Object.fromEntries(LEFT_OUT_GAMES.map(({ id, missing }) => [id, missing]))
  ).toEqual({
    battleship:
      'each player first arranges a private setup, which starting a game here does not do',
    'word-tiles': 'its hands are dealt, so no recorded line fits every deal',
    'quoridor-four': MORE_THAN_TWO,
    'quoridor-hill': MORE_THAN_TWO,
    'word-tiles-3': MORE_THAN_TWO,
    'word-tiles-4': MORE_THAN_TWO,
    hearts: MORE_THAN_TWO,
    pong: NO_TURNS,
    'light-cycles': NO_TURNS,
    'light-cycles-3': NO_TURNS,
    'light-cycles-4': NO_TURNS,
  });
});

test('only the creator may cancel a game once both players have moved', () => {
  const next = gameAfter(9);
  expect(next('playing after 1', { kind: 'cancel', by: 'second' })).toEqual([
    'cancelled after 1',
  ]);
  expect(next('playing after 2', { kind: 'cancel', by: 'second' })).toEqual([
    'playing after 2',
  ]);
  expect(next('playing after 2', { kind: 'cancel', by: 'first' })).toEqual([
    'cancelled after 2',
  ]);
  expect(next('first won after 9', { kind: 'cancel', by: 'first' })).toEqual([
    'first won after 9',
  ]);
});

test('nobody is expected to start a game while a block may lie between them', () => {
  const model = createJourneyModel();
  const { facts, side } = tieBetween(model, 'bob', 'alice');
  const choose = (choice: 'block' | 'unblock') =>
    begun(facts.tie, { by: side, choice, declinedToday: false });
  const block = choose('block');
  expect(mayBeBlocked(model, 'alice', 'bob')).toBe(true);
  expect(mayBeBlocked(model, 'alice', 'carol')).toBe(false);
  expect(mayBeBlocked(model, 'alice', 'guest on bob')).toBe(false);
  block.finish();
  choose('unblock').finish();
  expect(mayBeBlocked(model, 'alice', 'bob')).toBe(false);
});

test('a host is only hosting a space from devices that have opened that space', () => {
  const world: Pick<JourneyWorld, 'model' | 'outages'> = {
    model: createJourneyModel(),
    outages: new Map(),
  };
  begun(world.model.devices.bob.holder, {
    kind: 'sign in',
    person: 'bob',
  }).finish();
  begun(world.model.devices.tablet.holder, {
    kind: 'sign in',
    person: 'bob',
  }).finish();
  world.model.devices.bob.app = 'open';
  world.model.devices.tablet.app = 'open';
  const space: SpaceFacts = {
    link: '/space/test',
    host: 'bob',
    hostDevice: 'tablet',
    hostDevices: new Set(['tablet']),
    server: { heardOfIt: true },
    status: createBelief<'open' | 'stopped', 'stop'>('open', () => ['stopped']),
    visitors: new Map(),
    table: { game: null, puzzles: null },
  };
  expect(isHosting(world, space)).toBe(true);
  world.outages.set('room lost on tablet', {
    device: 'tablet',
    kind: 'room lost',
    lift: async () => undefined,
  });
  expect(isHosting(world, space)).toBe(false);
  space.hostDevices.add('bob');
  expect(isHosting(world, space)).toBe(true);
});
