import type { LiveFrame } from '@libs/observatory-shared-ts/live-session';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
  ONLINE_NOW_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import type { OnlineNowEntry } from '@libs/observatory-shared-ts/online-now-query';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Observation } from '@pkgs/ui-devtools-client-ts/observation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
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
  /** Back to the list of those online now. */
  readonly onBack: () => void;
};

function WatchedIdentity(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  const labels = useLiveLabels();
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
        <Narrative purpose="annotation" testId="live-watch-activity">
          {labels.activity(props.entry)}
        </Narrative>
      </Section>
    </Section>
  );
}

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
      <Status
        subject="participant"
        label={labels.place(props.entry.place)}
        meaning="neutral"
        dataSet={{ testid: 'live-watch-place' }}
      />
    </Section>
  );
}

function WatchedControls(props: {
  entry: OnlineNowEntry;
  canControl: boolean;
  onControlPanel: (syntheticUserId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.canControl ? props.entry.syntheticUserId : null}>
      {(id) => (
        <Section purpose="action">
          <Action
            scope="item"
            purpose="alternative"
            label={t`Control panel`}
            task="preferences"
            run={() => props.onControlPanel(id())}
            dataSet={{ testid: 'live-watch-control-panel' }}
          />
        </Section>
      )}
    </Show>
  );
}

function WatchedHeader(props: {
  entry: OnlineNowEntry;
  canControl: boolean;
  onControlPanel: (syntheticUserId: string) => void;
}): JSX.Element {
  return (
    <Section purpose="report">
      <WatchedIdentity entry={props.entry} />
      <WatchedBadges entry={props.entry} />
      <WatchedControls
        entry={props.entry}
        canControl={props.canControl}
        onControlPanel={props.onControlPanel}
      />
    </Section>
  );
}

function Watching(
  props: {
    readonly administration: Pick<
      LiveWatchScreenViewProps,
      'canControl' | 'onControlPanel'
    >;
  } & {
    entry: OnlineNowEntry;
    frame: LiveFrame | null;
  }
): JSX.Element {
  return (
    <Related relationship="observer">
      <WatchedHeader
        entry={props.entry}
        canControl={props.administration.canControl}
        onControlPanel={props.administration.onControlPanel}
      />
      <Show when={props.entry.kind === 'synthetic'}>
        <Observation username={props.entry.username} frame={props.frame} />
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
            administration={props.administration}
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
 * a person or a Synthetic User — who they are, what they are doing and
 * their place in the app in a compact header, then for automated accounts their screen as they
 * see it at their device's shape, marked live with when it last changed.
 * On a desktop the screen sits beside the header. Its waiting, loading,
 * failed, ended (no longer online now) and denied states.
 * `LiveWatchScreen` keeps the watch going.
 */
export function LiveWatchScreenView(
  props: LiveWatchScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={
        <Page
          purpose="directory"
          route="live-watch"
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
