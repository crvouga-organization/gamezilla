import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';
import {
  Status,
  useEventTime,
} from '@platform/ui-semantic-client/semantic-status';
import {
  GameListEmpty,
  GameListPage,
  GameListRow,
} from '@product/game-ui-client/game-result/completion';
import { GameListFilter } from '@product/game-ui-client/return-to-game';
import { RecordList } from '@product/ui-records-client/listing';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import {
  ArchiveControls,
  HistoryActions,
  ListFilters,
  NoSavedGames,
  OlderGames,
  type SavedGames,
  SavedGamesControl,
} from './archive-controls';
import { HistoryPlayers, OutcomeBadge, PlayerNames } from './history-players';

export { HistoryPlayers } from './history-players';

import type { FramePeople } from './game-frame-view-types';
import { HistoryExplorer, type HistoryLine } from './history-explorer';
import { type GameType, useGameType } from './history-game-type';
import { Performance, type PerformanceView } from './history-performance';
import type { PositionIndex } from './history-position-scan';
import { type RatingSample, ratingText, validDelta } from './history-ratings';
import { type HistoryQuery, useHistorySearch } from './use-history-search';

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
  readonly positionKey?: PositionIndex | undefined;
  readonly matchingPly?: number;
  readonly endedAt: string | null;
};

