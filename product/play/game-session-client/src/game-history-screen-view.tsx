import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section, Topics } from '@platform/ui-semantic-client/semantic-section';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Empty,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import {
  Status,
  useEventTime,
} from '@platform/ui-semantic-client/semantic-status';
import { Career } from '@product/game-ui-client/game-result/completion';
import { RecordList } from '@product/ui-records-client/listing';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import {
  ArchiveControls,
  NoSavedGames,
  type SavedGames,
  SavedGamesControl,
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
import type { PositionIndex } from './history-position-scan';
import { type RatingSample, ratingText, validDelta } from './history-ratings';
import { HistorySearch, SearchTipsAction } from './history-search-field';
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
  readonly practice?: JSX.Element;
  readonly bookmarks?: SavedGames | undefined;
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

const SEPARATOR = '\u00a0· ';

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
        <>
          <Show when={props.record.outcome !== 'cancelled'}>
            <Trans>Replay</Trans>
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
  readonly pending: boolean;
}): JSX.Element {
  return (
    <Empty
      read={{ pending: props.pending }}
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

function NoGamesWithResult(props: {
  readonly onShowAll: () => void;
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="history"
      title={<Trans>No games with this result</Trans>}
      body={<Trans>Your other finished games are still here.</Trans>}
      action={{
        label: <Trans>Show all games</Trans>,
        onClick: props.onShowAll,
      }}
      dataSet={{ testid: 'game-history-filter-empty' }}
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
      <Match
        when={
          props.history.records.length === 0 &&
          !props.history.loading &&
          props.history.bookmarks?.active()
        }
      >
        <NoSavedGames />
      </Match>
      <Match when={props.history.records.length === 0}>
        <NoHistory
          onPlay={props.history.onPlay}
          pending={props.history.loading}
        />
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
        <NoGamesWithResult
          onShowAll={() => props.history.controls.onFilter('all')}
        />
      </Match>
    </Switch>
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
        <>
          {props.puzzleStats?.()}
          <Restriction denial={props.denial} />
        </>
      ) : (
        <Activity
          purpose="records"
          route="game-history"
          recordId={props.archiveId}
          title={<Trans>History and stats</Trans>}
          description={
            props.bookmarks?.active() ? (
              <Trans>Games bookmarked on this device.</Trans>
            ) : undefined
          }
          dataSet={{
            component: 'GameHistoryScreen',
            testid: 'game-history-home',
          }}
        >
          {props.modeControl?.()}
          <HistoryBrowser history={props} />
          <ArchiveControls
            onWeekly={props.onWeekly}
            onTournaments={props.onTournaments}
          />
          {props.practice}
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
    <HistoryRecords history={props.history} shown={rows} searching />
  );
  const [tips, setTips] = createSignal(false);
  const shortList = () =>
    props.history.records.length > 0 &&
    props.history.records.length < FILTER_FROM &&
    props.history.controls.filter === 'all' &&
    !props.history.controls.performance &&
    !props.history.controls.line;
  return (
    <>
      <Show
        when={
          ready() &&
          !props.history.controls.line &&
          !props.history.controls.performance
        }
      >
        <Career
          filtered={searching()}
          results={totals()}
          available={!props.history.loading || props.history.records.length > 0}
        />
      </Show>
      <Section purpose="quickActions">
        {props.history.puzzleStats?.()}
        <Show
          when={
            props.history.bookmarks?.active() ||
            props.history.records.length > 0
          }
        >
          <SavedGamesControl bookmarks={props.history.bookmarks} />
        </Show>
      </Section>
      <Show when={ready() && shortList()}>
        <HistoryRecords
          history={props.history}
          shown={matches()}
          searching={searching()}
        />
      </Show>
      <HistorySearch history={props.history} tips={tips()} />
      <Show when={ready()} fallback={<SearchProgress />}>
        <Performance
          history={props.history}
          rows={matches()}
          records={records}
          help={
            <SearchTipsAction
              history={props.history}
              shown={tips()}
              toggle={() => setTips((shown) => !shown)}
            />
          }
          explore={
            <ExplorerAction
              controls={props.history.controls}
              matches={matches()}
            />
          }
          filters={type.control()}
        >
          <Show when={!shortList()}>
            <HistoryGames
              history={props.history}
              matches={matches()}
              searching={searching()}
              records={records}
            />
          </Show>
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
  searching: boolean;
}): JSX.Element {
  return (
    <>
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
