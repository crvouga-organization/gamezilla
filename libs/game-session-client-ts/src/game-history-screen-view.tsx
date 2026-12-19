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
  type StatusMeaning,
  useEventTime,
} from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import {
  ArchiveControls,
  NoSavedGames,
  type SavedGames,
} from './archive-controls';
import { FramePersonName } from './game-frame-people';
import type { FramePeople } from './game-frame-view-types';
import {
  HistoryExplorer,
  type HistoryLine,
  personalGame,
} from './history-explorer';
import { Performance, type PerformanceView } from './history-performance';
import { useHistorySearch } from './use-history-search';

export type GameHistoryPlayer = {
  readonly person: string;
  readonly plainName: string;
  readonly rating?: string | null | undefined;
  readonly bot: boolean;
  readonly local: boolean;
};

export type GameHistoryOutcome = 'won' | 'lost' | 'draw' | 'cancelled';

export type GameHistoryRow = {
  readonly saved?: boolean;
  readonly id: string;
  readonly players: readonly GameHistoryPlayer[];
  readonly outcome: GameHistoryOutcome | null;
  readonly label: string;
  readonly winners?: readonly GameHistoryPlayer[] | undefined;
  readonly ratingChange?: number | null | undefined;
  readonly clock?: string | undefined;
  readonly variant?: string | undefined;
  readonly side?: string | undefined;
  readonly notation?: readonly string[];
  readonly positionKey?: ((ply: number) => string | undefined) | undefined;
  readonly matchingPly?: number;
  readonly endedAt: string | null;
};

export type GameHistoryScreenViewProps = {
  readonly onWeekly?: () => void;
  readonly bookmarks?: SavedGames | undefined;
  readonly onLoadMore?: (() => void) | undefined;
  readonly performance?: PerformanceView;
  readonly onPerformance?: (next: PerformanceView) => void;
  readonly line?: HistoryLine;
  readonly onLine?: (line: HistoryLine) => void;
  readonly filter?: HistoryFilter;
  readonly onFilter?: (filter: HistoryFilter) => void;
  readonly names?: ReadonlyMap<string, string>;
  readonly query?: string;
  readonly onQuery?: (query: string) => void;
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

export type HistoryFilter = 'all' | 'won' | 'lost' | 'draw';

const SEPARATOR = ' ·\u00a0';

const FILTER_FROM = 6;

const OUTCOME_INTENT: Readonly<Record<GameHistoryOutcome, StatusMeaning>> = {
  won: 'success',
  lost: 'destructive',
  draw: 'neutral',
  cancelled: 'neutral',
};

function HistoryPlayer(props: {
  readonly player: GameHistoryPlayer;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.player.person !== ''}
      fallback={
        <Show
          when={props.player.local}
          fallback={
            <Show
              when={props.player.bot}
              fallback={<Trans>No participant</Trans>}
            >
              <Trans>Bot</Trans>
            </Show>
          }
        >
          <Trans>Player on this device</Trans>
        </Show>
      }
    >
      <FramePersonName
        person={props.player.person}
        plainName={props.player.plainName}
        people={props.people}
      />
      <Show when={props.player.rating}> ({props.player.rating})</Show>
    </Show>
  );
}

function PlayerNames(props: {
  readonly players: readonly GameHistoryPlayer[];
  readonly join: 'vs' | 'and';
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <For each={props.players}>
      {(player, index) => (
        <>
          <Show when={index() > 0}>
            {' '}
            <Show when={props.join === 'and'} fallback={<Trans>vs</Trans>}>
              &amp;
            </Show>{' '}
          </Show>
          <HistoryPlayer player={player} people={props.people} />
        </>
      )}
    </For>
  );
}

/** The players a row names: "vs jordan" to someone who played, "avery vs jordan" otherwise. */
export function HistoryPlayers(props: {
  readonly players: readonly GameHistoryPlayer[];
  readonly played: boolean;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.players.length > 0}
      fallback={<Trans>Nobody else joined</Trans>}
    >
      <Show
        when={props.played}
        fallback={
          <PlayerNames
            players={props.players}
            join="vs"
            people={props.people}
          />
        }
      >
        <Trans>vs</Trans>{' '}
        <PlayerNames players={props.players} join="and" people={props.people} />
      </Show>
    </Show>
  );
}

/** The viewer's result in words, coloured to match: Won, Lost, Draw, Cancelled. */
export function OutcomeBadge(props: {
  readonly outcome: GameHistoryOutcome;
}): JSX.Element {
  return (
    <Status
      meaning={OUTCOME_INTENT[props.outcome]}
      dataSet={{ testid: 'game-history-outcome', outcome: props.outcome }}
      label={
        <Switch>
          <Match when={props.outcome === 'won'}>
            <Trans>Won</Trans>
          </Match>
          <Match when={props.outcome === 'lost'}>
            <Trans>Lost</Trans>
          </Match>
          <Match when={props.outcome === 'draw'}>
            <Trans>Draw</Trans>
          </Match>
          <Match when={props.outcome === 'cancelled'}>
            <Trans>Cancelled</Trans>
          </Match>
        </Switch>
      }
    />
  );
}

