import { isTurnRules } from '@platform/turn-game-shared/game-capabilities';
import {
  type GamePositionRules,
  type GameRules,
  gameSides,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { plainWinner } from '@platform/turn-game-shared/game-winner';
import { gameSessionOutcomeReason } from '@product/game-session-shared/game-session-outcome';
import { replayTime } from './replay-time';
import type { GameHistoryRecord } from './use-game-records';

function localHistory(
  record: GameHistoryRecord,
  rules: GameRules
): string | null {
  const actions: string[] = [];
  let position = record.moves[0]?.before ?? record.position;
  let history = '';
  for (const [index, move] of record.moves.entries()) {
    const action = record.actions?.[index] ?? move.action;
    if (action === undefined || move.before !== position) return null;
    const next = rules.play(position, action, history, actions);
    if (!next || next.position !== move.after) return null;
    position = next.position;
    history = next.history;
    actions.push(action);
  }
  return position === record.position ? history : null;
}

function notationReason(record: GameHistoryRecord): string | null {
  const { reason } = record;
  if (!reason || record.matched) return reason || null;
  if (reason.endsWith(' wins on time')) return 'timeout';
  return gameSessionOutcomeReason(reason) || reason;
}

function notationMode(record: GameHistoryRecord) {
  if (record.matched) return {};
  if (record.participants.some((player) => player.bot))
    return { mode: 'bot' as const };
  if (record.participants.some((player) => player.local))
    return { mode: 'local' as const };
  return { mode: 'space' as const };
}

function notationHistory(record: GameHistoryRecord, rules: GamePositionRules) {
  if (record.matched || !isTurnRules(rules)) return record.pgn ?? '';
  if (record.actions && record.actions.length !== record.moves.length)
    return null;
  return localHistory(record, rules);
}

function exportedTimes(record: GameHistoryRecord) {
  if (!record.turnTimes) return;
  const times = record.moves.map((_, index) => {
    const time = replayTime(record, index);
    if (!time) return null;
    const { side, spentMs, remainingMs } = time;
    return { side, spentMs, remainingMs };
  });
  return times.some(Boolean) ? times : undefined;
}

export function replayNotation(
  record: GameHistoryRecord,
  players: readonly { readonly plainName: string }[],
  games: TurnGames
): string | null {
  if (record.result === 'aborted') return null;
  try {
    const rules = games.forPosition(record.position);
    const exporter = games.capability(rules.id, 'history');
    if (!exporter) return null;
    const sides = gameSides(rules);
    const participants = sides.map((side) => {
      const index = record.participants.findIndex(
        (player) => player.side === side
      );
      const name = players[index]?.plainName.trim() || side;
      return { name, rating: record.participants[index]?.rating ?? null };
    });
    const history = notationHistory(record, rules);
    if (history === null) return null;
    const notation = exporter.record(record.position, history, {
      participants,
      ...notationMode(record),
      outcome:
        record.result === 'draw' ? 'draw' : plainWinner(record.winners, sides),
      reason: notationReason(record),
      timeControl: record.timeControl ?? null,
      turnTimes: exportedTimes(record),
    });
    return notation.trim() ? notation : null;
  } catch {
    return null;
  }
}
