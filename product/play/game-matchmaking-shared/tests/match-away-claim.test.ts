import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import {
  claimDraw,
  claimWin,
} from '@product/game-matchmaking-shared/game-decisions';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  awayClaimAtMs,
  DRAWN_BY_ABSENCE,
  MATCH_AWAY_MS,
  type MatchPresence,
  notedPresence,
} from '@product/game-matchmaking-shared/match-presence';

const LEFT_AT = 100_000;

const GAME: MultiplayerGame = {
  id: 'game-1',
  white_id: 'alice',
  black_id: 'bob',
  fen: 'position',
  pgn: '',
  revision: 2,
  turn: 'bob',
  outcome: 'ongoing',
  reason: null,
  time_control: '10+0',
  white_ms: 600_000,
  black_ms: 600_000,
  clock_at_ms: 50_000,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: null,
  black_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

function rulesWhere(canWin: GameRules['canWin']) {
  const rules: GameRules = {
    id: 'stub',
    recognizes: (position) => position === 'position',
    initial: () => 'position',
    play: () => null,
    replay: () => 'position',
    legal: () => [],
    canWin,
    moves: () => [],
  };
  return createTurnGames([{ rules, capabilities: {} }]);
}
const RULES = rulesWhere(() => true);

const BOB_LEFT: MatchPresence = {
  alice: { here: true, since: 10_000 },
  bob: { here: false, since: LEFT_AT },
};

describe('claiming the win of a matched game', () => {
  test('is refused until the opponent has been away for a whole minute', () => {
    const claim = (nowMs: number) =>
      claimWin(GAME, 'alice', { presence: BOB_LEFT, nowMs, rules: RULES });
    expect(() => claim(LEFT_AT + MATCH_AWAY_MS.grace - 1)).toThrow(
      'Your opponent may still return.'
    );
    expect(claim(LEFT_AT + MATCH_AWAY_MS.grace)).toMatchObject({
      outcome: 'white',
      reason: 'opponent stayed away',
    });
  });

  test('is never offered against a person who is there and thinking', () => {
    const presence = { ...BOB_LEFT, bob: { here: true, since: 10_000 } };
    expect(awayClaimAtMs(GAME, 'alice', presence)).toBeNull();
    expect(() =>
      claimWin(GAME, 'alice', {
        presence,
        nowMs: Number.MAX_SAFE_INTEGER,
        rules: RULES,
      })
    ).toThrow('Your opponent may still return.');
  });

  test('is never offered against a person not known to have connected', () => {
    const presence = { alice: { here: true, since: 10_000 } };
    expect(awayClaimAtMs(GAME, 'alice', presence)).toBeNull();
    expect(awayClaimAtMs(GAME, 'alice', {})).toBeNull();
  });

  test('is not offered to somebody who only watches', () => {
    const presence = { ...BOB_LEFT, carol: { here: true, since: 10_000 } };
    expect(awayClaimAtMs(GAME, 'carol', presence)).toBeNull();
  });
});

describe('how long a claim has to wait', () => {
  test('starts the minute over when the claimant comes back too', () => {
    const backAt = LEFT_AT + 5 * MATCH_AWAY_MS.grace;
    const presence = { ...BOB_LEFT, alice: { here: true, since: backAt } };
    expect(awayClaimAtMs(GAME, 'alice', presence)).toBe(
      backAt + MATCH_AWAY_MS.grace
    );
    const bothGone = { ...BOB_LEFT, alice: { here: false, since: LEFT_AT } };
    expect(awayClaimAtMs(GAME, 'alice', bothGone)).toBeNull();
  });

  test('starts the minute over when the opponent moved after leaving', () => {
    const movedAt = LEFT_AT + 30_000;
    const moved = { ...GAME, turn: 'alice', clock_at_ms: movedAt };
    expect(awayClaimAtMs(moved, 'alice', BOB_LEFT)).toBe(
      movedAt + MATCH_AWAY_MS.grace
    );
  });

  test('waits less for somebody who has used up their time away', () => {
    const waited = (waitedMs: number) =>
      present(
        awayClaimAtMs(GAME, 'alice', {
          ...BOB_LEFT,
          bob: { here: false, since: LEFT_AT, waitedMs },
        }),
        'when the claim opens'
      ) - LEFT_AT;
    expect(waited(0)).toBe(MATCH_AWAY_MS.grace);
    expect(waited(MATCH_AWAY_MS.allowance - MATCH_AWAY_MS.grace)).toBe(
      MATCH_AWAY_MS.grace
    );
    expect(waited(MATCH_AWAY_MS.allowance - 30_000)).toBe(30_000);
    expect(waited(MATCH_AWAY_MS.allowance)).toBe(MATCH_AWAY_MS.minimum);
    expect(waited(10 * MATCH_AWAY_MS.allowance)).toBe(MATCH_AWAY_MS.minimum);
  });
});

describe('what a claim brings', () => {
  test.each<[string, Partial<MultiplayerGame>]>([
    ['with days per move', { time_control: '1d' }],
    ['that has not got going', { revision: 1 }],
    ['that is paused', { paused_at_ms: LEFT_AT }],
    ['with more than two sides', { red_id: 'carol', blue_id: 'dave' }],
    ['without turns', { turn: '' }],
    ['that is over', { outcome: 'draw' }],
  ])('is not offered in a game %s', (_name, change) => {
    expect(awayClaimAtMs({ ...GAME, ...change }, 'alice', BOB_LEFT)).toBe(null);
  });

  test('can be taken as a draw instead, after the same wait', () => {
    const claim = (nowMs: number) =>
      claimDraw(GAME, 'alice', { presence: BOB_LEFT, nowMs });
    expect(() => claim(LEFT_AT + MATCH_AWAY_MS.grace - 1)).toThrow(
      'Your opponent may still return.'
    );
    expect(claim(LEFT_AT + MATCH_AWAY_MS.grace)).toMatchObject({
      outcome: 'draw',
      reason: DRAWN_BY_ABSENCE,
      turn: '',
    });
  });
});

// regression: absence-wins-a-game-that-cannot-be-won
test('a claim gives only a draw to a side the board no longer lets win', () => {
  const at = {
    presence: BOB_LEFT,
    nowMs: LEFT_AT + MATCH_AWAY_MS.grace,
  };
  expect(
    claimWin(GAME, 'alice', {
      ...at,
      rules: rulesWhere((_position, side) => side !== 'white'),
    })
  ).toMatchObject({ outcome: 'draw', reason: DRAWN_BY_ABSENCE });
  expect(
    claimWin(GAME, 'alice', {
      ...at,
      rules: rulesWhere((_position, side) => side === 'white'),
    })
  ).toMatchObject({ outcome: 'white' });
});

test('enforces exact awayClaimAtMs after pre-hibernation join and post-hibernation disconnect', () => {
  const t1 = 10_000;
  const t3 = 80_000;
  const presence = present(
    notedPresence(
      {},
      {
        present: ['alice'],
        people: ['alice', 'bob'],
        counted: true,
        nowMs: t3,
        departed: ['bob'],
        connectedAt: { alice: t1 },
      }
    ),
    'departure presence'
  );
  expect(presence).toEqual({
    alice: { here: true, since: t1 },
    bob: { here: false, since: t3 },
  });
  expect(awayClaimAtMs(GAME, 'alice', presence)).toBe(t3 + MATCH_AWAY_MS.grace);
  expect(() =>
    claimWin(GAME, 'alice', {
      rules: RULES,
      presence,
      nowMs: t3 + MATCH_AWAY_MS.grace - 1,
    })
  ).toThrow('Your opponent may still return.');
  expect(
    claimWin(GAME, 'alice', {
      rules: RULES,
      presence,
      nowMs: t3 + MATCH_AWAY_MS.grace,
    })
  ).toMatchObject({ outcome: 'white', reason: 'opponent stayed away' });
});

test('prevents late-join snipe after last-socket disconnect', () => {
  const t2 = 100_000;
  const afterLeave = present(
    notedPresence(
      {},
      {
        present: [],
        people: ['alice', 'bob'],
        counted: true,
        nowMs: t2,
        departed: ['bob'],
        connectedAt: {},
      }
    ),
    'last socket leave'
  );
  expect(afterLeave).toEqual({ bob: { here: false, since: t2 } });

  const joinAt = t2 + 70_000;
  const afterJoin = present(
    notedPresence(afterLeave, {
      present: ['alice'],
      people: ['alice', 'bob'],
      counted: true,
      nowMs: joinAt,
      departed: [],
      connectedAt: { alice: joinAt },
    }),
    'late join'
  );
  expect(afterJoin).toEqual({
    bob: { here: false, since: t2 },
    alice: { here: true, since: joinAt },
  });
  expect(awayClaimAtMs(GAME, 'alice', afterJoin)).toBe(t2 + 130_000);
  expect(() =>
    claimWin(GAME, 'alice', {
      rules: RULES,
      presence: afterJoin,
      nowMs: t2 + 129_999,
    })
  ).toThrow('Your opponent may still return.');
});
