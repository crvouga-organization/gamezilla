import { t } from '@lingui/core/macro';
import { Career } from '@pkgs/game-ui-client-ts/game-result/completion';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section, Topics } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Activity } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Empty,
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Status,
  useEventTime,
} from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  ArchiveControls,
  NoSavedGames,
  type SavedGames,
} from './archive-controls';
import { HistoryPlayers, OutcomeBadge, PlayerNames } from './history-players';

export { HistoryPlayers } from './history-players';

import type { FramePeople } from './game-frame-view-types';
import {
  HistoryExplorer,
  type HistoryLine,
  personalGame,
} from './history-explorer';
import { type GameType, useGameType } from './history-game-type';
import { Performance, type PerformanceView } from './history-performance';
import { type RatingSample, ratingText, validDelta } from './history-ratings';
import { useHistorySearch } from './use-history-search';

export type GameHistoryPlayer = {
  readonly person: string;
  readonly plainName: string;
  readonly rating?: string | null | undefined;
  readonly bot: boolean;
  readonly local: boolean;
};

export type GameHistoryOutcome = 'won' | 'lost' | 'draw' | 'cancelled' | 'team';

export type GameHistoryRow = {
  readonly numbered?: boolean;
  readonly matched?: boolean;
  readonly rewound?: true | undefined;
  readonly team?: boolean | undefined;
  readonly saved?: boolean;
  readonly id: string;
  readonly players: readonly GameHistoryPlayer[];
  readonly outcome: GameHistoryOutcome | null;
  readonly label: string;
  readonly winners?: readonly GameHistoryPlayer[] | undefined;
  readonly clockShare?: number | undefined;
  readonly turnUse?:
    | { readonly ply: number; readonly spentMs: number }
    | undefined;
  readonly ratingSample?: RatingSample | undefined;
  readonly ratingChange?: number | null | undefined;
  readonly clock?: string | undefined;
  readonly variant?: string | undefined;
  readonly side?: string | undefined;
  readonly notation?: readonly string[];
  readonly positionKey?: ((ply: number) => string | undefined) | undefined;
  readonly matchingPly?: number;
  readonly endedAt: string | null;
};

export type HistoryData = {
  modeControl?: (() => JSX.Element) | undefined;
  readonly onTournaments?: () => void;
  readonly onWeekly?: () => void;
  readonly practice?: JSX.Element;
  readonly bookmarks?: SavedGames | undefined;
  readonly onLoadMore?: (() => void) | undefined;
  readonly names?: ReadonlyMap<string, string>;
  /** Set when the person may not see this space's games. */
  readonly denial?: DenialView | undefined;
  /** Still reading the finished games. */
  readonly loading: boolean;
  readonly statistics: {
    readonly wins: number;
    readonly losses: number;
    readonly draws: number;
  };
  /** Newest first. */
  readonly records: readonly GameHistoryRow[];
  readonly people?: FramePeople | undefined;
  readonly onSelect: (id: string, ply?: number) => void;
  /** Where a new game starts, for the empty history. */
  readonly onPlay?: (() => void) | undefined;
};

type HistoryControls = {
  readonly gameType: GameType;
  readonly onGameType: (value: GameType) => void;
  readonly performance: PerformanceView;
  readonly onPerformance: (next: PerformanceView) => void;
  readonly line: HistoryLine;
  readonly onLine: (line: HistoryLine) => void;
  readonly filter: HistoryFilter;
  readonly onFilter: (filter: HistoryFilter) => void;
  readonly query: string;
  readonly onQuery: (query: string) => void;
};

export type GameHistoryScreenViewProps = HistoryData & {
  readonly controls: HistoryControls;
};

type DeniedHistory = HistoryData & { readonly denial: DenialView };

function denied(history: HistoryData): history is DeniedHistory {
  return history.denial !== undefined;
}

export function createHistoryControls(): HistoryControls {
  const [gameType, onGameType] = createSignal<GameType>('all');
  const [performance, onPerformance] = createSignal<PerformanceView>(null);
  const [line, onLine] = createSignal<HistoryLine>(null);
  const [filter, onFilter] = createSignal<HistoryFilter>('all');
  const [query, onQuery] = createSignal('');
  return {
    get gameType() {
      return gameType();
    },
    onGameType,
    get performance() {
      return performance();
    },
    onPerformance,
    get line() {
      return line();
    },
    onLine,
    get filter() {
      return filter();
    },
    onFilter,
    get query() {
      return query();
    },
    onQuery,
  };
}

