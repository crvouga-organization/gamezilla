import { t } from '@lingui/core/macro';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { rulesDrawDetail } from './draw-detail';
import { sideNames } from './side-names';
import type { GameHistoryRecord } from './use-game-records';

export type GameRecordOutcome = 'won' | 'lost' | 'draw' | 'cancelled';

export function recordOutcome(
  record: GameHistoryRecord,
  person: string
): GameRecordOutcome | null {
  const side = record.participants.find(
    (participant) => participant.person === person
  )?.side;
  if (side === undefined || person === '') return null;
  if (record.result === 'aborted') return 'cancelled';
  if (record.result === 'draw') return 'draw';
  return record.winners.includes(side) ? 'won' : 'lost';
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

export function useGameRecordEnding(): (record: GameHistoryRecord) => string {
  const presentation = useGamePresentation();
  return (record) => {
    if (record.result === 'aborted')
      return record.moves.length === 0
        ? t`Cancelled before the first move`
        : t`Ended before a result`;
    if (record.result === 'draw') {
      if (record.reason === 'timeout')
        return t`Ended early when a player ran out of time`;
      if (record.reason === 'participant withdrew')
        return t`Ended early when a player resigned or left`;
      if (record.reason === 'agreement') return t`Drawn by agreement`;
      return (
        rulesDrawDetail(
          record.position,
          record.reason,
          presentation(record.position)
        ) ?? t`Drawn`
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
  if (reason === 'timeout')
    return t`The game ended because a player ran out of time. Nobody won.`;
  if (reason === 'participant withdrew')
    return t`The game ended because a player resigned or left. Nobody won.`;
  return t`Game drawn.`;
}

function ending(reason: string, label: (value: string) => string): string {
  if (reason.includes('resignation')) return t`resignation`;
  if (reason.includes('time')) return t`time`;
  if (reason === 'account deletion') return t`account deletion`;
  if (reason.includes('stayed away')) return t`opponent staying away`;
  return label(reason.split(/ wins? by /).at(-1) ?? '');
}