export type HistoryData = {
  readonly archiveId?: string | undefined;
  readonly puzzleStats?: (() => JSX.Element) | undefined;
  modeControl?: (() => JSX.Element) | undefined;
  readonly onTournaments?: () => void;
  readonly onWeekly?: () => void;
  readonly files?: (() => JSX.Element) | undefined;
  readonly practice?: JSX.Element;
  readonly bookmarks?: SavedGames | undefined;
  readonly supportsTeamResults?: boolean;
  readonly hasMore?: (type: GameType) => boolean;
  readonly onLoadMore?: (() => void) | undefined;
  readonly effectiveQuery?: HistoryQuery;
  readonly names?: ReadonlyMap<string, string>;
  readonly namePages?: readonly ReadonlyMap<string, string>[] | undefined;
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
  menu: { open: () => boolean; set: (open: boolean) => void };
  oldest: () => boolean;
  order: (oldest: boolean) => void;
  back: () => (() => void) | undefined;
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
  const [open, set] = createSignal(false);
  const [oldest, order] = createSignal(false);
  const [gameType, onGameType] = createSignal<GameType>('all');
  const [performance, onPerformance] = createSignal<PerformanceView>(null);
  const [line, onLine] = createSignal<HistoryLine>(null);
  const [filter, onFilter] = createSignal<HistoryFilter>('all');
  const [query, onQuery] = createSignal('');
  return {
    menu: { open, set },
    oldest,
    order,
    back() {
      if (open()) return () => set(false);
      const view = performance();
      if (view?.label)
        return () => onPerformance({ dimension: view.dimension });
      if (view) return () => onPerformance(null);
      if (line()) return () => onLine(null);
      return undefined;
    },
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

const SEPARATOR = '\u00a0· ';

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
    <GameListRow
      title={
        <>
          <Show when={props.record.outcome !== 'cancelled'}>
            {props.record.notation?.length === 0 ? t`View result` : t`Replay`}
            {SEPARATOR}
          </Show>
          <HistoryPlayers
            players={props.record.players}
            played={props.record.outcome !== null}
            team={props.record.team}
            people={props.people}
          />
        </>
      }
      description={
        <RecordCaption record={props.record} people={props.people} />
      }
      badge={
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
      testId="game-history-record"
      open={() =>
        props.record.matchingPly === undefined
          ? props.onSelect(props.record.id)
          : props.onSelect(props.record.id, props.record.matchingPly)
      }
    />
  );
}

function ResultFilter(props: {
  bookmarks: SavedGames | undefined;
  totals: HistoryData['statistics'];
  readonly teams: boolean;
  readonly filter: HistoryFilter;
  readonly onFilter: (filter: HistoryFilter) => void;
  readonly children: (filter: HistoryFilter) => JSX.Element;
}): JSX.Element {
  return (
    <GameListFilter<HistoryFilter>
      label={t`Show games by result`}
      testId="game-history-filter"
      additional={<SavedGamesControl bookmarks={props.bookmarks} />}
      topics={[
        { value: 'all', label: t`All` },
        { value: 'won', label: t`Won`, badge: props.totals.wins },
        { value: 'lost', label: t`Lost`, badge: props.totals.losses },
        { value: 'draw', label: t`Draws`, badge: props.totals.draws },
        ...(props.teams || props.filter === 'team'
          ? [{ value: 'team' as const, label: t`Team` }]
          : []),
      ]}
      current={props.filter}
      choose={props.onFilter}
    >
      {props.children}
    </GameListFilter>
  );
}

function NoHistory(props: {
  readonly onPlay: GameHistoryScreenViewProps['onPlay'];
}): JSX.Element {
  return (
    <GameListEmpty
      title={<Trans>No finished games yet</Trans>}
      body={
        <Trans>
          Every game you finish here is kept. Open a game to see how it ended.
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
      testId="game-history-empty"
    />
  );
}

function NoGamesWithResult(props: {
  readonly onShowAll: () => void;
}): JSX.Element {
  return (
    <GameListEmpty
      title={<Trans>No games with this result</Trans>}
      body={<Trans>Your other finished games are still here.</Trans>}
      action={{
        label: <Trans>Show all games</Trans>,
        onClick: props.onShowAll,
      }}
      testId="game-history-filter-empty"
    />
  );
}

function HistoryRecords(props: {
  readonly history: GameHistoryScreenViewProps;
  readonly shown: readonly GameHistoryRow[];
  readonly searching: boolean;
}): JSX.Element {
  const incomplete = () => props.history.loading || !!props.history.onLoadMore;
  const empty = () =>
    props.history.records.length === 0 && !props.history.hasMore?.('all');
  return (
    <Switch
      fallback={
        <RecordList
          testId="game-history-records"
          items={props.shown}
          identify={(record) => record.id}
        >
          {(record) => (
            <RecordRow
              record={record()}
              people={props.history.people}
              onSelect={props.history.onSelect}
            />
          )}
        </RecordList>
      }
    >
      <Match when={props.shown.length === 0 && incomplete()}>
        <GameListEmpty
          pending={props.history.loading}
          title={<Trans>No matches in loaded games</Trans>}
          body={<Trans>Load older games to keep looking.</Trans>}
        />
      </Match>
      <Match when={empty() && props.history.bookmarks?.active()}>
        <NoSavedGames />
      </Match>
      <Match when={empty()}>
        <NoHistory onPlay={props.history.onPlay} />
      </Match>
      <Match when={props.shown.length === 0 && props.searching}>
        <GameListEmpty
          title={<Trans>No matching games</Trans>}
          body={<Trans>Try another search or adjust your filters.</Trans>}
        />
      </Match>
      <Match when={props.shown.length === 0}>
        <NoGamesWithResult
          onShowAll={() => props.history.controls.onFilter('all')}
        />
      </Match>
    </Switch>
  );
}

/** A single history destination. The parent owns filters and the space Back action. */
export function GameHistoryScreenView(
  props: GameHistoryScreenViewProps | DeniedHistory
): JSX.Element {
  return (
    <>
      {denied(props) ? (
        <Restriction denial={props.denial} />
      ) : (
        <HistoryPage history={props} />
      )}
    </>
  );
}

function HistoryPage(props: { history: GameHistoryScreenViewProps }) {
  const history = props.history;
  const controls = history.controls;
  const title = () => {
    if (controls.menu.open()) return t`History and stats`;
    if (controls.performance) return t`Compare results`;
    if (controls.line) return t`Explore moves`;
    return t`Game history`;
  };
  return (
    <GameListPage
      kind="history"
      scope={JSON.stringify([
        history.archiveId,
        history.bookmarks?.active(),
        controls.gameType,
        controls.filter,
        controls.oldest(),
        controls.menu.open(),
        controls.performance,
        controls.line,
      ])}
      title={title()}
      actions={
        <Show when={!controls.menu.open()}>
          <HistoryActions history={history} />
        </Show>
      }
    >
      <Show
        when={controls.menu.open()}
        fallback={<HistoryBrowser history={history} />}
      >
        <ArchiveControls history={history} />
      </Show>
    </GameListPage>
  );
}

function SearchProgress() {
  return (
    <Narrative purpose="metadata" update="event">
      <Trans>Searching loaded games…</Trans>
    </Narrative>
  );
}

function HistoryBrowser(props: {
  history: GameHistoryScreenViewProps;
}): JSX.Element {
  const type = useGameType(props.history);
  const { term, matches, totals, ready } = useHistorySearch(
    props.history,
    () => props.history.controls.query,
    type
  );
  const searching = () =>
    type.active() || Boolean(term()) || !!props.history.bookmarks?.active();
  const records = (rows: readonly GameHistoryRow[]) => (
    <HistoryRecords
      history={props.history}
      shown={rows}
      searching={searching()}
    />
  );
  return (
    <>
      {props.history.modeControl?.()}
      <ListFilters history={props.history} hasTypes={type.available()}>
        {type.control()}
      </ListFilters>
      <Show when={ready()} fallback={<SearchProgress />}>
        <Show when={props.history.onLoadMore}>
          <Narrative purpose="metadata">
            <Trans>Search and totals cover loaded games only.</Trans>
          </Narrative>
        </Show>
        <Performance history={props.history} rows={matches()} records={records}>
          <HistoryGames
            history={props.history}
            matches={matches()}
            totals={totals()}
            searching={searching()}
            records={records}
          />
        </Performance>
        <OlderGames
          loading={props.history.loading}
          onLoadMore={props.history.onLoadMore}
        />
      </Show>
    </>
  );
}

function HistoryGames(props: {
  history: GameHistoryScreenViewProps;
  matches: readonly GameHistoryRow[];
  totals: GameHistoryScreenViewProps['statistics'];
  searching: boolean;
  records: (rows: readonly GameHistoryRow[]) => JSX.Element;
}): JSX.Element {
  return (
    <Show
      when={props.history.controls.line}
      fallback={
        <HistoryResults
          history={props.history}
          matches={props.matches}
          totals={props.totals}
          searching={props.searching}
        />
      }
    >
      {(current) => (
        <HistoryExplorer
          line={current()}
          change={props.history.controls.onLine}
          records={props.matches}
        >
          {props.records}
        </HistoryExplorer>
      )}
    </Show>
  );
}

function HistoryResults(props: {
  history: GameHistoryScreenViewProps;
  matches: readonly GameHistoryRow[];
  totals: GameHistoryScreenViewProps['statistics'];
  searching: boolean;
}): JSX.Element {
  const ordered = createMemo(() =>
    props.history.controls.oldest()
      ? [...props.matches].reverse()
      : props.matches
  );
  const rows = (filter: HistoryFilter) => (
    <FilteredResults
      history={props.history}
      matches={ordered()}
      searching={props.searching}
      filter={filter}
    />
  );
  return (
    <Section
      purpose="sequence"
      dataSet={{
        testid: 'game-history-statistics',
        wins: String(props.totals.wins),
        losses: String(props.totals.losses),
        draws: String(props.totals.draws),
      }}
    >
      <Show
        when={
          props.history.records.length > 0 ||
          !!props.history.onLoadMore ||
          props.history.bookmarks?.active() ||
          props.history.controls.filter !== 'all'
        }
        fallback={rows('all')}
      >
        <ResultFilter
          bookmarks={props.history.bookmarks}
          totals={props.totals}
          teams={
            (!!props.history.onLoadMore &&
              !!props.history.supportsTeamResults) ||
            props.history.records.some((row) => row.outcome === 'team')
          }
          filter={props.history.controls.filter}
          onFilter={props.history.controls.onFilter}
        >
          {rows}
        </ResultFilter>
      </Show>
    </Section>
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
    <HistoryRecords
      history={props.history}
      searching={props.searching}
      shown={shown()}
    />
  );
}