function signedChange(delta: number): string {
  return delta > 0 ? '+' + String(delta) : String(delta);
}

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
      <Show when={props.record.saved}>
        {SEPARATOR}
        <Trans>Saved</Trans>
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
      <Show when={props.record.ratingChange != null}>
        {SEPARATOR}
        <Trans>Rating {signedChange(props.record.ratingChange ?? 0)}</Trans>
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
  query: string;
  edit: (value: string) => void;
}): JSX.Element {
  return (
    <>
      <Show when={props.history.records.length > 0 || props.query}>
        <Field
          meaning="search"
          name="game-history-search"
          accessibleName={t`Search game history`}
          placeholder={
            props.history.records.some((row) => row.clock)
              ? t`Player, moves, clock or ending`
              : t`Player, move sequence or ending`
          }
          value={props.query}
          onEdit={props.edit}
          dataSet={{ testid: 'game-history-search', sensitive: 'true' }}
        />
      </Show>
      <Show
        when={props.history.records.some(
          (row) =>
            row.outcome !== null && row.players.some((player) => player.rating)
        )}
      >
        <Narrative purpose="metadata">
          <Trans>
            Find opponents rated 1600 or higher with 1600+, or 1600 or lower
            with 1600-.
          </Trans>
        </Narrative>
      </Show>
      <Show
        when={props.query && props.history.records.some((row) => row.endedAt)}
      >
        <Narrative purpose="metadata">
          <Trans>
            Start with a local date (YYYY-MM-DD), month (YYYY-MM) or range
            (2026-01..2026-03).
          </Trans>
        </Narrative>
      </Show>
    </>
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
  props: GameHistoryScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={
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
          <ArchiveControls
            bookmarks={props.bookmarks}
            populated={props.records.length > 0}
            onWeekly={props.onWeekly}
          />
          <HistoryBrowser history={props} />
        </Activity>
      }
    >
      {(denial) => <Restriction denial={denial()} />}
    </Show>
  );
}

function useHistoryBrowser(history: GameHistoryScreenViewProps) {
  const [localLine, setLine] = createSignal<HistoryLine>(null);
  const line = () => (history.line === undefined ? localLine() : history.line);
  const change = (next: HistoryLine) => (history.onLine ?? setLine)(next);
  const [localQuery, setLocalQuery] = createSignal('');
  const query = () => history.query ?? localQuery();
  const { term, matches, totals } = useHistorySearch(history, query);
  const [localFilter, setFilter] = createSignal<HistoryFilter>('all');
  return {
    line,
    change,
    query,
    setLocalQuery,
    searching: () => Boolean(term()) || !!history.bookmarks?.active(),
    matches,
    totals,
    localFilter,
    setFilter,
  };
}

function HistoryBrowser(props: {
  history: GameHistoryScreenViewProps;
}): JSX.Element {
  const browser = useHistoryBrowser(props.history);
  const records = (rows: readonly GameHistoryRow[]) => (
    <HistoryRecords history={props.history} shown={rows} searching />
  );
  return (
    <>
      <HistorySearch
        history={props.history}
        query={browser.query()}
        edit={props.history.onQuery ?? browser.setLocalQuery}
      />
      <OlderGames
        loading={props.history.loading}
        onLoadMore={props.history.onLoadMore}
      />
      <Performance
        history={props.history}
        rows={browser.matches()}
        records={records}
      >
        <Show when={browser.line() || browser.matches().some(personalGame)}>
          <Action
            scope="item"
            purpose="support"
            dataSet={{ testid: 'history-explore' }}
            label={browser.line() ? t`Close explorer` : t`Explore moves`}
            run={() => browser.change(browser.line() ? null : [])}
          />
        </Show>
        <Show
          when={browser.line()}
          fallback={
            <HistoryResults
              history={props.history}
              matches={browser.matches()}
              totals={browser.totals()}
              filter={props.history.filter ?? browser.localFilter()}
              onFilter={props.history.onFilter ?? browser.setFilter}
              searching={browser.searching()}
            />
          }
        >
          {(current) => (
            <HistoryExplorer
              line={current()}
              change={browser.change}
              records={browser.matches()}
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
  filter: HistoryFilter;
  onFilter: (filter: HistoryFilter) => void;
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
          props.history.records.length >= FILTER_FROM || props.filter !== 'all'
        }
        fallback={
          <HistoryRecords
            history={props.history}
            shown={props.matches}
            searching={props.searching}
          />
        }
      >
        <ResultFilter filter={props.filter} onFilter={props.onFilter}>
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
