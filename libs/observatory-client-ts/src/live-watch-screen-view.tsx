import {
  LIVE_FRAME_INTERVAL_MS,
  type LiveFrame,
} from '@libs/observatory-shared-ts/live-session';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
  ONLINE_NOW_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import type { OnlineNowEntry } from '@libs/observatory-shared-ts/online-now-query';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Observation } from '@pkgs/ui-devtools-client-ts/observation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Page,
  type PageAction,
} from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Related, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Empty,
  Failure,
  Loading,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { useLiveLabels } from './live-labels';
import { ObservatoryDenial } from './observatory-denial';

export type LiveWatchState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | {
      readonly kind: 'watching';
      readonly entry: OnlineNowEntry;
      readonly frame: LiveFrame | null;
    }
  | { readonly kind: 'offline'; readonly username: string | null };

export type LiveWatchScreenViewProps = {
  readonly state: LiveWatchState;
  /** Set when the person may not watch someone live; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** A Synthetic User being watched offers its control panel. */
  readonly canControl: boolean;
  readonly onControlPanel: (syntheticUserId: string) => void;
  /** Tries again after a failed read. */
  readonly onRetry: () => void;
  /** Stops watching: back to the list of those online now. */
  readonly onBack: () => void;
};

function WatchedBadges(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  const labels = useLiveLabels();
  return (
    <Section purpose="tools">
      <Status
        subject="participant"
        label={labels.kind(props.entry.kind)}
        meaning="neutral"
        dataSet={{ testid: 'live-watch-kind' }}
      />
      <Show when={props.entry.paused}>
        <Status subject="participant" label={t`Paused`} meaning="warning" />
      </Show>
    </Section>
  );
}

function WatchedIdentity(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="item">
      <DeviceAvatar
        avatarConfig={parseAvatarConfig(props.entry.avatarConfig)}
        seedFallback={props.entry.accountId}
        name={props.entry.username}
        purpose="result"
      />
      <Section purpose="details">
        <Heading purpose="topic">
          <Phrase purpose="name" testId="live-watch-name">
            {props.entry.username || t`Unnamed`}
          </Phrase>
        </Heading>
        <WatchedBadges entry={props.entry} />
      </Section>
    </Section>
  );
}

function WatchedFact(props: {
  label: JSX.Element;
  testId: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Narrative purpose="annotation">
      <Phrase purpose="metadata">{props.label}</Phrase>{' '}
      <Phrase purpose="annotation" testId={props.testId}>
        {props.children}
      </Phrase>
    </Narrative>
  );
}

function WatchedFacts(props: { entry: OnlineNowEntry }): JSX.Element {
  const labels = useLiveLabels();
  return (
    <Section purpose="summary">
      <WatchedFact label={<Trans>Doing:</Trans>} testId="live-watch-activity">
        {labels.activity(props.entry)}
      </WatchedFact>
      <WatchedFact label={<Trans>Place:</Trans>} testId="live-watch-place">
        {labels.place(props.entry.place)}
      </WatchedFact>
      <Show when={props.entry.paused}>
        <Narrative purpose="annotation">
          <Trans>
            Paused: it starts nothing new until it is resumed. A game under way
            carries on.
          </Trans>
        </Narrative>
      </Show>
    </Section>
  );
}

type WatchControls = Pick<
  LiveWatchScreenViewProps,
  'canControl' | 'onControlPanel'
>;

function WatchedControls(props: {
  entry: OnlineNowEntry;
  controls: WatchControls;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="commands">
      <Show
        when={props.controls.canControl ? props.entry.syntheticUserId : null}
      >
        {(id) => (
          <Action
            scope="item"
            purpose="alternative"
            label={t`Control panel`}
            task="preferences"
            run={() => props.controls.onControlPanel(id())}
            dataSet={{ testid: 'live-watch-control-panel' }}
          />
        )}
      </Show>
    </Section>
  );
}

function WatchedHeader(props: {
  entry: OnlineNowEntry;
  controls: WatchControls;
}): JSX.Element {
  return (
    <Section purpose="figures">
      <Section purpose="process">
        <WatchedIdentity entry={props.entry} />
        <WatchedFacts entry={props.entry} />
        <WatchedControls entry={props.entry} controls={props.controls} />
      </Section>
    </Section>
  );
}

