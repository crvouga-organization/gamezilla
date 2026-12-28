import { expect, test } from 'bun:test';
import type { LogEntry } from '@platform/room-shared/types';
import {
  GameSessionProgressed,
  GameSessionsChanged,
} from '@product/game-session-shared/game-session-commands';
import {
  declinedGameInvitations,
  gameSessionFeedProjector,
} from '@product/game-session-shared/game-session-feed';
import { GameSessionRematchChanged } from '@product/game-session-shared/game-session-rematch';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { createSpaceFeed } from '@product/spaces-shared/space-feed';
import {
  SpaceSeatJoined,
  SpaceSeatLeft,
} from '@product/spaces-shared/space-members-messages';

function session(over: Partial<GameSession> = {}): GameSession {
  return {
    ...newGameSession({ id: 'g1', creator: 'alice', position: 'start' }),
    ...over,
  };
}

function changed(current: GameSession | null, actor = 'alice'): LogEntry {
  return {
    seq: 0,
    actor: { id: actor, clientId: 'c' },
    event: GameSessionsChanged({
      games: { current, history: [] },
      commandId: 'c',
      reason: '',
    }),
  };
}

function progressed(
  game: GameSession,
  base: number,
  moves: readonly { uci: string; san: string }[]
): LogEntry {
  return {
    seq: 0,
    actor: { id: 'bob', clientId: 'c' },
    event: GameSessionProgressed({
      game: { ...game, moves: [] },
      base,
      moves: [...moves],
      commandId: 'c',
      reason: '',
    }),
  };
}

function feedOf(...entries: readonly LogEntry[]) {
  const numbered = entries.map((entry, index) => ({
    ...entry,
    seq: index + 1,
  }));
  return createSpaceFeed([gameSessionFeedProjector])(numbered).map(
    (item) => item.event
  );
}

const playing = session({
  status: 'active',
  black: { kind: 'person', person: 'bob' },
  ready: ['white', 'black'],
  turn: 'white',
});

test('a new game is told as made by its creator, against a bot or open', () => {
  expect(feedOf(changed(session()))).toEqual([
    { kind: 'game-created', personId: 'alice', bot: false },
  ]);
  expect(
    feedOf(
      changed(
        newGameSession({
          id: 'g2',
          creator: 'alice',
          position: 'start',
          mode: 'vs-bot',
        })
      )
    )
  ).toEqual([{ kind: 'game-created', personId: 'alice', bot: true }]);
});

test('a fixture announces each initial invitation once as players take their seats', () => {
  const fixture = session({
    white: { kind: 'invitation', person: 'bob' },
    black: { kind: 'invitation', person: 'carol' },
  });
  const joined = session({
    white: { kind: 'person', person: 'bob' },
    black: fixture.black,
  });
  expect(
    feedOf(changed(fixture, 'host'), changed(fixture), changed(joined, 'bob'))
  ).toEqual([
    { kind: 'game-created', personId: 'alice', bot: false },
    { kind: 'game-invited', personId: 'bob', byId: 'host' },
    { kind: 'game-invited', personId: 'carol', byId: 'host' },
    { kind: 'game-seated', personId: 'bob' },
  ]);
});

test('a new fixture announces its invitation even when the previous game had the same invite', () => {
  const fixture = session({ black: { kind: 'invitation', person: 'bob' } });
  expect(
    feedOf(
      changed(fixture),
      changed({ ...fixture, status: 'cancelled' }),
      changed({ ...fixture, id: 'g2' })
    )
  ).toEqual([
    { kind: 'game-created', personId: 'alice', bot: false },
    { kind: 'game-invited', personId: 'bob', byId: 'alice' },
    { kind: 'game-cancelled' },
    { kind: 'game-created', personId: 'alice', bot: false },
    { kind: 'game-invited', personId: 'bob', byId: 'alice' },
  ]);
});

