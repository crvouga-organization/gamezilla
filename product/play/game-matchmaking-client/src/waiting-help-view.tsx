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
import type { MatchmakingStatsResult } from '@product/game-matchmaking-shared/profile-match-queries';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';

export const SLOW_SEARCH_SECONDS = 30;

export type WaitingHelp = {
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

export function WaitingHelpControl(props: {
  readonly help: WaitingHelp | undefined;
}): JSX.Element {
  const offeredClock = createMemo(() => props.help?.otherClock?.name);
  const [open, setOpen] = createSignal(() => {
    offeredClock();
    return false;
  });
  const close = () => {
    setOpen(false);
  };
  return (
    <Show when={props.help?.otherClock}>
      {(clock) => (
        <>
          <Action
            purpose="alternative"
            task="clock"
            label={<Trans>Try {clock().name}</Trans>}
            opens="dialog"
            run={() => setOpen(true)}
            dataSet={{ testid: 'multiplayer-while-waiting' }}
          />
          <Surface
            purpose="commands"
            visible={open()}
            onClose={close}
            title={<Trans>Switch clock</Trans>}
            closeDataSet={{ testid: 'multiplayer-while-waiting-close' }}
            dataSet={{ screen: 'matchmaking-while-waiting' }}
          >
            <Collection scope="topic">
              <OtherClockRow clock={clock()} onDone={close} />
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

export function WaitingLine(props: {
  readonly slow: boolean;
  readonly players: number;
  readonly crowd: WaitingCrowd | null;
  /** What a search says while it is young. */
  readonly children: JSX.Element;
}): JSX.Element {
  const key = createMemo(() => {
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