const STALLED_AFTER_MS = 10 * LIVE_FRAME_INTERVAL_MS;

function Watching(props: {
  controls: WatchControls;
  entry: OnlineNowEntry;
  frame: LiveFrame | null;
}): JSX.Element {
  const stalled = createTimedValue(
    (nowMs) =>
      props.frame !== null &&
      nowMs - props.frame.capturedAtMs > STALLED_AFTER_MS,
    (late, nowMs) =>
      late || props.frame === null
        ? null
        : Math.max(nowMs, props.frame.capturedAtMs + STALLED_AFTER_MS) + 1
  );
  return (
    <Related relationship="observer">
      <WatchedHeader entry={props.entry} controls={props.controls} />
      <Show when={props.entry.kind === 'synthetic'}>
        <Observation
          username={props.entry.username}
          frame={props.frame}
          stalled={stalled()}
        />
      </Show>
    </Related>
  );
}

function WatchEnded(props: {
  readonly username: string | null;
  readonly onBack: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="section"
      subject="device"
      title={
        props.username === null
          ? t`They are no longer online now`
          : t`${props.username} is no longer online now`
      }
      body={t`Watching live stopped. Pick someone else who is online now.`}
      action={{
        label: t`Back to online now`,
        onClick: () => props.onBack(),
      }}
      dataSet={{ testid: 'live-watch-ended' }}
    />
  );
}

function LiveWatchBody(props: {
  readonly administration: LiveWatchScreenViewProps;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.administration.state.kind === 'loading'}>
        <Loading
          scope="section"
          caption={<Trans>Opening their screen…</Trans>}
        />
      </Match>
      <Match when={props.administration.state.kind === 'failed'}>
        <Failure
          scope="section"
          title={<Trans>Their screen could not be shown.</Trans>}
          body={<Trans>Check your connection and try again.</Trans>}
          retry={{ onClick: () => props.administration.onRetry() }}
        />
      </Match>
      <Match
        when={
          props.administration.state.kind === 'watching'
            ? props.administration.state
            : null
        }
        keyed
      >
        {(state) => (
          <Watching
            controls={props.administration}
            entry={state.entry}
            frame={state.frame}
          />
        )}
      </Match>
      <Match
        when={
          props.administration.state.kind === 'offline'
            ? props.administration.state
            : null
        }
        keyed
      >
        {(state) => (
          <WatchEnded
            username={state.username}
            onBack={props.administration.onBack}
          />
        )}
      </Match>
    </Switch>
  );
}

/**
 * `/admin/observatory/live/:sessionId`, presentational: someone online now,
 * a person or a Synthetic User. A compact panel says whose session it is
 * (face, name, person or Synthetic User, paused), what they are doing and
 * their place in the app, each labelled, and holds the two things an
 * operator does next: open a Synthetic User's control panel and stop
 * watching. For a Synthetic User their screen follows at their device's shape, headed by whether
 * it is live or has stopped updating and by what the picture leaves out.
 * On a desktop the screen sits beside the panel, sized so all of it stays
 * in view. Its waiting, loading, failed, ended (no longer online now) and
 * denied states. `LiveWatchScreen` keeps the watch going.
 */
export function LiveWatchScreenView(
  props: LiveWatchScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const stopWatching = (): PageAction[] =>
    props.state.kind === 'watching'
      ? [
          {
            task: 'leave',
            label: t`Stop watching`,
            run: () => props.onBack(),
            dataSet: { testid: 'live-watch-stop' },
          },
        ]
      : [];
  return (
    <Show
      when={props.denial}
      fallback={
        <Page
          purpose="directory"
          route="live-watch"
          actions={stopWatching()}
          dataSet={{ testid: 'live-watch-page' }}
          trail={[
            { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
            {
              name: <Trans>User Observatory</Trans>,
              href: OBSERVATORY_PATH,
            },
            { name: <Trans>Online now</Trans>, href: ONLINE_NOW_PATH },
            { name: <Trans>Watch live</Trans> },
          ]}
        >
          <LiveWatchBody administration={props} />
        </Page>
      }
    >
      {(denial) => <ObservatoryDenial denial={denial()} />}
    </Show>
  );
}
