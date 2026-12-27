import { present } from '@platform/assert-shared/present';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { Message } from '@platform/message-shared/message';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import {
  ChangeGameSession,
  GameSessionProgressed,
  GameSessionsChanged,
} from '@product/game-session-shared/game-session-commands';
import { GameSessionHandShown } from '@product/game-session-shared/game-session-hands';
import { GameSessionSetupChosen } from '@product/game-session-shared/game-session-setup';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { currentGame, PEOPLE } from '../src/table';
import type { TableFault } from '../src/table-room';
import { tableTarget } from '../src/table-target';
import { TURN_GAMES } from '../src/targets';

function gameNamed(id: string): TurnHarnessGame {
  return present(
    TURN_GAMES.find(({ shared }) => shared.id === id),
    `${id} is a registered turn game`
  );
}

const CONNECT_FOUR = gameNamed('connect-four');
const BATTLESHIP = gameNamed('battleship');

function isMove(command: Message): boolean {
  return ChangeGameSession.is(command) && command.payload.operation === 'move';
}

const ANYONE_MOVES: TableFault = {
  decide: (decide) => (state, context, command) => {
    if (!isMove(command)) return decide(state, context, command);
    const game = currentGame(state);
    return decide(
      state,
      { ...context, identity: game[game.turn].person },
      command
    );
  },
};

const CHANGES_WHILE_REFUSING: TableFault = {
  decide: (decide) => (state, context, command) => {
    const result = decide(state, context, command);
    const game = GameSessionsAttr.from(state).current;
    if (!result.ok && isMove(command) && game !== null)
      Object.assign(game, { revision: game.revision + 1 });
    return result;
  },
};

const LISTS_TWICE: TableFault = {
  decide: (decide) => (state, context, command) => {
    const result = decide(state, context, command);
    if (!result.ok) return result;
    return {
      ...result,
      events: result.events.map((event) =>
        GameSessionProgressed.is(event)
          ? GameSessionProgressed({
              ...event.payload,
              moves: event.payload.moves.flatMap((move) => [move, move]),
            })
          : event
      ),
    };
  },
};

function wrongUndo(
  change: (restored: GameSession, previous: GameSession) => GameSession
): TableFault {
  return {
    decide: (decide) => (state, context, command) => {
      const result = decide(state, context, command);
      const undoing =
        ChangeGameSession.is(command) &&
        command.payload.operation === 'approveUndo';
      if (!result.ok || !undoing) return result;
      const previous = currentGame(state);
      return {
        ...result,
        events: result.events.map((event) =>
          GameSessionsChanged.is(event)
            ? GameSessionsChanged({
                ...event.payload,
                games: {
                  ...event.payload.games,
                  current:
                    event.payload.games.current === null
                      ? null
                      : change(event.payload.games.current, previous),
                },
              })
            : event
        ),
      };
    },
  };
}

function devicePlays(uci: string): TableFault {
  return {
    decide: (decide) => (state, context, command) =>
      decide(
        state,
        context,
        !context.authority && ChangeGameSession.is(command) && isMove(command)
          ? ChangeGameSession({
              ...command.payload,
              operation: 'move',
              uci,
              ply: currentGame(state).moves.length,
            })
          : command
      ),
  };
}

function isAgreement(command: Message): boolean {
  return ChangeGameSession.is(command) && command.payload.operation === 'agree';
}

const ANYONE_AGREES: TableFault = {
  decide: (decide) => (state, context, command) => {
    if (!isAgreement(command)) return decide(state, context, command);
    const { drawOfferedBy } = currentGame(state);
    const identity = PEOPLE.find((person) => person !== drawOfferedBy);
    return decide(
      state,
      { ...context, identity: identity ?? context.identity },
      command
    );
  },
};

function rules(change: (rules: GameRules) => Partial<GameRules>): TableFault {
  return { rules: (correct) => ({ ...correct, ...change(correct) }) };
}

function forgetful(
  correct: GameRules,
  changeWinner = false
): Partial<GameRules> {
  const asked = new Map<string, number>();
  return {
    play: (position, action, history, actions) => {
      const question = `${position} ${action}`;
      const times = (asked.get(question) ?? 0) + 1;
      asked.set(question, times);
      const played = correct.play(position, action, history, actions);
      if (played === null || times < 3) return played;
      if (changeWinner)
        return played.winner === null ? played : { ...played, winner: 'draw' };
      return { ...played, label: `${played.label}?` };
    },
  };
}

type Known = readonly [
  name: string,
  breaks: string,
  fault: TableFault,
  game?: TurnHarnessGame,
];

const LONG_POSITION = 12;

