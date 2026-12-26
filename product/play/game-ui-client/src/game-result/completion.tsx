import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { ScreenKeyContext } from '@platform/ui-client/scroll';
import { ListEntry, OrderedList } from '@platform/ui-client/semantic-list';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Related,
  Section,
  type Topic,
  Topics,
} from '@platform/ui-semantic-client/semantic-section';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  Show,
  untrack,
} from 'solid-js';
import {
  GameResultDialog,
  type GameResultDialogState,
  ShowResultButton,
} from '../game-session-layout/game-result-dialog';
import { GameResultCard } from '../game-stage-overlay/index';
import { GameStat } from '../game-stat/index';
import styles from './game-result-players.module.css';
import {
  type GameResultPlayer,
  GameResultPlayers,
  type GameStandingRow,
  GameStandings,
} from './index';

export { useLessonResult } from '../game-session-layout/game-result-dialog';

export type Competitor = GameResultPlayer;
export type LessonResult = GameResultDialogState;
export type MatchVerdict =
  | 'won'
  | 'lost'
  | 'drawn'
  | 'observedDraw'
  | 'observed'
  | 'pending'
  | 'aborted';
export type SessionVerdict =
  | Exclude<MatchVerdict, 'aborted'>
  | 'cancelled'
  | 'stopped';
type Score = readonly [Competitor, Competitor];
type Contest = {
  title: JSX.Element;
  explanation?: JSX.Element;
  players?: Score | null | undefined;
  testId: string;
  titleId?: string;
} & (
  | { activity: 'match'; verdict: MatchVerdict; rating?: JSX.Element }
  | {
      activity: 'session';
      verdict: SessionVerdict;
      review: JSX.Element;
      standings: JSX.Element;
      /** Where a next game stands; its room is kept, so its words may change. */
      offer?: string | undefined;
    }
);

const outcomes = {
  won: 'won',
  lost: 'lost',
  drawn: 'drawn',
  observedDraw: 'neutral',
  observed: 'neutral',
  pending: 'neutral',
  aborted: 'neutral',
  cancelled: 'neutral',
  stopped: 'neutral',
} as const;

function resultPolicy(
  activity: 'match' | 'session',
  verdict: keyof typeof outcomes
) {
  return { tone: outcomes[verdict], live: activity === 'match' };
}

function useVerdictLabel() {
  const { t } = useLingui();
  return (verdict: keyof typeof outcomes) => {
    switch (verdict) {
      case 'won':
        return t`Victory`;
      case 'lost':
        return t`Defeat`;
      case 'drawn':
      case 'observedDraw':
        return t`Draw`;
      case 'cancelled':
        return t`Cancelled`;
      case 'stopped':
        return t`Ended early`;
      case 'aborted':
        return t`Aborted`;
      case 'observed':
        return t`Final result`;
      case 'pending':
        return undefined;
    }
  };
}

export type Rank = Omit<GameStandingRow, 'ordinal'>;
export function Standings(props: {
  results: readonly Rank[];
  scoreLabel?: string | null | undefined;
  unfinished?: boolean | undefined;
  testId?: string;
}) {
  const { t } = useLingui();
  const rows = createMemo(() => {
    const all = props.results;
    const tied =
      all.length > 1 && all.every((row) => row.place === all[0]?.place);
    return all.map((row) => ({
      ...row,
      name: row.you ? t`You` : row.name,
      ordinal: tied
        ? props.unfinished && row.score === null
          ? '–'
          : t`Tied`
        : undefined,
    }));
  });
  return (
    <Section purpose="workflow" testId={props.testId}>
      <GameStandings
        aria-label={t`Standings`}
        scoreLabel={props.scoreLabel}
        unfinished={props.unfinished}
        rows={rows()}
      />
    </Section>
  );
}