type HistoryFilter = 'all' | 'won' | 'lost' | 'draw' | 'team';

const SEPARATOR = ' ·\u00a0';

const FILTER_FROM = 6;

function RecordCaption(props: {
  readonly record: GameHistoryRow;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  const ago = useEventTime(() => props.record.endedAt ?? '');
  const winners = () => props.record.winners ?? [];
  return (
    <>
      <Show when={winners().length > 0}>
        <PlayerNames players={winners()} join="and" people={props.people} />{' '}
        <Trans>won</Trans>
      </Show>
      <Show when={winners().length > 0 && props.record.label !== ''}>
        {SEPARATOR}
      </Show>
      {props.record.label}
      <Show when={props.record.rewound}>
        {SEPARATOR}
        <Trans>Takeback used</Trans>
      </Show>
      <Show when={props.record.saved}>
        {SEPARATOR}
        <Trans>Saved</Trans>
      </Show>
      <Show when={props.record.matchingPly === 0}>
        {SEPARATOR}
        <Trans>Start</Trans>
      </Show>
      <Show when={props.record.matchingPly}>
        {(ply) => (
          <>
            {SEPARATOR}
            <Trans>Move {ply()}</Trans>
          </>
        )}
      </Show>
      <Show when={props.record.variant}>
        {SEPARATOR}
        {props.record.variant}
      </Show>
      <Show when={props.record.clock}>
        {SEPARATOR}
        {props.record.clock}
      </Show>
      <Show when={validDelta(props.record.ratingChange)}>
        {SEPARATOR}
        {ratingText(props.record)}
      </Show>
      <Show when={props.record.endedAt !== null}>
        {SEPARATOR}
        {ago().replaceAll(' ', '\u00a0')}
      </Show>
    </>
  );
}

function RecordRow(props: {
  readonly record: GameHistoryRow;
  readonly people?: FramePeople | undefined;
  readonly onSelect: (id: string, ply?: number) => void;
}): JSX.Element {
  return (
    <Entry
      behavior="open"
      title={
        <HistoryPlayers
          players={props.record.players}
          played={props.record.outcome !== null}
          team={props.record.team}
          people={props.people}
        />
      }
      description={
        <RecordCaption record={props.record} people={props.people} />
      }
      control={
        <Show
          when={props.record.outcome}
          fallback={
            <Status
              meaning="info"
              dataSet={{
                testid: 'game-history-outcome',
                outcome: 'watched',
              }}
              label={<Trans>Watched</Trans>}
            />
          }
        >
          {(outcome) => <OutcomeBadge outcome={outcome()} />}
        </Show>
      }
      dataSet={{ testid: 'game-history-record' }}
      run={() =>
        props.record.matchingPly === undefined
          ? props.onSelect(props.record.id)
          : props.onSelect(props.record.id, props.record.matchingPly)
      }
    />
  );
}

function ResultFilter(props: {
  readonly teams: boolean;
  readonly filter: HistoryFilter;
  readonly onFilter: (filter: HistoryFilter) => void;
  readonly children: (filter: HistoryFilter) => JSX.Element;
}): JSX.Element {
  return (
    <Topics<HistoryFilter>
      purpose="sections"
      label={t`Show games by result`}
      testId="game-history-filter"
      topics={[
        { value: 'all', label: t`All` },
        { value: 'won', label: t`Won` },
        { value: 'lost', label: t`Lost` },
        { value: 'draw', label: t`Draws` },
        ...(props.teams || props.filter === 'team'
          ? [{ value: 'team' as const, label: t`Team` }]
          : []),
      ]}
      current={props.filter}
      choose={props.onFilter}
    >
      {props.children}
    </Topics>
  );
}

function NoHistory(props: {
  readonly onPlay: GameHistoryScreenViewProps['onPlay'];
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="history"
      title={<Trans>No finished games yet</Trans>}
      body={
        <Trans>
          Every game you finish here is kept, with each move to replay.
        </Trans>
      }
      action={
        props.onPlay === undefined
          ? undefined
          : {
              label: <Trans>Play a game</Trans>,
              onClick: props.onPlay,
            }
      }
      dataSet={{ testid: 'game-history-empty' }}
    />
  );
}

function HistoryRecords(props: {
  readonly history: GameHistoryScreenViewProps;
  readonly shown: readonly GameHistoryRow[];
  readonly searching: boolean;
}): JSX.Element {
  return (
    <Switch
      fallback={
        <Collection
          scope="sequence"
          dataSet={{ testid: 'game-history-records' }}
        >
          <For each={props.shown}>
            {(record) => (
              <RecordRow
                record={record}
                people={props.history.people}
                onSelect={props.history.onSelect}
              />
            )}
          </For>
        </Collection>
      }
    >
      <Match when={props.history.records.length === 0 && props.history.loading}>
        <Loading scope="section" dataSet={{ testid: 'game-history-loading' }} />
      </Match>
      <Match
        when={
          props.history.records.length === 0 &&
          props.history.bookmarks?.active()
        }
      >
        <NoSavedGames />
      </Match>
      <Match when={props.history.records.length === 0}>
        <NoHistory onPlay={props.history.onPlay} />
      </Match>
      <Match when={props.shown.length === 0 && props.searching}>
        <Empty
          scope="section"
          subject="history"
          title={<Trans>No matching games</Trans>}
          body={<Trans>Try another search or adjust your filters.</Trans>}
        />
      </Match>
      <Match when={props.shown.length === 0}>
        <Empty
          scope="section"
          subject="history"
          title={<Trans>No games with this result</Trans>}
          body={<Trans>Choose All to see every finished game.</Trans>}
          dataSet={{ testid: 'game-history-filter-empty' }}
        />
      </Match>
    </Switch>
  );
}

function HistorySearch(props: {
  history: GameHistoryScreenViewProps;
}): JSX.Element {
  const [help, setHelp] = createSignal(false);
  return (
    <Show
      when={props.history.records.length > 0 || props.history.controls.query}
    >
      <Field
        meaning="search"
        name="game-history-search"
        accessibleName={t`Search game history`}
        placeholder={
          props.history.records.some((row) => row.clock)
            ? t`Player, moves, clock or ending`
            : t`Player, move sequence or ending`
        }
        value={props.history.controls.query}
        onEdit={props.history.controls.onQuery}
        dataSet={{ testid: 'game-history-search', sensitive: 'true' }}
      />
      <Action
        scope="item"
        purpose="support"
        label={help() ? t`Hide search tips` : t`Search tips`}
        run={() => setHelp((shown) => !shown)}
        dataSet={{ testid: 'history-search-tips' }}
      />
      <Show when={help()}>
        <HistorySearchTips records={props.history.records} />
      </Show>
    </Show>
  );
}

function HistorySearchTips(props: { records: readonly GameHistoryRow[] }) {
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
          1600-. Use 1400..1600 for a range. Add a move sequence or @name after
          the rating to narrow your search.
        </Trans>{' '}
      </Show>
      <Show when={props.records.some((row) => row.notation?.length)}>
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

function OlderGames(
  props: Pick<GameHistoryScreenViewProps, 'loading' | 'onLoadMore'>
): JSX.Element {
  return (
    <Show when={props.onLoadMore}>
      <Narrative purpose="metadata">
        <Trans>Search and totals cover loaded games only.</Trans>
      </Narrative>
      <Action
        scope="item"
        purpose="support"
        label={props.loading ? t`Loading older games…` : t`Load older games`}
        disabled={props.loading}
        run={() => props.onLoadMore?.()}
      />
    </Show>
  );
}

/**
 * A game's History and stats, presentational: wins, losses and draws, then
 * the finished game sessions of the space and the person's matched games,
 * newest first, each led by the person's own result, with a filter by
 * result once the list is long, and its loading, empty and denied states.
 * `GameHistory` reads them.
 */
export function GameHistoryScreenView(
  props: GameHistoryScreenViewProps | DeniedHistory
): JSX.Element {
  return (
    <>
      {denied(props) ? (
        <Restriction denial={props.denial} />
      ) : (
        <Activity
          purpose="records"
          route="game-history"
          title={<Trans>History and stats</Trans>}
          description={
            props.bookmarks?.active() ? (
              <Trans>Games bookmarked on this device.</Trans>
            ) : (
              <Trans>Finished games by latest activity.</Trans>
            )
          }
          dataSet={{ component: 'GameHistoryScreen' }}
        >
          {props.modeControl?.()}
          <ArchiveControls
            bookmarks={props.bookmarks}
            populated={props.records.length > 0}
            onWeekly={props.onWeekly}
            onTournaments={props.onTournaments}
          />
          {props.practice}
          <HistoryBrowser history={props} />
        </Activity>
      )}
    </>
  );
}

function ExplorerAction(props: {
  controls: HistoryControls;
  matches: readonly GameHistoryRow[];
}): JSX.Element {
  return (
    <Show when={props.controls.line || props.matches.some(personalGame)}>
      <Action
        scope="item"
        purpose="support"
        dataSet={{ testid: 'history-explore' }}
        label={props.controls.line ? t`Close explorer` : t`Explore moves`}
        run={() => props.controls.onLine(props.controls.line ? null : [])}
      />
    </Show>
  );
}

function HistoryBrowser(props: {
  history: GameHistoryScreenViewProps;
}): JSX.Element {
  const type = useGameType(props.history);
  const { term, matches, totals } = useHistorySearch(
    props.history,
    () => props.history.controls.query,
    type
  );
  const searching = () =>
    type.active() || Boolean(term()) || !!props.history.bookmarks?.active();
  const records = (rows: readonly GameHistoryRow[]) => (
    <HistoryRecords history={props.history} shown={rows} searching />
  );
  return (
    <>
      <HistorySearch history={props.history} />
      {type.control()}
      <OlderGames
        loading={props.history.loading}
        onLoadMore={props.history.onLoadMore}
      />
      <Performance
        history={props.history}
        rows={matches()}
        records={records}
        explore={
          <ExplorerAction
            controls={props.history.controls}
            matches={matches()}
          />
        }
      >
        <Show
          when={props.history.controls.line}
          fallback={
            <HistoryResults
              history={props.history}
              matches={matches()}
              totals={totals()}
              searching={searching()}
            />
          }
        >
          {(current) => (
            <HistoryExplorer
              line={current()}
              change={props.history.controls.onLine}
              records={matches()}
            >
              {records}
            </HistoryExplorer>
          )}
        </Show>
      </Performance>
    </>
  );
}

function HistoryResults(props: {
  history: GameHistoryScreenViewProps;
  matches: readonly GameHistoryRow[];
  totals: GameHistoryScreenViewProps['statistics'];
  searching: boolean;
}): JSX.Element {
  return (
    <>
      <Career
        filtered={props.searching}
        results={props.totals}
        available={!props.history.loading || props.history.records.length > 0}
      />
      <Show
        when={
          props.history.records.length >= FILTER_FROM ||
          props.history.controls.filter !== 'all'
        }
        fallback={
          <HistoryRecords
            history={props.history}
            shown={props.matches}
            searching={props.searching}
          />
        }
      >
        <ResultFilter
          teams={props.history.records.some((row) => row.outcome === 'team')}
          filter={props.history.controls.filter}
          onFilter={props.history.controls.onFilter}
        >
          {(shown) => (
            <FilteredResults
              history={props.history}
              matches={props.matches}
              searching={props.searching}
              filter={shown}
            />
          )}
        </ResultFilter>
      </Show>
    </>
  );
}

function FilteredResults(props: {
  history: GameHistoryScreenViewProps;
  matches: readonly GameHistoryRow[];
  filter: HistoryFilter;
  searching: boolean;
}): JSX.Element {
  const shown = createMemo(() =>
    props.filter === 'all'
      ? props.matches
      : props.matches.filter((record) => record.outcome === props.filter)
  );
  return (
    <Section purpose="sequence">
      <Show when={props.filter !== 'all'}>
        <Narrative
          purpose="metadata"
          update="event"
          testId="game-history-filter-count"
        >
          <Plural value={shown().length} one="# game" other="# games" />{' '}
          <Trans>· totals include all results</Trans>
        </Narrative>
      </Show>
      <HistoryRecords
        history={props.history}
        searching={props.searching}
        shown={shown()}
      />
    </Section>
  );
}