test('a rematch does not announce inherited players as newly seated', () => {
  const drawn = { ...playing, status: 'completed' as const, outcome: 'draw' };
  const rematch = session({
    id: 'g2',
    white: playing.black,
    black: playing.white,
  });
  expect(feedOf(changed(drawn), changed(rematch, 'bob'))).toEqual([
    { kind: 'game-created', personId: 'alice', bot: false },
    { kind: 'game-ended', draw: true, winnerIds: [], reason: '' },
    { kind: 'game-created', personId: 'alice', bot: false },
  ]);
});

test('someone invited, someone sitting down and someone ready are told while setting up', () => {
  const invited = session({ black: { kind: 'invitation', person: 'bob' } });
  const seated = session({ black: { kind: 'person', person: 'bob' } });
  const ready = session({
    black: { kind: 'person', person: 'bob' },
    ready: ['black'],
  });
  expect(
    feedOf(
      changed(session()),
      changed(invited),
      changed(seated),
      changed(ready)
    )
  ).toEqual([
    { kind: 'game-created', personId: 'alice', bot: false },
    { kind: 'game-invited', personId: 'bob', byId: 'alice' },
    { kind: 'game-seated', personId: 'bob' },
    { kind: 'game-ready', personId: 'bob', ready: true },
  ]);
});

const OPEN = { kind: 'open', person: '' } as const;
const alice = { kind: 'person', person: 'alice' } as const;
const bob = { kind: 'person', person: 'bob' } as const;

test('someone who only changes places is not told as arriving or getting ready', () => {
  const hostMoves = [
    changed(session({ ready: ['white'] })),
    changed(session({ white: OPEN, black: alice, ready: ['black'] })),
  ];
  expect(feedOf(...hostMoves).slice(1)).toEqual([]);
  const guestMoves = [
    changed(session({ white: OPEN, black: bob, ready: ['black'] })),
    changed(session({ white: bob, black: OPEN, ready: ['white'] }), 'bob'),
  ];
  expect(feedOf(...guestMoves).slice(1)).toEqual([]);
});

test('people whose sides are swapped are told only as not ready yet', () => {
  const together = session({ black: bob, ready: ['white', 'black'] });
  const swapped = session({ white: bob, black: alice });
  expect(feedOf(changed(together), changed(swapped)).slice(1)).toEqual([
    { kind: 'game-ready', personId: 'alice', ready: false },
    { kind: 'game-ready', personId: 'bob', ready: false },
  ]);
});

const offered = session({ black: { kind: 'invitation', person: 'bob' } });

test('an invited person who takes another seat has not turned the invitation down', () => {
  const elsewhere = session({ white: bob, black: OPEN, ready: ['white'] });
  const told = feedOf(
    changed({ ...offered, white: OPEN }),
    changed(elsewhere, 'bob')
  );
  expect(told.slice(2)).toEqual([
    { kind: 'game-seated', personId: 'bob' },
    { kind: 'game-ready', personId: 'bob', ready: true },
  ]);
  expect(declinedGameInvitations(told)).toEqual([]);
});

test('an invited person turning the invitation down is told, a host taking it back is not', () => {
  const told = feedOf(changed(offered), changed(session(), 'bob'));
  expect(told.slice(2)).toEqual([
    { kind: 'game-invitation-declined', personId: 'bob' },
  ]);
  expect(declinedGameInvitations(told)).toEqual(['bob']);
  expect(feedOf(changed(offered), changed(session())).slice(2)).toEqual([]);
});

function seatEvent(event: LogEntry['event']): LogEntry {
  return { seq: 0, actor: { id: 'bob', clientId: 'c' }, event };
}

const left = seatEvent(SpaceSeatLeft({ memberId: 'bob' }));

test('leaving the space with an invitation pending is not a decline', () => {
  expect(
    feedOf(changed(offered), left, changed(session(), 'bob')).slice(2)
  ).toEqual([]);
});

