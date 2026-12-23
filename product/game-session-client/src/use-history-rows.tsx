import { useMyId } from '@product/auth-client/use-current-user';
import { t } from '@lingui/core/macro';
import { useGamePresentation } from '@platform/turn-game-client/turn-games-context';
import { createMemo } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
import { recordOutcome, useGameRecordEnding } from './game-record-label';
import { clockShare } from './history-clock';
import { historyPositionIndex } from './history-explorer';
import { ratingSample } from './history-ratings';
import { longestOwnTurn } from './history-turns';
import type { GameHistoryRecord, useGameRecords } from './use-game-records';

type GamePresentationAt = ReturnType<ReturnType<typeof useGamePresentation>>;

export function historyPlayer(
  participant: GameHistoryRecord['participants'][number]
) {
  return {
    person: participant.person,
    plainName: '',
    rating: participant.rating,
    bot: participant.bot,
    local: participant.local,
  };
}

type RecordEnding = ReturnType<typeof useGameRecordEnding>;

function historyRow(
  record: GameHistoryRecord,
  myId: string,
  game: GamePresentationAt,
  recordEnding: RecordEnding
): GameHistoryRow {
  const result = recordOutcome(record, myId);
  const team =
    record.result === 'draw' &&
    Boolean(game.teamResultLabel?.(record.position));
  const outcome = team && result === 'draw' ? 'team' : result;
  const seat = record.participants.find((player) => player.person === myId);
  const variant = game.historyVariant?.(record.position);
  const unclaimedWin = outcome === null && record.result === 'won';
  return {
    id: record.id,
    numbered: game.historyNumberedMoves === true,
    matched: record.matched,
    rewound: record.rewound,
    players: record.participants
      .filter(
        (participant) =>
          (outcome === null || participant.person !== myId) &&
          (participant.person !== '' || participant.bot || participant.local)
      )
      .map(historyPlayer),
    outcome,
    team,
    clockShare: clockShare(record, seat?.remainingMs),
    turnUse: longestOwnTurn(record, seat?.side),
    ratingSample: ratingSample(record, seat),
    ratingChange:
      outcome && outcome !== 'cancelled' ? seat?.ratingChange : null,
    clock: record.untimed ? t`Untimed` : record.clock,
    variant,
    side: seat ? game.sideLabel(seat.side) : undefined,
    positionKey: historyPositionIndex(game.historyPositionKey, record.moves),
    notation: record.moves.map((move) => move.label),
    label: recordEnding(record),
    winners: unclaimedWin
      ? record.participants
          .filter((participant) => record.winners.includes(participant.side))
          .map(historyPlayer)
      : [],
    endedAt: record.endedAt,
  };
}

export function useHistoryRows(model: ReturnType<typeof useGameRecords>) {
  const myId = useMyId();
  const recordEnding = useGameRecordEnding();

  const presentation = useGamePresentation();
  const rows = createMemo(() =>
    model.records().map((record) => ({
      record,
      row: historyRow(
        record,
        myId(),
        presentation(record.position),
        recordEnding
      ),
    }))
  );
  return createMemo((): readonly GameHistoryRow[] =>
    rows().map(({ record, row }) => ({
      ...row,
      saved: model.bookmarks.has(record),
    }))
  );
}
