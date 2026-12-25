import { expect, mock, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameCue, GameCues } from '@platform/turn-game-shared/game-cue';
import { boardOnly, fixedPlayers } from '@platform/turn-game-shared/game-frame';
import type {
  GameArrival,
  GamePresentation,
} from '@platform/turn-game-shared/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { useGameSessionReview } from '@product/game-session-client/use-game-session-review';
import {
  sessionEnding,
  sessionEndingEvent,
  sessionMoment,
  useSessionClockCues,
} from '@product/game-session-client/use-session-cues';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  type GameCueMoment,
  IDLE_MOMENT,
} from '@product/turn-game-client/game-cue-moments';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { useGameCues } from '@product/turn-game-client/use-game-cues';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, flush } from 'solid-js';

const started: GameSession = {
  ...newGameSession({ id: 'g1', creator: 'alice', position: 'fixture:0' }),
  status: 'active',
  black: { kind: 'person', person: 'bob' },
};

const finished = (outcome: string): GameSession => ({
  ...started,
  status: 'completed',
  outcome,
});

test.each([
  ['white wins by capture', 'white', 'win'],
  ['white wins by capture', 'black', 'lose'],
  ['white wins by resignation', 'black', 'resign'],
  ['white wins by resignation', 'white', 'win'],
  ['white wins on time', 'black', 'time-expired'],
  ['draw', 'white', 'draw'],
  ['draw', null, 'game-end'],
  ['white wins by capture', null, 'game-end'],
] as const)('%s ends as %s for %s', (outcome, side, expected) => {
  expect(sessionEnding(finished(outcome), side)).toBe(expected);
});

test('a game still being played has no ending', () => {
  expect(sessionEnding(started, 'white')).toBeNull();
});

const facts = {
  game: started,
  side: 'white',
  simulationPosition: null,
  drawToAnswer: false,
  rematchToAnswer: false,
  opponentAway: false,
  watchers: 0,
} as const;

// regression: hearts-resignation-sounds-like-a-draw
test('a table of four that ends early does not sound like an agreed draw', () => {
  const table = {
    ...finished('draw'),
    sides: ['white', 'black', 'red', 'blue'],
    turn: 'red',
  } as const satisfies GameSession;
  const resigned = { ...table, outcomeReason: 'participant withdrew' };
  expect(sessionEnding(resigned, 'white')).toBe('game-end');
  const late = { ...table, outcomeReason: 'timeout' };
  expect(sessionEnding(late, 'white')).toBe('game-end');
  expect(sessionEnding(late, 'red')).toBe('time-expired');
});

test('a rematch waiting for an answer is part of the moment', () => {
  const over = { ...facts, game: finished('draw') };
  expect(sessionMoment(over).rematchOffered).toBe(false);
  expect(sessionMoment({ ...over, rematchToAnswer: true }).rematchOffered).toBe(
    true
  );
});

test('a session with no game is the idle moment', () => {
  expect(sessionMoment({ ...facts, game: null })).toEqual(IDLE_MOMENT);
});

test("the viewer's turn, the turn of the other seat and a watcher's view are told apart", () => {
  expect(sessionMoment(facts).viewerToMove).toBe(true);
  expect(sessionMoment({ ...facts, side: 'black' }).viewerToMove).toBe(false);
  const watching = sessionMoment({ ...facts, side: null });
  expect(watching.watching).toBe(true);
  expect(watching.viewerToMove).toBeNull();
});

test('a game played against oneself has no turns to announce', () => {
  const local = { ...started, black: { kind: 'local', person: '' } } as const;
  expect(sessionMoment({ ...facts, game: local }).viewerToMove).toBeNull();
});

test('the viewer is not prompted to act while a stand-in holds their seat', () => {
  const game: GameSession = {
    ...started,
    sides: ['white', 'black', 'red'],
    standIns: ['white'],
    awaiting: ['white'],
  };
  expect(sessionMoment({ ...facts, game }).viewerToMove).toBeNull();
});

test('a running simulation is the position, and it has no last action nor turns', () => {
  const moment = sessionMoment({ ...facts, simulationPosition: 'live:7' });
  expect(moment.position).toBe('live:7');
  expect(moment.action).toBeNull();
  expect(moment.viewerToMove).toBeNull();
});

test('the last move of the game is the action that reached its position', () => {
  const moved = {
    ...started,
    moves: [{ uci: 'a', san: 'A' }],
    fen: 'fixture:1',
  };
  const moment = sessionMoment({ ...facts, game: moved });
  expect(moment.action).toBe('a');
  expect(moment.position).toBe('fixture:1');
});

