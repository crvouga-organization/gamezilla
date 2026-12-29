import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { useFrameResult } from '@product/game-session-client/game-frame-result';
import type { FrameResult } from '@product/game-session-client/game-frame-view-types';
import type { TournamentAward } from '@product/game-session-client/tournament-award';
import type { Rivalry } from '@product/game-session-client/use-rivalry';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import type { GameSessionEarlyEnd } from '@product/game-session-shared/game-session-withdrawal';
import {
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';

function resultOf(options: {
  readonly viewer?: GameSessionSide;
  readonly earlyEnd?: GameSessionEarlyEnd;
  readonly award?: TournamentAward;
  readonly rivalry?: Rivalry;
}): FrameResult {
  const fixture = pendingFrameModel();
  fixture.setMySide(options.viewer ?? 'white');
  fixture.setCurrent({
    ...fixture.initial,
    sides: ['white', 'black', 'red', 'blue'],
    black: { kind: 'bot', person: '' },
    red: { kind: 'person', person: 'carol' },
    blue: { kind: 'bot', person: '' },
    status: 'completed',
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
  const seen: (FrameResult | null)[] = [];
  renderPendingFrame(() => {
    const result = useFrameResult({
      ...fixture.model,
      aftermath: {
        rematch: () => null,
        earlyEnd: () => options.earlyEnd ?? null,
        award: () => options.award ?? null,
        rivalry: () => options.rivalry ?? null,
      },
    });
    seen.push(result());
    return null;
  });
  return present(seen[0] ?? null, 'the result of the finished game');
}

const mark = (result: FrameResult, side: GameSessionSide) =>
  result.standings.find((row) => row.id === side)?.readiness?.label ?? null;

test('names who resigned from a table of four and calls nobody the winner', () => {
  const result = resultOf({ earlyEnd: { side: 'red', how: 'resigned' } });
  expect(result.stopped).toBe(true);
  expect(result.headline).toBe('Person resigned');
  expect(result.reason).toBe('Nobody wins. This is where the game stood.');
  expect(result.standings.map((row) => row.place)).toEqual([1, 2, 3, 4]);
  expect(mark(result, 'red')).toBe('Resigned');
  expect(mark(result, 'white')).toBeNull();
});

test('tells the player who resigned that it was them', () => {
  const result = resultOf({
    viewer: 'red',
    earlyEnd: { side: 'red', how: 'resigned' },
  });
  expect(result.headline).toBe('You resigned');
});

test.each([
  ['timeout', 'Person ran out of time', 'Out of time'],
  ['removed', 'Person was removed', 'Removed'],
  ['left', 'Person left the game', 'Left'],
] as const)('a table ended by %s says so', (how, headline, label) => {
  const result = resultOf({ earlyEnd: { side: 'red', how } });
  expect(result.headline).toBe(headline);
  expect(mark(result, 'red')).toBe(label);
});

test('a game recorded before anyone was named claims no more than it knows', () => {
  const result = resultOf({ earlyEnd: { side: null, how: 'withdrew' } });
  expect(result.headline).toBe('The game ended early');
  expect(result.reason).toBe(
    'A player resigned, left or was removed. Nobody wins.'
  );
  expect(result.standings.every((row) => row.readiness === null)).toBe(true);
});

test('a tournament game says what it earned and where that leaves the viewer', () => {
  expect(resultOf({ award: { points: 3, total: 7, rank: 2 } }).note).toBe(
    'You earned 3 points. You are 2nd with 7 points.'
  );
  expect(resultOf({ award: { points: 1, total: 1, rank: 1 } }).note).toBe(
    'You earned 1 point. You are 1st with 1 point.'
  );
  expect(resultOf({ award: { points: null, total: 4, rank: 3 } }).note).toBe(
    'This game does not count. You stay 3rd with 4 points.'
  );
  expect(resultOf({}).note).toBeNull();
});

test('a game between two people says where it leaves them across every game', () => {
  const against = (won: number, lost: number) =>
    resultOf({ rivalry: { side: 'red', won, lost } }).note;
  expect(against(8, 5)).toBe('You lead Person 8–5 overall.');
  expect(against(5, 8)).toBe('Person leads you 8–5 overall.');
  expect(against(5, 5)).toBe('You and Person are tied 5–5 overall.');
});

test('in a tournament the points matter more than the rivalry', () => {
  expect(
    resultOf({
      award: { points: 3, total: 7, rank: 2 },
      rivalry: { side: 'red', won: 8, lost: 5 },
    }).note
  ).toBe('You earned 3 points. You are 2nd with 7 points.');
});