test('someone who left and came back is still told as declining', () => {
  const back = seatEvent(SpaceSeatJoined({ memberId: 'bob' }));
  expect(
    feedOf(changed(offered), left, back, changed(session(), 'bob')).slice(2)
  ).toEqual([
    { kind: 'joined', personId: 'bob' },
    { kind: 'game-invitation-declined', personId: 'bob' },
  ]);
});

test('a declined invitation stops being unanswered once that person is asked again, sits down or a new table opens', () => {
  const declined = {
    kind: 'game-invitation-declined',
    personId: 'bob',
  } as const;
  const answers = [
    { kind: 'game-invited', personId: 'bob', byId: 'alice' },
    { kind: 'game-seated', personId: 'bob' },
    { kind: 'game-created', personId: 'alice', bot: false },
  ] as const;
  for (const answer of answers)
    expect(declinedGameInvitations([declined, answer])).toEqual([]);
  expect(
    declinedGameInvitations([
      declined,
      { kind: 'game-invited', personId: 'carol', byId: 'alice' },
      declined,
    ])
  ).toEqual(['bob']);
});

test('the start, each move and the end are told, a move credited to whose turn it was', () => {
  const afterMove = { ...playing, turn: 'black' as const };
  const checkmate = {
    ...afterMove,
    status: 'completed' as const,
    outcome: 'white wins by checkmate',
  };
  expect(
    feedOf(
      changed(session({ black: { kind: 'person', person: 'bob' } })),
      changed(playing),
      progressed(afterMove, 0, [{ uci: 'e2e4', san: 'e4' }]),
      changed({
        ...checkmate,
        moves: [{ uci: 'e2e4', san: 'e4' }],
      })
    )
  ).toEqual([
    { kind: 'game-created', personId: 'alice', bot: false },
    { kind: 'game-started' },
    { kind: 'game-move', personId: 'alice', move: 'e4', moves: 1 },
    {
      kind: 'game-ended',
      draw: false,
      winnerIds: ['alice'],
      reason: 'checkmate',
    },
  ]);
});

const e4 = { uci: 'e2e4', san: 'e4' };
const e5 = { uci: 'e7e5', san: 'e5' };

test('shared-device moves stay distinct from bot replies and named seats', () => {
  const local = session({
    ...playing,
    sides: ['white', 'black', 'red', 'blue'],
    black: { kind: 'local', person: '' },
    red: { kind: 'local', person: '' },
    blue: { kind: 'local', person: '' },
    ready: ['white'],
  });
  expect(
    feedOf(
      changed(local),
      progressed({ ...local, turn: 'black' }, 0, [{ uci: 'e2', san: 'e2' }]),
      progressed({ ...local, turn: 'red' }, 1, [{ uci: 'a4', san: 'a4' }]),
      progressed({ ...local, turn: 'blue' }, 2, [{ uci: 'e8', san: 'e8' }])
    ).slice(2)
  ).toEqual([
    { kind: 'game-move', personId: 'alice', move: 'e2', moves: 1 },
    { kind: 'game-move', personId: null, local: true, move: 'a4', moves: 1 },
    { kind: 'game-move', personId: null, local: true, move: 'e8', moves: 1 },
  ]);
  const bot = session({
    ...playing,
    mode: 'vs-bot',
    turn: 'black',
    black: { kind: 'bot', person: '' },
    moves: [e4],
  });
  expect(
    feedOf(changed(bot), progressed({ ...bot, turn: 'white' }, 1, [e5])).at(-1)
  ).toEqual({ kind: 'game-move', personId: null, move: 'e5', moves: 1 });
});

test('a negotiated takeback separates the original move from its replacement after approval', () => {
  const moved = session({ ...playing, turn: 'black', moves: [e4] });
  const pending = { ...moved, undoApprovals: ['alice'] };
  const restored = session({ ...playing, rewound: true, revision: 1 });
  expect(
    feedOf(
      changed(playing),
      progressed(moved, 0, [e4]),
      changed(pending),
      changed(restored, 'bob'),
      changed(restored),
      progressed({ ...restored, turn: 'black' }, 0, [
        { uci: 'd2d4', san: 'd4' },
      ])
    ).slice(2)
  ).toEqual([
    { kind: 'game-move', personId: 'alice', move: 'e4', moves: 1 },
    { kind: 'game-takeback', moves: 1 },
    { kind: 'game-move', personId: 'alice', move: 'd4', moves: 1 },
  ]);
});

