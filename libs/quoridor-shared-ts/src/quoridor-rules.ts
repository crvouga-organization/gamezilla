import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  GameBots,
  GameRecordMetadata,
  GameRules,
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import {
  configureQuoridor,
  decodeQuoridor,
  encodeQuoridor,
  legalQuoridorActions,
  newQuoridor,
  playQuoridor,
  type Quoridor,
  type QuoridorMode,
  replayQuoridor,
} from './quoridor';
import { chooseQuoridorAction } from './quoridor-bot';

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

function playMove(mode: QuoridorMode, position: string, action: string) {
  let game: Quoridor;
  try {
    game = decodeQuoridor(position);
  } catch {
    return null;
  }
  if (game.mode !== mode) return null;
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

export function createQuoridorRules(mode: QuoridorMode): GameRules {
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
    recognizes: (position) => {
      if (
        !position.startsWith(`quoridor:1:${mode}:`) &&
        !position.startsWith(`quoridor:2:${mode}:`)
      )
        return false;
      try {
        return decodeQuoridor(position).mode === mode;
      } catch {
        return false;
      }
    },
    initial: () => encodeQuoridor(newQuoridor(mode)),
    play: (position, action) => playMove(mode, position, action),
    replay: (actions, ply) =>
      encodeQuoridor(replayQuoridor(mode, actions, ply)),
    legal: (position) => legalQuoridorActions(decodeQuoridor(position)),
    canWin: (_position, side) => sides.includes(side),
    moves: (position) => recordedQuoridorMoves(decodeQuoridor(position)),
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
