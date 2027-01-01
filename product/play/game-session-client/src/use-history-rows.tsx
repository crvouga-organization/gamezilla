import { t } from '@lingui/core/macro';
import { useOptionalLingui } from '@platform/lingui-solid-client/runtime';
import { useMyId } from '@product/auth-client/use-current-user';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, mapArray } from 'solid-js';
import type { GameHistoryRow } from './game-history-screen-view';
import { recordOutcome, useGameRecordEnding } from './game-record-label';
import { botName } from './game-session-bot-name';
import { clockShare } from './history-clock';
import { historyPositionIndex } from './history-explorer';
import { sameItems } from './history-identity';
import { ratingSample } from './history-ratings';
import { longestOwnTurn } from './history-turns';
import type { GameHistoryRecord, useGameRecords } from './use-game-records';

type GamePresentationAt = ReturnType<ReturnType<typeof useGamePresentation>>;

export function historyPlayer(
  participant: GameHistoryRecord['participants'][number]
) {
  return {
    person: participant.person,
    plainName: participant.bot
      ? botName(participant.botLevel)
      : participant.local
        ? t`Player on this device`
        : '',
    rating: participant.rating,
    bot: participant.bot,
    local: participant.local,
  };
}

type HistoryLine = {
  gameId: string;
  key: GamePresentationAt['historyPositionKey'];
  notation: readonly string[];
  positionKey: GameHistoryRow['positionKey'];
};

function historyLines() {
  const lines = new WeakMap<GameHistoryRecord['moves'], HistoryLine>();
  return (record: GameHistoryRecord, game: GamePresentationAt) => {
    const previous = lines.get(record.moves);
    if (
      previous?.gameId === game.id &&
      previous.key === game.historyPositionKey
    )
      return previous;
    const line = {
      gameId: game.id,
      key: game.historyPositionKey,
      notation: previous?.notation ?? record.moves.map((move) => move.label),
      positionKey: historyPositionIndex(
        game.historyPositionKey,
        record.moves,
        game.id
      ),
    };
    lines.set(record.moves, line);
    return line;
  };
}

function historyRow(
  record: GameHistoryRecord,
  myId: string,
  game: GamePresentationAt,
  details: Pick<HistoryLine, 'notation' | 'positionKey'> & {
    ending: ReturnType<typeof useGameRecordEnding>;
  }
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
    saved: false,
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
    positionKey: details.positionKey,
    notation: details.notation,
    label: details.ending(record, result),
    winners: unclaimedWin
      ? record.participants
          .filter((participant) => record.winners.includes(participant.side))
          .map(historyPlayer)
      : [],
    endedAt: record.endedAt,
  };
}

type ReadRow = Accessor<GameHistoryRow>;
const PAGE_SIZE = 256;

function collectRows(rows: Accessor<readonly ReadRow[]>) {
  const pages = createMemo<ReadRow[][]>((previous) => {
    const all = rows();
    const next: ReadRow[][] = [];
    const count = Math.ceil(all.length / PAGE_SIZE);
    for (let index = 0; index < count; index++) {
      const start = index * PAGE_SIZE;
      const before = previous?.[index];
      const page = all.slice(start, start + PAGE_SIZE);
      next.push(before && sameItems(before, page) ? before : page);
    }
    return next;
  });
  const projected = mapArray(pages, (page) =>
    createMemo(() => page.map((read) => read()), { equals: sameItems })
  );
  return createMemo(
    (): readonly GameHistoryRow[] => projected().flatMap((read) => read()),
    { equals: sameItems }
  );
}

export function useHistoryRows(model: ReturnType<typeof useGameRecords>) {
  const myId = useMyId();
  const recordEnding = useGameRecordEnding();

  const presentation = useGamePresentation();
  const lingui = useOptionalLingui();
  const lineFor = historyLines();
  const rows = mapArray(model.records, (record) => {
    let saved: GameHistoryRow | undefined;
    const row = createMemo(() => {
      saved = undefined;
      lingui?.i18n();
      const game = presentation(record.position);
      const { notation, positionKey } = lineFor(record, game);
      return historyRow(record, myId(), game, {
        notation,
        positionKey,
        ending: recordEnding,
      });
    });
    return () => {
      const current = row();
      if (!model.bookmarks.has(record)) return current;
      return (saved ??= { ...current, saved: true });
    };
  });
  return collectRows(rows);
}
