import { isTurnRules } from '@platform/turn-game-shared/game-capabilities';
import type {
  GamePresentation,
  PortableGame,
} from '@platform/turn-game-shared/game-presentation';
import {
  type GamePositionRules,
  type GameSide,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import type { GameHistoryRecord } from './use-game-records';

export const FILE_LIMIT = 8 * 1024 * 1024;
export const GAME_LIMIT = 262144;
type Format = Pick<
  GamePresentation,
  'id' | 'historyPgn' | 'publicHistoryPosition'
>;

function publicPosition(game: Format, position: string) {
  return game.publicHistoryPosition?.(position) ?? position;
}

function serialize(game: Format, row: PortableGame) {
  const { position, moves, endedAt, result, winners } = row;
  if (game.historyPgn)
    return game.historyPgn.write({ position, moves, endedAt, result, winners });
  return JSON.stringify({
    version: 1,
    game: game.id,
    endedAt,
    result,
    winners,
    position: publicPosition(game, position),
    moves: moves.map(({ action, label }) => ({ action, label })),
  });
}

export function historyFile(game: Format, rows: readonly PortableGame[]) {
  return (
    rows
      .map((row) => serialize(game, row))
      .join(game.historyPgn ? '\n\n' : '\n') + '\n'
  );
}

export function splitArchive(source: string, game: Format) {
  const text = source.trim().replaceAll('\r\n', '\n');
  if (!text || text.length > FILE_LIMIT) return [];
  const entries = text.split(
    game.historyPgn ? /\n[ \t]*\n(?=\[Event\s)/ : /\n/,
    50001
  );
  return entries.length > 50000 ? [] : entries;
}

function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function validWinners(
  value: unknown,
  sides: readonly GameSide[]
): value is GameSide[] {
  return (
    Array.isArray(value) &&
    value.length <= sides.length &&
    value.every((w) => sides.some((side) => side === w)) &&
    new Set(value).size === value.length
  );
}
function validResult(
  result: unknown,
  winners: GameSide[]
): result is PortableGame['result'] {
  return (
    result === 'draw' ||
    (result === 'won' && winners.length > 0) ||
    (result === 'aborted' && winners.length === 0)
  );
}
function validDate(value: unknown): value is string | null {
  return (
    value === null ||
    (typeof value === 'string' && Number.isFinite(Date.parse(value)))
  );
}
function validPosition(
  game: Format,
  rules: GamePositionRules,
  value: unknown
): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 65536 &&
    publicPosition(game, value) === value &&
    rules.recognizes(value)
  );
}
function readActions(moves: unknown) {
  if (!Array.isArray(moves) || moves.length > 2048) return null;
  const actions: string[] = [];
  for (const move of moves) {
    if (!object(move)) return null;
    const action = move['action'];
    if (action === undefined) continue;
    if (typeof action !== 'string' || action.length > 1024) return null;
    actions.push(action);
  }
  return actions;
}
function replayMoves(
  rules: GamePositionRules,
  position: string,
  moves: unknown
) {
  const actions = readActions(moves);
  if (!actions || !Array.isArray(moves)) return null;
  const replay = isTurnRules(rules) ? rules.moves(position, '', actions) : [];
  if (
    replay.length !== moves.length ||
    replay.some((move, i) => {
      const item = moves[i];
      return (
        !object(item) ||
        move.label !== item['label'] ||
        move.action !== item['action']
      );
    })
  )
    return null;
  if (replay.length && replay.at(-1)?.after !== position) return null;
  return replay;
}
function readPlain(
  game: Format,
  rules: GamePositionRules,
  text: string
): PortableGame | null {
  const data: unknown = JSON.parse(text);
  if (!object(data) || data['version'] !== 1 || data['game'] !== rules.id)
    return null;
  const { position, result, winners, endedAt } = data;
  if (
    !validWinners(winners, gameSides(rules)) ||
    !validResult(result, winners) ||
    !validDate(endedAt) ||
    !validPosition(game, rules, position)
  )
    return null;
  const moves = replayMoves(rules, position, data['moves']);
  if (!moves) return null;
  return { position, moves, result, winners, endedAt };
}

export function openHistoryFile(
  game: Format,
  rules: GamePositionRules,
  text: string
): GameHistoryRecord | null {
  if (!text.trim() || text.length > GAME_LIMIT || game.id !== rules.id)
    return null;
  try {
    const row = game.historyPgn
      ? game.historyPgn.read(text)
      : readPlain(game, rules, text);
    if (!row || !rules.recognizes(row.position)) return null;
    return {
      ...row,
      fromFile: true,
      id: 'file',
      matched: false,
      actions: row.moves.map((move) => move.action ?? ''),
      reason: '',
      setup: null,
      hand: null,
      participants: gameSides(rules).map((side) => ({
        side,
        person: '',
        local: false,
        bot: false,
      })),
    };
  } catch {
    return null;
  }
}
