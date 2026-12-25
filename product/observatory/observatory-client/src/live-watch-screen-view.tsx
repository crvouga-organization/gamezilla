import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Page,
  type PageAction,
} from '@platform/ui-semantic-client/semantic-page';
import {
  Related,
  Section,
} from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Empty,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
  ONLINE_NOW_PATH,
} from '@product/observatory-shared/observatory-routes';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';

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
    }
  | { readonly kind: 'offline'; readonly username: string | null };

export type LiveWatchScreenViewProps = {
  readonly state: LiveWatchState;
  /** Set when the person may not watch someone live; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Tries again after a failed read. */
  readonly onRetry: () => void;
  /** Stops watching: back to the list of those online now. */
  readonly onBack: () => void;
};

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
    </Section>
  );
}

function Watching(props: { entry: OnlineNowEntry }): JSX.Element {
  return (
    <Related relationship="observer">
      <Section purpose="figures">
        <Section purpose="process">
          <WatchedIdentity entry={props.entry} />
          <WatchedFacts entry={props.entry} />
        </Section>
      </Section>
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
          read="absent"
          scope="section"
          title={<Trans>Their screen could not be loaded</Trans>}
          retry={() => props.administration.onRetry()}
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
        {(state) => <Watching entry={state.entry} />}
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

/** Shows the observed session’s public activity and place in the app. */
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
