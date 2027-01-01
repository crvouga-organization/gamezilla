import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  Page,
  type PageAction,
} from '@platform/ui-semantic-client/semantic-page';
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
import { createSignal, Match, Show, Switch } from 'solid-js';
import { useLiveLabels } from './live-labels';
import { ObservatoryDenial } from './observatory-denial';

export type LiveWatchState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | {
      readonly kind: 'watching';
      readonly entry: OnlineNowEntry;
      readonly stale?: true;
    }
  | { readonly kind: 'offline'; readonly username: string | null };

export type LiveWatchScreenViewProps = {
  readonly state: LiveWatchState;
  /** Set when the person may not watch someone live; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Requests another report and refreshes the session. False means the request failed. */
  readonly onRetry: () => Promise<boolean>;
  /** Stops watching: back to the list of those online now. */
  readonly onBack: () => void;
};

type ReportRequest = {
  readonly at: number;
  readonly state: 'sending' | 'sent' | 'failed';
};

function RequestUpdate(props: {
  readonly entry: OnlineNowEntry;
  readonly onRetry: LiveWatchScreenViewProps['onRetry'];
}): JSX.Element {
  const { t } = useLingui();
  const [request, setRequest] = createSignal<ReportRequest | null>(null);
  const pending = () => request()?.state === 'sending';
  const ask = async () => {
    if (pending()) return;
    const at = props.entry.heartbeatAtMs;
    setRequest({ at, state: 'sending' });
    try {
      const sent = await props.onRetry();
      setRequest({ at, state: sent ? 'sent' : 'failed' });
    } catch {
      setRequest({ at, state: 'failed' });
    }
  };
  const description = () => {
    const last = request();
    if (last === null)
      return t`The device must be connected. Unchanged activity can keep the same report time.`;
    if (props.entry.heartbeatAtMs > last.at) return t`New report received.`;
    if (last.state === 'sending') return t`Requesting an update…`;
    if (last.state === 'failed')
      return t`Couldn’t request an update. Try again.`;
    return t`Request sent. No newer report yet.`;
  };
  return (
    <Entry
      behavior="perform"
      dataSet={{ testid: 'live-watch-request' }}
      title={<Trans>Request update</Trans>}
      name={t`Request update`}
      description={description()}
      valueKind="progress"
      disabled={pending()}
      run={() => void ask()}
    />
  );
}

function Watching(props: {
  readonly entry: OnlineNowEntry;
  readonly stale: boolean;
  readonly onRetry: LiveWatchScreenViewProps['onRetry'];
}): JSX.Element {
  const labels = useLiveLabels();
  const { i18n } = useLingui();
  const when = () =>
    dateTimeFormat(i18n().locale, { timeStyle: 'medium' }).format(
      new Date(props.entry.heartbeatAtMs)
    );
  return (
    <Collection scope="topic" title={<Trans>Last report at {when()}</Trans>}>
      <Entry
        behavior="read"
        identity={
          <DeviceAvatar
            avatarConfig={parseAvatarConfig(props.entry.avatarConfig)}
            seedFallback={props.entry.accountId}
            name={labels.name(props.entry)}
            purpose="observer"
          />
        }
        title={
          <Phrase purpose="name" testId="live-watch-name">
            {labels.name(props.entry)}
          </Phrase>
        }
        description={
          <>
            <Phrase purpose="annotation" testId="live-watch-activity">
              {labels.activity(props.entry)}
            </Phrase>
            {' · '}
            <Phrase purpose="annotation" testId="live-watch-place">
              {labels.place(props.entry.place)}
            </Phrase>
          </>
        }
        valueKind="progress"
      />
      <Show when={!props.stale}>
        <RequestUpdate entry={props.entry} onRetry={props.onRetry} />
      </Show>
    </Collection>
  );
}

function WatchEnded(props: {
  readonly username: string | null;
  readonly onBack: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      announce
      subject="device"
      title={
        props.username?.trim()
          ? t`${props.username} is offline`
          : t`This session has ended`
      }
      body={t`Choose another person from the online list.`}
      action={{
        label: t`Back to Online now`,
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
        <Loading scope="page" caption={<Trans>Loading live activity…</Trans>} />
      </Match>
      <Match when={props.administration.state.kind === 'failed'}>
        <Failure
          read="absent"
          scope="page"
          title={<Trans>Couldn't load live activity</Trans>}
          retry={() => props.administration.onRetry()}
        />
      </Match>
      <Match
        when={
          props.administration.state.kind === 'watching'
            ? props.administration.state
            : null
        }
      >
        {(state) => (
          <>
            <Show when={state().stale}>
              <Failure
                read="outdated"
                scope="section"
                retry={() => props.administration.onRetry()}
              />
            </Show>
            <Watching
              entry={state().entry}
              stale={state().stale === true}
              onRetry={props.administration.onRetry}
            />
          </>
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
          purpose="settings"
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
