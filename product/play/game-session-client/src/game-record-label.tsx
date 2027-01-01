import { t } from '@lingui/core/macro';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { rulesDrawDetail } from './draw-detail';
import { sideNames } from './side-names';
import type { GameHistoryRecord } from './use-game-records';

export type GameRecordOutcome = 'won' | 'lost' | 'draw' | 'cancelled';

export function recordOutcome(
  record: GameHistoryRecord,
  person: string
): GameRecordOutcome | null {
  const player = record.participants.find(
    (participant) => participant.person === person
  );
  if (!player || person === '') return null;
  if (record.result === 'aborted') return 'cancelled';
  if (player.result) return player.result;
  if (record.result === 'draw') return 'draw';
  return record.winners.includes(player.side) ? 'won' : 'lost';
}

export function useGameRecordLabel(): (record: GameHistoryRecord) => string {
  const presentation = useGamePresentation();
  return (record) => {
    if (record.result === 'aborted') return t`Game cancelled.`;
    const game = presentation(record.position);
    if (record.result === 'draw')
      return (
        rulesDrawDetail(record.position, record.reason, game) ??
        drawnDescription(record.reason)
      );
    const reason = ending(record.reason, game.endingLabel);
    if (record.winners.length > 1) {
      const winners = sideNames(record.winners.map(game.sideLabel));
      return t`${winners} win by ${reason}.`;
    }
    const winner = game.sideLabel(record.winners[0] ?? 'white');
    return t`${winner} wins by ${reason}.`;
  };
}

export function useGameRecordEnding(): (
  record: GameHistoryRecord,
  playerResult?: GameRecordOutcome | null
) => string {
  const presentation = useGamePresentation();
  return (record, playerResult) => {
    if (record.result === 'aborted')
      return record.moves.length === 0
        ? t`Cancelled before the first move`
        : t`Ended before a result`;
    if (record.result === 'draw') {
      if (playerResult === 'lost')
        return t`You left before the end, so it counts as a loss.`;
      if (record.reason === 'agreement') return t`Drawn by agreement`;
      return (
        endedEarly(record.reason) ??
        rulesDrawDetail(
          record.position,
          record.reason,
          presentation(record.position)
        ) ??
        t`Drawn`
      );
    }
    const reason = ending(
      record.reason,
      presentation(record.position).endingLabel
    );
    return t`By ${reason}`;
  };
}

export function drawnDescription(reason: string): string {
  if (reason === 'agreement') return t`Game drawn by agreement.`;
  return endedEarly(reason) ?? t`Game drawn.`;
}

function endedEarly(reason: string): string | null {
  if (reason === 'timeout') return t`Ended early when a player ran out of time`;
  return reason === 'participant withdrew'
    ? t`Ended early when a player resigned or left`
    : null;
}

function ending(reason: string, label: (value: string) => string): string {
  if (reason.includes('resignation')) return t`resignation`;
  if (reason.includes('time')) return t`time`;
  if (reason === 'account deletion') return t`account deletion`;
  if (reason.includes('stayed away')) return t`opponent staying away`;
  return label(reason.split(/ wins? by /).at(-1) ?? '');
}
