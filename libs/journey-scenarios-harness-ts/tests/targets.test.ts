import { expect, test } from 'bun:test';
import { catalogProblems } from '@pkgs/deterministic-scenario-shared-ts/target';
import { begun } from '../src/belief';
import {
  createJourneyModel,
  mayBeBlocked,
  tieBetween,
} from '../src/journey-model';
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