const KNOWN: readonly Known[] = [
  [
    'loses the owners’ private setups on their devices',
    'game.reopened-table-keeps-play',
    { audience: (event) => (GameSessionSetupChosen.is(event) ? [] : null) },
    BATTLESHIP,
  ],
  [
    'acknowledges moves without advancing the game',
    'game.reopened-table-keeps-play',
    {
      decide: (decide) => (state, context, command) => {
        const reply = decide(state, context, command);
        return isMove(command) && reply.ok ? { ...reply, events: [] } : reply;
      },
    },
  ],
  [
    'loses a private hand during delivery',
    'game.players-see-their-current-hand',
    {
      decide: (decide) => (state, context, command) => {
        const result = decide(state, context, command);
        return result.ok
          ? {
              ...result,
              events: result.events.filter(
                (event) => !GameSessionHandShown.is(event)
              ),
            }
          : result;
      },
    },
    gameNamed('hearts'),
  ],
  ['lets anyone move', 'game.only-the-side-to-move-plays', ANYONE_MOVES],
  [
    'accepts a misspelled action',
    'game.only-offered-moves-are-accepted',
    rules(({ play }) => ({
      play: (position, action, history, actions) =>
        play(position, action.trim(), history, actions),
    })),
  ],
  [
    'refuses one of the moves it offers',
    'game.offered-moves-are-accepted',
    rules(({ play }) => ({
      play: (position, action, history, actions) =>
        action === '6' ? null : play(position, action, history, actions),
    })),
  ],
  [
    'changes the game while it refuses a move',
    'game.refused-moves-change-nothing',
    CHANGES_WHILE_REFUSING,
  ],
  ['lists a move twice', 'game.every-move-is-listed-once', LISTS_TWICE],
  [
    'still offers a move after the victory',
    'game.finished-games-stay-finished',
    rules(({ legal }) => ({
      legal: (position) => {
        const offered = legal(position);
        return offered.length === 0 ? ['0'] : offered;
      },
    })),
  ],
  [
    'offers nothing to a side that has to move',
    'game.running-games-offer-a-move',
    rules(({ legal }) => ({
      legal: (position) =>
        position.length > LONG_POSITION ? [] : legal(position),
    })),
  ],
  [
    'forgets to tell the watcher',
    'game.readers-agree',
    { audience: () => PEOPLE },
  ],
  [
    'replays one move too few',
    'game.move-list-rebuilds-the-position',
    rules(({ replay }) => ({
      replay: (actions, ply, retained) =>
        replay(actions, Math.max(0, ply - 1), retained),
    })),
  ],
  [
    'answers differently the third time',
    'game.same-history-same-answer',
    rules(forgetful),
  ],
  [
    'calls a win a draw when asked again',
    'game.same-history-same-answer',
    rules((correct) => forgetful(correct, true)),
  ],
  [
    'lets anyone agree to a draw',
    'game.draw-offers-follow-the-rules',
    ANYONE_AGREES,
  ],
  [
    'shows the position after a move as the one before it',
    'game.the-record-shows-every-move',
    rules(({ moves }) => ({
      moves: (position, result, actions) =>
        moves(position, result, actions).map((shown) => ({
          ...shown,
          before: shown.after,
        })),
    })),
  ],
  [
    'claims the positions of every other game',
    'game.positions-belong-to-one-game',
    rules(() => ({ recognizes: () => true })),
  ],
  [
    'shows another move on the device',
    'game.prediction-equals-authority',
    devicePlays('3'),
  ],
  [
    'refuses a legal move on the device',
    'game.prediction-equals-authority',
    devicePlays('7'),
  ],
  [
    'keeps the turn when a move is taken back',
    'game.undo-restores-the-position',
    wrongUndo((restored, previous) => ({ ...restored, turn: previous.turn })),
  ],
  [
    'rewrites a retained move label on undo',
    'game.undo-restores-the-position',
    wrongUndo((restored) => ({
      ...restored,
      moves: restored.moves.map((move) => ({ ...move, san: '?' })),
    })),
  ],
  [
    'sends every secret to everyone',
    'game.secrets-stay-with-their-owner',
    { audience: () => null },
    BATTLESHIP,
  ],
  [
    'lets its bot choose an unknown action',
    'game.bots-play-offered-moves',
    { botChooses: () => '7' },
  ],
];

export const TABLE_DEFECTS: readonly KnownDefect[] = KNOWN.map(
  ([name, breaks, fault, game = CONNECT_FOUR]) => ({
    name: `a game that ${name}`,
    breaks,
    faulty: tableTarget(game, fault, '@defect'),
    correct: tableTarget(game),
  })
);
