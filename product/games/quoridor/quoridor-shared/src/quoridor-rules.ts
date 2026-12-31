import { present } from '@platform/assert-shared/present';
import type {
  GameBots,
  GameRecordMetadata,
  GameRules,
  GameSide,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import {
  configureQuoridor,
  decodeQuoridor,
  encodeQuoridor,
  legalQuoridorActions,
  newQuoridor,
  playQuoridor,
  quoridorSetup,
  replayQuoridor,
} from './quoridor';
import { chooseQuoridorAction } from './quoridor-bot';
import type { QuoridorMode } from './quoridor-config';
import type { Quoridor } from './quoridor-geometry';

export const QUORIDOR_SIDES = ['white', 'black', 'red', 'blue'] as const;
export const QUORIDOR_IDS = {
  classic: 'quoridor',
  four: 'quoridor-four',
  hill: 'quoridor-hill',
} as const;

function sideAt(index: number): GameSide {
  return present(QUORIDOR_SIDES[index], 'QUORIDOR_SIDES[index]');
}

function recordedQuoridorMoves(game: Quoridor): readonly RecordedMove[] {
  let previous = newQuoridor(game.mode, {
    size: game.size,
    walls: game.startingWalls,
  });
  return game.actions.map((action) => {
    const next = present(
      playQuoridor(previous, action),
      'playQuoridor(previous, action)'
    );
    const record = {
      action,
      label: action,
      before: encodeQuoridor(previous),
      after: encodeQuoridor(next),
    };
    previous = next;
    return record;
  });
}

function victoryReason(mode: QuoridorMode): string {
  if (mode === 'hill') return 'hill reached';
  if (mode === 'four') return 'opposite edge reached';
  return 'opposite row reached';
}

function quoridorConfiguration(
  mode: QuoridorMode
): NonNullable<GameRules['configuration']> {
  return {
    apply: (position, choice) => {
      const configured = configureQuoridor(position, choice);
      if (configured === null) return null;
      return decodeQuoridor(configured).mode === mode ? configured : null;
    },
    restart: (position) => {
      const game = decodeQuoridor(position);
      return encodeQuoridor(
        newQuoridor(mode, { size: game.size, walls: game.startingWalls })
      );
    },
  };
}

function readQuoridor(
  mode: QuoridorMode,
  position: string,
  history = '',
  actions: readonly string[] = []
): Quoridor | null {
  if (
    !position.startsWith(`quoridor:1:${mode}:`) &&
    !position.startsWith(`quoridor:2:${mode}:`)
  )
    return null;
  try {
    const game = decodeQuoridor(position);
    if (game.mode !== mode) return null;
    if (history && history !== game.actions.join(',')) return null;
    if (
      actions.length &&
      (actions.length !== game.actions.length ||
        !game.actions.every((action, index) => actions[index] === action))
    )
      return null;
    return game;
  } catch {
    return null;
  }
}

function playMove(game: Quoridor | null, mode: QuoridorMode, action: string) {
  if (game === null) return null;
  const next = playQuoridor(game, action);
  if (next === null) return null;
  return {
    position: encodeQuoridor(next),
    history: next.actions.join(','),
    turn: sideAt(next.turn),
    label: action,
    winner: next.winner === null ? null : sideAt(next.winner),
    reason: next.winner === null ? null : victoryReason(mode),
  };
}

function createQuoridorRules(mode: QuoridorMode): GameRules {
  const sides =
    mode === 'classic' ? QUORIDOR_SIDES.slice(0, 2) : QUORIDOR_SIDES;
  return {
    id: QUORIDOR_IDS[mode],
    family: 'quoridor',
    turnRejection: (turn, player) => {
      if (player === null) return 'not a Quoridor player';
      const names =
        mode === 'classic'
          ? ['South', 'North']
          : ['South', 'West', 'North', 'East'];
      return 'Quoridor turn: ' + names[QUORIDOR_SIDES.indexOf(turn)];
    },
    sides,
    configuration: quoridorConfiguration(mode),
    recognizes: (position) => readQuoridor(mode, position) !== null,
    initial: () => encodeQuoridor(newQuoridor(mode)),
    play: (position, action, history, actions) =>
      playMove(readQuoridor(mode, position, history, actions), mode, action),
    replay: (actions, ply, retained) =>
      encodeQuoridor(
        replayQuoridor(
          mode,
          actions,
          ply,
          retained === undefined ? {} : quoridorSetup(retained)
        )
      ),
    legal(position) {
      const game = readQuoridor(mode, position);
      return game === null ? [] : legalQuoridorActions(game);
    },
    canWin(position, side) {
      const game = readQuoridor(mode, position);
      if (game === null) return false;
      const seat = QUORIDOR_SIDES.indexOf(side);
      return (
        seat >= 0 &&
        seat < game.pawns.length &&
        (game.winner === null || game.winner === seat)
      );
    },
    moves(position, history, actions) {
      const game = readQuoridor(mode, position, history, actions);
      return game === null ? [] : recordedQuoridorMoves(game);
    },
  };
}

export const quoridorRules = createQuoridorRules('classic');
export const quoridorFourRules = createQuoridorRules('four');
export const quoridorHillRules = createQuoridorRules('hill');
export const quoridorBots: GameBots = {
  difficulties: ['easy', 'medium', 'hard'],
  choose: (position, difficulty, random) =>
    chooseQuoridorAction(decodeQuoridor(position), difficulty, random),
};

export function quoridorRecord(
  position: string,
  _history: string,
  metadata: GameRecordMetadata
): string {
  const game = decodeQuoridor(position);
  return JSON.stringify({
    game: QUORIDOR_IDS[game.mode],
    mode: game.mode,
    size: game.size,
    startingWalls: game.startingWalls,
    metadata,
    position,
    actions: game.actions,
  });
}