const fixtureRules: GameRules = {
  id: 'fixture',
  recognizes: (position) => position.startsWith('fixture:'),
  initial: () => 'fixture:0',
  play: () => null,
  replay: (actions, ply) =>
    'fixture:' + (actions.slice(0, ply).join('') || '0'),
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const turns = createTurnGames([{ rules: fixtureRules, capabilities: {} }]);

function presentationWith(cues: GameCues): GamePresentation<JSX.Element> {
  return {
    id: 'fixture',
    name: () => 'Fixture',
    canFlip: true,
    Board: () => null,
    sideLabel: (side) => side,
    endingDescription: (reason) => reason,
    endingLabel: (reason) => reason,
    cues,
    frame: {
      drawOffers: true,
      players: fixedPlayers(2),
      options: [],
      seats: {
        stat: () => null,
        facts: () => [],
        out: () => false,
      },
      createBoard: boardOnly(() => null),
      turnStatus: () => null,
      result: () => ({ scoreLabel: null, standings: [] }),
    },
  };
}

function mountReview(actions: string, rules = turns) {
  const played = (moves: string): GameSession => ({
    ...started,
    fen: 'fixture:' + (moves || '0'),
    moves: [...moves].map((uci) => ({ uci, san: uci.toUpperCase() })),
  });
  const [current, setCurrent] = createSignal(played(actions));
  const mounted: ReturnType<typeof useGameSessionReview>[] = [];
  function Review(): JSX.Element {
    const games = createMemo(() => ({
      current: current(),
      history: [],
      elsewhere: null,
    }));
    mounted.push(useGameSessionReview({ current, games }));
    return null;
  }
  render(() => (
    <TurnGamesProvider
      rules={rules}
      presentations={[presentationWith(() => [])]}
    >
      <Review />
    </TurnGamesProvider>
  ));
  const review = mounted[0];
  if (!review) throw new Error('Review did not mount');
  return {
    review,
    update: (moves: string) => {
      setCurrent(played(moves));
      flush();
    },
  };
}

test('the last move stays in review until returning to live play', () => {
  const { review } = mountReview('a');
  expect(review.live()).toBe(true);
  review.setReviewing(true);
  flush();
  expect(review.live()).toBe(false);
  review.seek(1);
  flush();
  expect(review.live()).toBe(false);
  review.seek(0);
  flush();
  expect(review.live()).toBe(false);
  review.seek(1);
  flush();
  expect(review.live()).toBe(false);
  review.returnLive();
  flush();
  expect(review.live()).toBe(false);
  review.setReviewing(false);
  flush();
  expect(review.live()).toBe(true);
});

test('a removed move leaves manual review at the last surviving move until the viewer seeks', () => {
  const { review, update } = mountReview('abc');
  review.setReviewing(true);
  review.seek(3);
  flush();
  update('ab');
  expect(review.displayedPly()).toBe(2);
  expect(review.lastAction()).toBe('b');
  expect(review.fen()).toBe('fixture:ab');
  expect(review.live()).toBe(false);
  update('abd');
  expect(review.displayedPly()).toBe(2);
  expect(review.lastAction()).toBe('b');
  review.seek(3);
  flush();
  expect(review.lastAction()).toBe('d');
  expect(review.live()).toBe(false);
});

test('review keeps an earlier choice and handles takeback and replay arriving together', () => {
  const { review, update } = mountReview('abc');
  review.setReviewing(true);
  review.seek(1);
  flush();
  update('ab');
  expect(review.displayedPly()).toBe(1);
  expect(review.lastAction()).toBe('a');
  update('db');
  expect(review.displayedPly()).toBe(0);
  expect(review.lastAction()).toBeNull();
  expect(review.fen()).toBe('fixture:0');
  expect(review.live()).toBe(false);
});

function listening(cues: GameCues) {
  const heard: GameCue[] = [];
  const arrivals: (GameArrival | null)[] = [];
  const [moment, setMoment] = createSignal<GameCueMoment>(IDLE_MOMENT);
  function Listener(): JSX.Element {
    const arrival = useGameCues(moment);
    createEffect(arrival, (now) => {
      arrivals.push(now);
    });
    return null;
  }
  render(() => (
    <GameCuePortProvider port={{ play: (cue) => heard.push(cue) }}>
      <TurnGamesProvider rules={turns} presentations={[presentationWith(cues)]}>
        <Listener />
      </TurnGamesProvider>
    </GameCuePortProvider>
  ));
  return {
    heard,
    arrivals,
    show: (next: GameCueMoment) => {
      setMoment(next);
      flush();
    },
  };
}

test('the framework plays what the game declares for a move, then the lifecycle cues', () => {
  const listener = listening(({ mover }) =>
    mover === 'opponent' ? ['capture'] : ['move']
  );
  const playing: GameCueMoment = {
    ...IDLE_MOMENT,
    gameId: 'g1',
    phase: 'playing',
    position: 'fixture:0',
    viewerToMove: false,
  };
  listener.show(playing);
  expect(listener.heard).toEqual([]);
  listener.show({ ...playing, position: 'fixture:1', viewerToMove: true });
  expect(listener.heard).toEqual(['capture', 'your-turn']);
  listener.show({
    ...playing,
    position: 'fixture:2',
    viewerToMove: false,
    phase: 'over',
    ending: 'win',
  });
  expect(listener.heard).toEqual(['capture', 'your-turn', 'move', 'win']);
});

test('the move that ends the game is handed on, from the position before it, to the board that replaces the live one', () => {
  const listener = listening(() => ['move']);
  const playing: GameCueMoment = {
    ...IDLE_MOMENT,
    gameId: 'g1',
    phase: 'playing',
    position: 'fixture:0',
    viewerToMove: true,
  };
  listener.show(playing);
  listener.show({ ...playing, position: 'fixture:1', viewerToMove: false });
  expect(listener.arrivals.at(-1)).toBeNull();
  listener.show({
    ...playing,
    position: 'fixture:2',
    phase: 'over',
    ending: 'win',
  });
  expect(listener.arrivals.at(-1)).toEqual({
    before: 'fixture:1',
    after: 'fixture:2',
  });
});

test('checkmate and stalemate endings produce dramatic ending events', () => {
  expect(
    sessionEndingEvent({
      ...finished('white wins by checkmate'),
      outcomeReason: 'checkmate',
    })
  ).toBe('checkmate');
  expect(
    sessionEndingEvent({ ...finished('draw'), outcomeReason: 'stalemate' })
  ).toBe('stalemate');
  expect(sessionEndingEvent(finished('white wins by checkmate'))).toBe(
    'checkmate'
  );
  expect(sessionEndingEvent(finished('white wins by resignation'))).toBeNull();
  expect(sessionEndingEvent(started)).toBeNull();
});

test('timed sessions emit low-on-time once and tick down the final five seconds', () => {
  const { clock, timers } = createHarnessClock({ startMs: 1000 });
  const heard: GameCue[] = [];
  const timed: GameSession = {
    ...started,
    minutes: 1,
    turn: 'white',
    turnStartedAt: 1000,
    remaining: { white: 12_000, black: 60_000, red: 0, blue: 0 },
  };
  const [game] = createSignal<GameSession | null>(timed);
  function ClockWatcher(): JSX.Element {
    useSessionClockCues({ game, side: () => 'white' });
    return null;
  }
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <GameCuePortProvider port={{ play: (cue) => heard.push(cue) }}>
        <ClockWatcher />
      </GameCuePortProvider>
    </ClockProvider>
  ));
  flush();
  expect(heard).toEqual([]);
  clock.advance(2_000);
  flush();
  expect(heard).toEqual(['low-on-time']);
  clock.advance(5_000);
  flush();
  expect(heard).toEqual(['low-on-time', 'clock-tick']);
  for (let step = 0; step < 4; step += 1) {
    clock.advance(1_000);
    flush();
  }
  expect(heard).toEqual([
    'low-on-time',
    'clock-tick',
    'clock-tick',
    'clock-tick',
    'clock-tick',
    'countdown-final',
  ]);
});

