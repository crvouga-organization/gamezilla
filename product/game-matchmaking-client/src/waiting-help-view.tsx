import type { MatchmakingStatsResult } from '@product/game-matchmaking-shared/profile-match-queries';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import type { PracticeStanding } from './waiting-practice';

export const SLOW_SEARCH_SECONDS = 30;

export type WaitingHelp = {
  readonly practice?:
    | {
        readonly standing: PracticeStanding | null;
        readonly start: () => void;
        readonly stop: () => void;
      }
    | undefined;
  readonly otherClock?:
    | {
        readonly name: string;
        readonly searching: number;
        readonly choose: () => Promise<void>;
      }
    | undefined;
};

export type WaitingCrowd = {
  readonly others: number;
  readonly here: number | null;
};

export function waitingCrowd(
  stats: MatchmakingStatsResult | null | undefined,
  control: string | null
): WaitingCrowd | null {
  if (stats === null || stats === undefined) return null;
  const queues = stats.searchingAt;
  if (queues === undefined)
    return { others: Math.max(0, stats.searchingInGame - 1), here: null };
  const waiting =
    queues.find((queue) => queue.timeControl === control)?.searching ?? 0;
  const own = Math.min(1, waiting);
  return {
    others: Math.max(0, stats.searchingInGame - own),
    here: waiting - own,
  };
}

function SlowSearchReason(props: {
  readonly players: number;
  readonly crowd: WaitingCrowd | null;
}): JSX.Element {
  const nobody = () => props.crowd?.others === 0;
  const here = () => props.crowd?.here ?? null;
  const gathered = () => {
    const others = here();
    return others === null || props.players <= 2 ? null : String(others + 1);
  };
  return (
    <Switch
      fallback={
        <Trans>
          This is taking a while. The search goes on until you stop it.
        </Trans>
      }
    >
      <Match when={nobody()}>
        <Trans>
          Nobody else is looking for this game right now. The search goes on
          until you stop it.
        </Trans>
      </Match>
      <Match when={here() === 0}>
        <Trans>
          Nobody else is looking at this clock right now. The search goes on
          until you stop it.
        </Trans>
      </Match>
      <Match when={gathered()} keyed>
        {(count) => (
          <Trans>
            {count} of {props.players} players are here. The search goes on
            until you stop it.
          </Trans>
        )}
      </Match>
      <Match when={here() !== null}>
        <Trans>
          Others are looking too, but nobody close to your rating yet. The
          search goes on until you stop it.
        </Trans>
      </Match>
    </Switch>
  );
}

function PracticeLine(props: {
  readonly standing: PracticeStanding;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.standing === 'mine'}>
        <Trans>Practice game: your turn. Your search goes on.</Trans>
      </Match>
      <Match when={props.standing === 'theirs'}>
        <Trans>Practice game: the computer is thinking.</Trans>
      </Match>
      <Match when={props.standing === 'won'}>
        <Trans>You won the practice game. Your search goes on.</Trans>
      </Match>
      <Match when={props.standing === 'lost'}>
        <Trans>The computer won the practice game. Your search goes on.</Trans>
      </Match>
      <Match when={props.standing === 'drawn'}>
        <Trans>The practice game is a draw. Your search goes on.</Trans>
      </Match>
    </Switch>
  );
}

function PracticeRows(props: {
  readonly practice: NonNullable<WaitingHelp['practice']>;
  readonly onDone: () => void;
}): JSX.Element {
  const then = (run: () => void) => () => {
    run();
    props.onDone();
  };
  return (
    <>
      <Entry
        behavior="perform"
        topic="syntheticUsers"
        title={
          <Show
            when={props.practice.standing === null}
            fallback={<Trans>Start a new practice game</Trans>}
          >
            <Trans>Practice against the computer</Trans>
          </Show>
        }
        description={
          <Trans>Play on this board. Nothing in it is saved or rated.</Trans>
        }
        run={then(() => props.practice.start())}
        dataSet={{ testid: 'multiplayer-practice' }}
      />
      <Show when={props.practice.standing !== null}>
        <Entry
          behavior="perform"
          topic="abortMatch"
          title={<Trans>Stop practicing</Trans>}
          description={<Trans>Your search goes on.</Trans>}
          run={then(() => props.practice.stop())}
          dataSet={{ testid: 'multiplayer-practice-stop' }}
        />
      </Show>
    </>
  );
}

