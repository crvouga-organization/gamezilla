import { t } from '@lingui/core/macro';
import { Career } from '@pkgs/game-ui-client-ts/game-result/completion';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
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
import { FramePersonName } from './game-frame-people';
import type { FramePeople } from './game-frame-view-types';

export type GameHistoryPlayer = {
  readonly person: string;
  readonly plainName: string;
  readonly bot: boolean;
  readonly local: boolean;
};

export type GameHistoryOutcome = 'won' | 'lost' | 'draw' | 'cancelled';

export type GameHistoryRow = {
  readonly id: string;
  readonly players: readonly GameHistoryPlayer[];
  readonly outcome: GameHistoryOutcome | null;
  readonly label: string;
  readonly winners?: readonly GameHistoryPlayer[] | undefined;
  readonly endedAt: string | null;
};

export type GameHistoryScreenViewProps = {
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
  readonly onSelect: (id: string) => void;
  /** Where a new game starts, for the empty history. */
  readonly onPlay?: (() => void) | undefined;
};

type Filter = 'all' | GameHistoryOutcome;

const SEPARATOR = '\u00a0·\u00a0';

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
  readonly onSelect: (id: string) => void;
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
      run={() => props.onSelect(props.record.id)}
    />
  );
}

function ResultFilter(props: {
  readonly filter: Filter;
  readonly onFilter: (filter: Filter) => void;
  readonly children: (filter: Filter) => JSX.Element;
}): JSX.Element {
  return (
    <Topics<Filter>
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

function HistoryRecords(
  props: { readonly history: GameHistoryScreenViewProps } & {
    readonly filter: Filter;
  }
): JSX.Element {
  const shown = createMemo(() =>
    props.filter === 'all'
      ? props.history.records
      : props.history.records.filter(
          (record) => record.outcome === props.filter
        )
  );
  return (
    <Switch
      fallback={
        <Collection
          scope="sequence"
          dataSet={{ testid: 'game-history-records' }}
        >
          <For each={shown()}>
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
      <Match when={props.history.records.length === 0}>
        <NoHistory onPlay={props.history.onPlay} />
      </Match>
      <Match when={shown().length === 0}>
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
  const [filter, setFilter] = createSignal<Filter>('all');
  return (
    <Show
      when={props.denial}
      fallback={
        <Activity
          purpose="records"
          route="game-history"
          title={<Trans>History and stats</Trans>}
          description={<Trans>Finished games, newest first.</Trans>}
          dataSet={{ component: 'GameHistoryScreen' }}
        >
          <Career
            results={props.statistics}
            available={!props.loading || props.records.length > 0}
          />
          <Show
            when={props.records.length >= FILTER_FROM}
            fallback={<HistoryRecords history={props} filter="all" />}
          >
            <ResultFilter filter={filter()} onFilter={setFilter}>
              {(shown) => (
                <Section purpose="sequence">
                  <Show when={shown !== 'all'}>
                    <Narrative
                      purpose="metadata"
                      update="event"
                      testId="game-history-filter-count"
                    >
                      <Plural
                        value={
                          props.records.filter(
                            (record) => record.outcome === shown
                          ).length
                        }
                        one="# game"
                        other="# games"
                      />{' '}
                      <Trans>· the totals above are for all games</Trans>
                    </Narrative>
                  </Show>
                  <HistoryRecords history={props} filter={shown} />
                </Section>
              )}
            </ResultFilter>
          </Show>
        </Activity>
      }
    >
      {(denial) => <Restriction denial={denial()} />}
    </Show>
  );
}
