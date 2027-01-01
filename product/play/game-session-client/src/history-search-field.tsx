import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';

function searchable(history: GameHistoryScreenViewProps): boolean {
  return (
    history.loading ||
    !!history.onLoadMore ||
    history.records.length > 0 ||
    history.controls.query !== ''
  );
}

function hasMoves(records: readonly GameHistoryRow[]) {
  return records.some((row) => row.notation?.length);
}

export function HistorySearch(props: {
  history: GameHistoryScreenViewProps;
}): JSX.Element {
  return (
    <Show when={searchable(props.history)}>
      <Field
        meaning="search"
        name="game-history-search"
        accessibleName={t`Search game history`}
        placeholder={
          hasMoves(props.history.records)
            ? t`Player or moves`
            : t`Player or date`
        }
        value={props.history.controls.query}
        onEdit={props.history.controls.onQuery}
        dataSet={{ testid: 'game-history-search', sensitive: 'true' }}
      />
    </Show>
  );
}

export function SearchTipsAction(props: {
  history: GameHistoryScreenViewProps;
}): JSX.Element {
  return (
    <Show when={searchable(props.history)}>
      <Details
        purpose="help"
        title={t`Search tips`}
        toggleTestId="history-search-tips"
      >
        <HistorySearchTips records={props.history.records} />
      </Details>
    </Show>
  );
}

function HistorySearchTips(props: { records: readonly GameHistoryRow[] }) {
  const moves = createMemo(() => hasMoves(props.records));
  return (
    <Narrative purpose="metadata" update="event">
      <Trans>Use @ before a name to search players only.</Trans>{' '}
      <Show when={props.records.some((row) => row.endedAt)}>
        <Trans>
          Start with a local date (YYYY-MM-DD), month (YYYY-MM) or range
          (2026-01..2026-03).
        </Trans>{' '}
      </Show>
      <Show
        when={props.records.some(
          (row) =>
            row.outcome !== null && row.players.some((player) => player.rating)
        )}
      >
        <Trans>
          Find opponents rated 1600 or higher with 1600+, or 1600 or lower with
          1600-. Use 1400..1600 for a range.
        </Trans>{' '}
        {moves()
          ? t`Add a move sequence or @name after the rating to narrow your search.`
          : t`Add @name after the rating to narrow your search.`}{' '}
      </Show>
      <Show when={moves()}>
        <Trans>
          Enter consecutive moves to open the replay at the last matching move.
        </Trans>{' '}
        <Show when={props.records.some((row) => row.numbered)}>
          <Trans>
            Include move numbers to match a specific turn, as in 1. e4 e5 2.Nf3
            or 1... e5. Paste an annotated line to search the main moves only.
            Comments, symbols and side lines are ignored.
          </Trans>
        </Show>
      </Show>
    </Narrative>
  );
}