/** Announce a matched result once. Local sessions already announce the final position. */
export function Outcome(props: Contest): JSX.Element {
  const { t } = useLingui();
  const label = useVerdictLabel();
  const review = () =>
    props.activity === 'session' ? props.review : undefined;
  const standings = () =>
    props.activity === 'session' ? props.standings : undefined;
  const offer = () => (props.activity === 'session' ? props.offer : undefined);
  const change = () => (props.activity === 'match' ? props.rating : undefined);
  const plan = createMemo(() => resultPolicy(props.activity, props.verdict));
  return (
    <GameResultCard
      live={plan().live}
      tone={plan().tone}
      eyebrow={label(props.verdict)}
      title={props.title}
      caption={props.explanation}
      titleDataSet={
        props.titleId === undefined ? undefined : { testid: props.titleId }
      }
      dataSet={{ testid: props.testId }}
    >
      {review()}
      <Show when={props.players}>
        {(players) => (
          <GameResultPlayers players={players()} aria-label={t`Final score`} />
        )}
      </Show>
      {standings()}
      <Show when={offer()}>
        {(words) => (
          <p
            class={`text textBody text-text-secondary ${styles['offer']}`}
            aria-live="polite"
            data-result-offer=""
            data-testid="game-session-rematch-status"
          >
            {words()}
          </p>
        )}
      </Show>
      <Show when={props.activity === 'match' && (props.players ?? change())}>
        <div class={styles['rating']} aria-live="polite">
          {change()}
        </div>
      </Show>
    </GameResultCard>
  );
}

type Goal = { title: JSX.Element; feedback: JSX.Element; testId: string } & (
  | { activity: 'puzzle'; titleId: string }
  | {
      activity: 'lesson';
      state: LessonResult;
      courseComplete: boolean;
      progress: string;
      alternatives: JSX.Element;
      next: JSX.Element;
      alerts: JSX.Element;
    }
);

export function Achievement(props: Goal): JSX.Element {
  const { t } = useLingui();
  const summary = () => (
    <GameResultCard
      tone="won"
      live
      title={props.title}
      eyebrow={props.activity === 'lesson' ? props.progress : undefined}
      titleDataSet={
        props.activity === 'puzzle' ? { testid: props.titleId } : undefined
      }
      dataSet={{ testid: props.testId }}
    >
      {props.feedback}
    </GameResultCard>
  );
  return (
    <Show
      when={props.activity === 'lesson' ? props : undefined}
      fallback={summary()}
    >
      {(lesson) => (
        <GameResultDialog
          state={lesson().state}
          label={
            lesson().courseComplete ? t`Course complete` : t`Lesson complete`
          }
          outcome={summary()}
          actions={lesson().alternatives}
          primaryAction={lesson().next}
          alerts={lesson().alerts}
        />
      )}
    </Show>
  );
}

export function ReviewAchievement(props: { result: LessonResult }) {
  return (
    <Show when={!props.result.open()}>
      <ShowResultButton state={props.result} />
    </Show>
  );
}

export function Career(props: {
  filtered?: boolean;
  available: boolean;
  results: { wins: number; losses: number; draws: number };
}): JSX.Element {
  const value = (count: number): JSX.Element => (
    <Show when={props.available} fallback="–">
      {count}
    </Show>
  );
  return (
    <Section purpose="figures">
      <Narrative purpose="metadata">
        <Show when={props.filtered} fallback={<Trans>All games</Trans>}>
          <Trans>Matching games</Trans>
        </Show>
      </Narrative>
      <Related
        relationship="totals"
        dataSet={{
          wins: String(props.results.wins),
          losses: String(props.results.losses),
          draws: String(props.results.draws),
        }}
        testId="game-history-statistics"
      >
        <GameStat
          label={<Trans>Wins</Trans>}
          value={value(props.results.wins)}
          detail={null}
        />
        <GameStat
          label={<Trans>Losses</Trans>}
          value={value(props.results.losses)}
          detail={null}
        />
        <GameStat
          label={<Trans>Draws</Trans>}
          value={value(props.results.draws)}
          detail={null}
        />
      </Related>
    </Section>
  );
}

type RankedRow = {
  readonly person: string;
  readonly rank: number;
  readonly wins: number;
  readonly games: number;
};

