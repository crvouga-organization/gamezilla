import { expect, test } from 'bun:test';
import type { RoomState } from '@platform/room-shared/types';
import {
  createTurnGames,
  type GameRules,
  gameFamily,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { replayNotation } from '@product/game-session-client/replay-notation';
import { replayTime } from '@product/game-session-client/replay-time';
import type { GameHistoryRecord } from '@product/game-session-client/use-game-records';
import {
  isTurnHarnessGame,
  type TurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { recordedLine } from '@product/game-session-harness/played-rules';
import { gameSessionWinners } from '@product/game-session-shared/game-session-outcome';
import {
  finishGameSession,
  playGameSessionChoice,
  playGameSessionMove,
} from '@product/game-session-shared/game-session-play';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import {
  GameSessionTimesAttr,
  type TurnTime,
  trackTurn,
} from '@product/game-session-shared/game-session-times';
import { present } from './present-value';

const games = createTurnGames(HARNESS_GAMES.map((g) => g.shared.registration));
const timeControl = { minutes: 5, incrementSeconds: 2, daysPerMove: 0 };

function start(position: string) {
  const game = newGameSession({
    id: 'timed',
    creator: 'alice',
    position,
    sides: gameSides(games.forPosition(position)),
  });
  const started = present(
    playGameSessionChoice(
      {
        ...game,
        minutes: timeControl.minutes,
        increment: timeControl.incrementSeconds,
      },
      { gameId: game.id, revision: game.revision, operation: 'start' },
      { actor: 'alice', now: 0 },
      games
    ),
    'timed start'
  );
  return started.setupReady === undefined
    ? started
    : { ...started, setupReady: [...started.sides] };
}

const jsonGames = new Set([
  'connect-four',
  'battleship',
  'quoridor',
  'word-tiles',
]);

function checkExport(
  variant: TurnHarnessGame,
  record: GameHistoryRecord,
  expected: (TurnTime | null)[]
) {
  const { setups, knownDeal } = variant.fixtures;
  const players = record.participants.map(({ side }) => ({ plainName: side }));
  const read = present(variant.readRecord, 'public record reader');
  const labels = record.moves.map((move) => move.label);
  function exported(changes: Partial<GameHistoryRecord>) {
    const text = present(
      replayNotation(
        {
          ...record,
          setup: setups?.white ?? null,
          hand: knownDeal?.hands?.[0]?.white ?? null,
          ...changes,
        },
        players,
        games
      ),
      'public replay notation'
    );
    expect(read(text).moves).toEqual(labels);
    for (const fleet of Object.values(setups ?? {}))
      expect(text).not.toContain(fleet);
    for (const hands of knownDeal?.hands ?? [])
      for (const rack of Object.values(hands)) expect(text).not.toContain(rack);
    expect(text).not.toContain('"bag"');
    const data: unknown = JSON.parse(text);
    return data;
  }
  expect(exported({})).toHaveProperty('metadata.turnTimes', expected);
  const gap = expected.map((time, ply) => (ply === 1 ? null : time));
  expect(exported({ turnTimes: gap })).toHaveProperty(
    'metadata.turnTimes',
    gap
  );
  expect(exported({ untimed: true, timeControl: null })).not.toHaveProperty(
    'metadata.turnTimes'
  );
  expect(exported({ turnTimes: expected.slice(1) })).not.toHaveProperty(
    'metadata.turnTimes'
  );
}

function checkReplay(
  game: GameSession,
  state: RoomState,
  expected: (TurnTime | null)[]
) {
  const actions = game.moves.map((move) => move.uci);
  const rules = present(games.turnsForPosition(game.fen), 'turn rules');
  const record: GameHistoryRecord = {
    id: game.id,
    position: game.fen,
    participants: game.sides.map((side) => ({
      side,
      person: side,
      local: true,
      bot: false,
    })),
    actions,
    moves: rules.moves(game.fen, '', actions),
    result: game.outcome === 'draw' ? 'draw' : 'won',
    winners: gameSessionWinners(game),
    reason: game.outcomeReason,
    setup: null,
    hand: null,
    endedAt: null,
    matched: false,
    timeControl,
    turnTimes: GameSessionTimesAttr.from(state)[game.id],
  };
  expect(record.turnTimes).toEqual(expected);
  expect(record.moves.map((_, i) => replayTime(record, i) ?? null)).toEqual(
    expected
  );
  if (jsonGames.has(gameFamily(rules))) {
    const variant = HARNESS_GAMES.find((g) => g.shared.id === rules.id);
    if (!variant || !isTurnHarnessGame(variant)) throw new Error(rules.id);
    checkExport(variant, record, expected);
  }
}

function checkLine(
  position: string,
  actions: readonly string[],
  victory = false
) {
  let game = start(position);
  let state: RoomState = GameSessionsAttr({ current: game, history: [] });
  const expected: (TurnTime | null)[] = [];
  let now = 0;
  for (const [index, action] of actions.entries()) {
    const side = game.turn;
    const spentMs = 125 + index;
    const remainingMs =
      game.remaining[side] - spentMs + timeControl.incrementSeconds * 1000;
    now += spentMs;
    const simultaneous = game.awaiting.length > 0;
    const ready = simultaneous
      ? { ...game, committed: game.awaiting, awaiting: [] }
      : game;
    const next = present(
      playGameSessionMove(ready, action, now, games),
      action
    );
    if (simultaneous) expect(next.remaining).toEqual(game.remaining);
    else expect(next.remaining[side]).toBe(remainingMs);
    expected.push(simultaneous ? null : { side, spentMs, remainingMs });
    state = {
      ...state,
      ...trackTurn(state, next),
      ...GameSessionsAttr({ current: next, history: [] }),
    };
    game = next;
  }
  if (victory) expect(gameSessionWinners(game)).toEqual(['white']);
  if (game.status === 'active')
    game = finishGameSession(game, 'draw', now, 'agreement');
  checkReplay(game, state, expected);
  return expected.map((time) => time?.side);
}

function checkTurnRotation(rules: GameRules, position: string) {
  let current = position;
  const sides = gameSides(rules);
  const line: string[] = [];
  for (const side of sides) {
    const action = present(rules.legal(current)[0], side);
    current = present(rules.play(current, action, '', line), action).position;
    line.push(action);
  }
  expect(checkLine(position, line)).toEqual([...sides]);
}

function configured(variant: TurnHarnessGame, choices: string[]) {
  const { rules } = variant.shared.turnGame;
  const position = choices.reduce(
    (current, choice) =>
      present(rules.configuration?.apply(current, choice), choice),
    rules.initial()
  );
  const fixture = {
    ...variant,
    shared: { turnGame: { rules: { ...rules, initial: () => position } } },
  };
  const family = gameFamily(rules);
  if (family === 'word-tiles') {
    const sides = gameSides(rules);
    const hidden = present(rules.hands, 'tile racks').deal(position, () => 0.5);
    const line = recordedLine(
      { ...fixture, fixtures: { knownDeal: { draws: [0.5], hidden } } },
      sides.map(() => 'pass')
    );
    expect(checkLine(position, line)).toEqual([...sides]);
  } else if (family === 'quoridor' || family === 'chess') {
    checkTurnRotation(rules, position);
  } else if (rules.setup) {
    const shots = ['f2', 'g2', 'a1', 'a2'];
    const sides = checkLine(position, recordedLine(fixture, shots));
    expect(sides).toEqual(
      choices.includes('streak')
        ? ['white', 'white', 'white', 'black']
        : ['white', 'black', 'white', 'black']
    );
  } else if (rules.hands) {
    const line = recordedLine(
      fixture,
      variant.fixtures.firstSideVictory.slice(0, 9)
    );
    const sides = checkLine(position, line);
    expect(sides).toEqual([
      undefined,
      'white',
      'black',
      'red',
      'blue',
      'black',
      'red',
      'blue',
      'white',
    ]);
  } else {
    const line = variant.fixtures.firstSideVictory.map((column) =>
      present(rules.legal(position)[Number(column)], column)
    );
    if (choices.includes('series-2'))
      checkLine(position, [...line, ...line, ...line], true);
    else checkLine(position, line);
  }
}

for (const variant of HARNESS_GAMES) {
  if (!isTurnHarnessGame(variant)) continue;
  test(
    variant.shared.id +
      ' records the moving side and post-increment balance through the winning move',
    () => {
      const line = recordedLine(variant, variant.fixtures.firstSideVictory);
      checkLine(variant.shared.turnGame.rules.initial(), line, true);
    }
  );
  for (const choice of variant.configurationChoices ?? [])
    test(variant.shared.id + ' records turn clocks with ' + choice, () =>
      configured(variant, [choice])
    );
  if (variant.shared.id === 'battleship')
    test('repeat shots with powers retain the shooter clock', () =>
      configured(variant, ['streak', 'powers-on']));
  if (variant.shared.id === 'connect-four')
    test('a best of three retains both clocks across board resets', () =>
      configured(variant, ['series-2']));
}