function OtherClockRow(props: {
  readonly clock: NonNullable<WaitingHelp['otherClock']>;
  readonly onDone: () => void;
}): JSX.Element {
  return (
    <Entry
      behavior="perform"
      topic="monitor"
      title={<Trans>Search at {props.clock.name} instead</Trans>}
      description={
        <Plural
          value={props.clock.searching}
          one="# player is looking there now."
          other="# players are looking there now."
        />
      }
      run={() => {
        props.onDone();
        void props.clock.choose().catch(() => undefined);
      }}
      dataSet={{ testid: 'multiplayer-other-clock' }}
    />
  );
}

const helps = (help: WaitingHelp | undefined): help is WaitingHelp =>
  help?.practice !== undefined || help?.otherClock !== undefined;

/**
 * The one way from a search to what fills the wait. It stands beside Stop
 * from the first second, so nothing moves when a search turns out slow, and
 * opening it never ends the search.
 */
export function WaitingHelpControl(props: {
  readonly help: WaitingHelp | undefined;
}): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const close = () => {
    setOpen(false);
  };
  return (
    <Show when={helps(props.help) ? props.help : null}>
      {(help) => (
        <>
          <Action
            purpose="alternative"
            scope="step"
            label={<Trans>While you wait</Trans>}
            run={() => setOpen(true)}
            dataSet={{ testid: 'multiplayer-while-waiting' }}
          />
          <Surface
            purpose="commands"
            visible={open()}
            onClose={close}
            title={<Trans>While you wait</Trans>}
            closeDataSet={{ testid: 'multiplayer-while-waiting-close' }}
            dataSet={{ screen: 'matchmaking-while-waiting' }}
          >
            <Collection scope="topic">
              <Show when={help().practice}>
                {(practice) => (
                  <PracticeRows practice={practice()} onDone={close} />
                )}
              </Show>
              <Show when={help().otherClock}>
                {(clock) => <OtherClockRow clock={clock()} onDone={close} />}
              </Show>
            </Collection>
          </Surface>
        </>
      )}
    </Show>
  );
}

function slowSearchKey(players: number, crowd: WaitingCrowd | null): string {
  if (crowd?.others === 0) return 'slow:nobody';
  const here = crowd?.here ?? null;
  if (here === 0) return 'slow:clock-empty';
  if (here !== null && players > 2)
    return `slow:gathered:${String(here + 1)}:${String(players)}`;
  if (here !== null) return 'slow:rating-gap';
  return 'slow:generic';
}

/**
 * The line under a search: what happens next, why it is slow, or how the
 * practice game stands. Its room is held, so the board above keeps its size.
 */
export function WaitingLine(props: {
  readonly slow: boolean;
  readonly players: number;
  readonly crowd: WaitingCrowd | null;
  readonly practice: PracticeStanding | null;
  /** What a search says while it is young. */
  readonly children: JSX.Element;
}): JSX.Element {
  const key = createMemo(() => {
    if (props.practice !== null) return `practice:${props.practice}`;
    if (props.slow) return slowSearchKey(props.players, props.crowd);
    return 'young';
  });
  return (
    <Narrative
      purpose="setup"
      update="event"
      testId="multiplayer-waiting-outlook"
    >
      <Show when={key()} keyed>
        {(_shown) => (
          <Phrase purpose="citation">
            <Switch fallback={props.children}>
              <Match when={props.practice}>
                {(standing) => <PracticeLine standing={standing()} />}
              </Match>
              <Match when={props.slow}>
                <SlowSearchReason players={props.players} crowd={props.crowd} />
              </Match>
            </Switch>
          </Phrase>
        )}
      </Show>
    </Narrative>
  );
}