function RankedEntry(props: {
  readonly row: RankedRow;
  readonly mine: boolean;
  readonly name: (person: string) => JSX.Element;
}): JSX.Element {
  return (
    <Entry
      behavior="read"
      current={props.mine}
      selected={props.mine}
      dataSet={{ testid: `profile-standing-${props.row.person}` }}
      identity={
        <Status
          meaning={props.row.rank === 1 ? 'reward' : 'neutral'}
          label={<Trans>#{props.row.rank}</Trans>}
        />
      }
      title={
        <Show when={!props.mine} fallback={<Trans>You</Trans>}>
          {props.name(props.row.person)}
        </Show>
      }
      description={
        <Plural value={props.row.games} one="# match" other="# matches" />
      }
      value={
        <Phrase purpose="value">
          <Plural value={props.row.wins} one="# win" other="# wins" />
        </Phrase>
      }
    />
  );
}

export function WinRanking(props: {
  readonly pageSize: number;
  readonly entries: readonly RankedRow[];
  readonly myId: string;
  readonly name: (person: string) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const [limit, setLimit] = createSignal(untrack(() => props.pageSize));
  return (
    <Section purpose="sequence">
      <div class={styles['ranking']} data-win-ranking="">
        <OrderedList aria-label={t`Players ranked by wins`}>
          <For each={props.entries.slice(0, limit())}>
            {(row) => (
              <ListEntry>
                <RankedEntry
                  row={row}
                  mine={row.person === props.myId}
                  name={props.name}
                />
              </ListEntry>
            )}
          </For>
        </OrderedList>
      </div>
      <Show when={props.entries.length > limit()}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Show more players`}
          run={() => setLimit((current) => current + props.pageSize)}
        />
      </Show>
    </Section>
  );
}

/** Mount once above list/detail switches. Fresh visits and other games start at the top. */
export function GameListVisit(props: {
  gameId: string;
  children: JSX.Element;
}): JSX.Element {
  const visit = createUniqueId();
  return (
    <ScreenKeyContext value={() => JSON.stringify([visit, props.gameId])}>
      {props.children}
    </ScreenKeyContext>
  );
}

/** The host owns Back. Keep the selection above this page when opening another screen. */
export function GameListPage(props: {
  kind: 'history' | 'standings' | 'tournaments';
  scope: string;
  title: JSX.Element;
  description?: JSX.Element;
  actions?: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Activity
      purpose="records"
      route="game-history"
      recordId={JSON.stringify([props.kind, props.scope])}
      title={props.title}
      description={props.description}
      actions={props.actions}
      dataSet={
        props.kind === 'history'
          ? { component: 'GameHistoryScreen' }
          : undefined
      }
    >
      {props.children}
    </Activity>
  );
}

/** Use within a collection or a virtualized RecordList. Static scores have no activation target. */
export function GameListRow(props: {
  title: JSX.Element;
  description?: JSX.Element;
  value?: JSX.Element;
  badge?: JSX.Element;
  testId: string;
  open?: () => void;
}): JSX.Element {
  return (
    <Show
      when={props.open}
      fallback={
        <Entry
          behavior="read"
          title={props.title}
          description={props.description}
          value={props.value}
          valueKind="details"
          control={props.badge}
          dataSet={{ testid: props.testId }}
        />
      }
    >
      {(open) => (
        <Entry
          behavior="open"
          title={props.title}
          description={props.description}
          value={props.value}
          valueKind="details"
          control={props.badge}
          dataSet={{ testid: props.testId }}
          run={() => open()()}
        />
      )}
    </Show>
  );
}

export function GameListFilter<K extends string>(props: {
  label: string;
  testId: string;
  topics: readonly Topic<K>[];
  current: K;
  choose: (value: K) => void;
  children: (value: K) => JSX.Element;
}): JSX.Element {
  return <Topics<K> purpose="sections" {...props} />;
}

/** Only replace the list on an initial read. Keep existing rows during pagination. */
export function GameListEmpty(props: {
  title: JSX.Element;
  body: JSX.Element;
  pending?: boolean;
  failure?: { title: string; retry: () => void; offline?: boolean } | undefined;
  action?: { label: JSX.Element; onClick: () => void } | undefined;
  testId?: string;
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="history"
      announce
      read={{ pending: !!props.pending, failure: props.failure }}
      title={props.title}
      body={props.body}
      action={props.action}
      dataSet={props.testId ? { testid: props.testId } : undefined}
    />
  );
}