test('a superseded request and a new game do not announce takebacks', () => {
  const moved = session({ ...playing, turn: 'black', moves: [e4] });
  const events = feedOf(
    changed(moved),
    changed({ ...moved, undoApprovals: ['alice'] }),
    progressed(playing, 1, [e5]),
    changed({
      ...playing,
      moves: [e4, e5],
      status: 'completed',
      outcome: 'draw',
    }),
    changed(session({ id: 'g2' }))
  );
  expect(events.some((event) => event.kind === 'game-takeback')).toBe(false);
});

test('successive solo takebacks each include every removed bot reply', () => {
  const solo = session({
    ...playing,
    mode: 'vs-bot',
    black: { kind: 'bot', person: '' },
  });
  const first = { ...solo, moves: [e4, e5] };
  const second = {
    ...first,
    moves: [
      ...first.moves,
      { uci: 'g1f3', san: 'Nf3' },
      { uci: 'b8c6', san: 'Nc6' },
    ],
  };
  expect(
    feedOf(
      changed(second),
      changed({ ...first, rewound: true, revision: 1 }),
      changed({ ...solo, rewound: true, revision: 2 })
    ).slice(2)
  ).toEqual([
    { kind: 'game-takeback', moves: 2 },
    { kind: 'game-takeback', moves: 2 },
  ]);
});

test('older pass-and-play logs without a rewind marker still explain a removed move', () => {
  const local = session({ ...playing, black: { kind: 'local', person: '' } });
  expect(
    feedOf(
      changed({ ...local, moves: [e4, e5] }),
      changed({ ...local, turn: 'black', moves: [e4], revision: 1 })
    ).slice(2)
  ).toEqual([{ kind: 'game-takeback', moves: 1 }]);
});

test('a draw and a cancelled game are told as such', () => {
  const drawn = { ...playing, status: 'completed' as const, outcome: 'draw' };
  const cancelled = {
    ...playing,
    status: 'cancelled' as const,
    outcome: 'cancelled',
  };
  expect(feedOf(changed(playing), changed(drawn)).slice(-1)).toEqual([
    { kind: 'game-ended', draw: true, winnerIds: [], reason: '' },
  ]);
  expect(feedOf(changed(playing), changed(cancelled)).slice(-1)).toEqual([
    { kind: 'game-cancelled' },
  ]);
});

test('an offered draw is told once with who offered it', () => {
  const offered = { ...playing, drawOfferedBy: 'bob' };
  expect(
    feedOf(changed(playing), changed(offered), changed(offered)).slice(2)
  ).toEqual([{ kind: 'game-draw-offered', personId: 'bob' }]);
});

test('a log with no game sessions tells nothing of games', () => {
  expect(feedOf()).toEqual([]);
});

test('a rematch is told once when offered and once when declined', () => {
  const over = session({ status: 'completed', outcome: 'draw' });
  const rematch = (agreed: string[], declinedBy = ''): LogEntry => ({
    seq: 0,
    actor: { id: 'alice', clientId: 'c' },
    event: GameSessionRematchChanged({ gameId: 'g1', agreed, declinedBy }),
  });
  const told = feedOf(
    changed(over),
    rematch(['alice']),
    changed(over),
    rematch(['alice', 'bob']),
    rematch([], 'carol'),
    rematch([], 'carol')
  );
  expect(told.slice(-2)).toEqual([
    { kind: 'game-rematch-offered', personId: 'alice' },
    { kind: 'game-rematch-declined', personId: 'carol' },
  ]);
  expect(
    told.filter((event) => event.kind.startsWith('game-rematch'))
  ).toHaveLength(2);
});