test('useGameCues resolves rules.forPosition once per gameId across live frame updates', () => {
  const lookups: string[] = [];
  const heard: GameCue[] = [];
  const trackedRules = {
    ...turns,
    forPosition: (position: string) => {
      lookups.push(position);
      return turns.forPosition(position);
    },
  };
  const [moment, setMoment] = createSignal<GameCueMoment>(IDLE_MOMENT);
  function Listener(): JSX.Element {
    useGameCues(moment);
    return null;
  }
  render(() => (
    <GameCuePortProvider port={{ play: (cue) => heard.push(cue) }}>
      <TurnGamesProvider
        rules={trackedRules}
        presentations={[presentationWith(() => ['move'])]}
      >
        <Listener />
      </TurnGamesProvider>
    </GameCuePortProvider>
  ));
  const playing: GameCueMoment = {
    ...IDLE_MOMENT,
    gameId: 'match-1',
    phase: 'playing',
    position: 'fixture:0',
    viewerToMove: null,
  };
  setMoment(playing);
  flush();
  for (let tick = 1; tick <= 6; tick += 1) {
    setMoment({ ...playing, position: `fixture:${tick}` });
    flush();
  }
  expect(lookups).toEqual(['fixture:1']);
  expect(heard).toHaveLength(6);

  setMoment({ ...playing, gameId: 'match-2', position: 'fixture:0' });
  flush();
  setMoment({ ...playing, gameId: 'match-2', position: 'fixture:1' });
  flush();
  setMoment({ ...playing, gameId: 'match-2', position: 'fixture:2' });
  flush();
  expect(lookups).toEqual(['fixture:1', 'fixture:1']);
  expect(heard).toHaveLength(8);
});

test('equivalent session snapshots reuse review replay and public move history', () => {
  const replay = mock(fixtureRules.replay);
  const moves = mock(fixtureRules.moves);
  const tracked: GameRules = { ...fixtureRules, replay, moves };
  const rules = createTurnGames([{ rules: tracked, capabilities: {} }]);
  const { review, update } = mountReview('abc', rules);
  expect(review.fen()).toBe('fixture:abc');
  const log = review.playedMoves();
  replay.mockClear();
  moves.mockClear();
  for (let i = 0; i < 10; i++) {
    update('abc');
    review.fen();
    review.playedMoves();
  }
  expect([replay.mock.calls.length, moves.mock.calls.length]).toEqual([0, 0]);
  expect(review.playedMoves()).toBe(log);
  update('abd');
  expect(review.fen()).toBe('fixture:abd');
  expect(review.playedMoves()).not.toBe(log);
  expect(moves).toHaveBeenCalledTimes(1);
});
