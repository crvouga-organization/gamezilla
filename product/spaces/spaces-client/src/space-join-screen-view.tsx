import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Alert,
  Alerts,
  Recovery,
} from '@platform/ui-semantic-client/semantic-state';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { SpaceHostOfflineNotice } from './space-connection-notice';
import { SpaceJoinFooter, SpaceJoinRecoveryActions } from './space-join-footer';
import {
  SpaceJoinInvitation,
  SpaceJoinInvitationArriving,
  SpaceJoinWhatNext,
} from './space-join-invitation';

export type SpaceJoinStatus =
  | 'loading'
  | 'live'
  | 'unavailable'
  | 'missing'
  | 'offline';

export type SpaceJoinConnection =
  | 'ready'
  | 'loading'
  | 'offline'
  | 'host-offline';

export type SpaceJoinScreenViewProps = {
  /**
   * Custom title, or the localized "<host>'s space" fallback; null while
   * the device knows neither, so the page names what it is doing instead.
   */
  readonly title: string | null;
  readonly status: SpaceJoinStatus;
  readonly connection: SpaceJoinConnection;
  /** Joining was tried without a connection, or the device is offline. */
  readonly needsConnection: boolean;
  /** The live space's summary card; null until it is read. */
  readonly space: SpaceCardData | null;
  /** The viewer is on the space's list and may leave it. */
  readonly canLeave: boolean;
  /** An earlier join was not confirmed; Join offers to check again. */
  readonly joinPending: boolean;
  readonly joinDisabled: boolean;
  /**
   * Joins; the button shows the wait, and a toast says if it failed. Resolves
   * `handled` when the answer takes too long: `joinPending` says so then.
   */
  readonly onJoin: () => Promise<void> | Promise<'handled' | undefined>;
  readonly onLeave: () => void;
  readonly onBackToSpaces: () => void;
  /** Offline: asks the server again; rejects while still offline. */
  readonly onRetry: () => Promise<void>;
};

function SpacesNeedConnectionNotice(): JSX.Element {
  return (
    <Alert cause="offline" dataSet={{ testid: Handles.spacesNeedConnection }}>
      <Trans>Connect to join someone else's space.</Trans>
    </Alert>
  );
}

function SpaceJoinLiveBody(props: {
  readonly title: string | null;
  readonly space: SpaceCardData | null;
  readonly checkingHost: boolean;
  readonly needsConnection: boolean;
  readonly joinPending: boolean;
}): JSX.Element {
  return (
    <Show
      when={!props.checkingHost}
      fallback={
        <SpaceJoinInvitationArriving
          wait={<Trans>Checking the host’s connection…</Trans>}
          title={props.title}
          testId={Handles.spaceJoinCheckingHost}
        />
      }
    >
      <Show
        when={props.space}
        fallback={
          <Show when={!props.needsConnection && !props.joinPending}>
            <SpaceJoinInvitationArriving
              wait={<Trans>Loading invitation…</Trans>}
              title={props.title}
              testId={Handles.spaceJoinOpening}
            />
            <SpaceJoinWhatNext />
          </Show>
        }
      >
        {(space) => (
          <SpaceJoinInvitation
            space={space()}
            host={props.needsConnection ? 'unknown' : 'ready'}
            explained={!props.joinPending}
          />
        )}
      </Show>
    </Show>
  );
}

type JoinRecoveryCopy = {
  readonly title: string;
  readonly body?: string | undefined;
  readonly testId?: string | undefined;
};

function useJoinRecoveryCopy(): (status: SpaceJoinStatus) => JoinRecoveryCopy {
  const { t } = useLingui();
  return (status) => {
    if (status === 'loading')
      return { title: t`Opening the space…`, testId: Handles.spaceJoinOpening };
    if (status === 'unavailable')
      return {
        title: t`You can't join this space`,
        body: t`Ask the host to add you or send you the link. If they add you, look under Shared with you in Spaces.`,
        testId: Handles.spaceJoinUnavailable,
      };
    if (status === 'missing')
      return {
        title: t`This space can't be found`,
        body: t`If the link is right, ask its host to open the space. This page keeps looking for it.`,
        testId: Handles.spaceNotFound,
      };
    return {
      title: t`Connect to join this space`,
      body: t`You can play in your own spaces while you wait.`,
      testId: Handles.spacesNeedConnection,
    };
  };
}

function JoinPromptBody(props: {
  readonly space: SpaceJoinScreenViewProps;
}): JSX.Element {
  const recovery = useJoinRecoveryCopy();
  return (
    <Show
      when={props.space.status === 'live'}
      fallback={
        <Show
          when={props.space.status === 'live' ? undefined : props.space.status}
          keyed
        >
          {(status) =>
            status === 'loading' ? (
              <Recovery
                cause="loading"
                title={recovery(status).title}
                testId={recovery(status).testId}
              />
            ) : (
              <Recovery
                cause={status}
                title={recovery(status).title}
                body={recovery(status).body}
                testId={recovery(status).testId}
              >
                <SpaceJoinRecoveryActions joining={props.space} />
              </Recovery>
            )
          }
        </Show>
      }
    >
      <SpaceJoinLiveBody
        title={props.space.title}
        space={props.space.space}
        checkingHost={props.space.connection === 'loading'}
        needsConnection={props.space.needsConnection}
        joinPending={props.space.joinPending}
      />
    </Show>
  );
}

function useSpaceJoinPageTitle(
  props: SpaceJoinScreenViewProps
): () => JSX.Element {
  const arriving = () =>
    props.connection !== 'host-offline' &&
    !props.needsConnection &&
    !props.joinPending;
  return () => {
    if (props.status !== 'live') return <Trans>Join space</Trans>;
    if (props.space === null && !arriving())
      return props.title ?? <Trans>Join space</Trans>;
    return props.joinPending ? (
      <Trans>Check your join</Trans>
    ) : (
      <Trans>Join space</Trans>
    );
  };
}

function SpaceJoinConditions(props: {
  readonly joining: SpaceJoinScreenViewProps;
}): JSX.Element {
  return (
    <>
      <Show when={props.joining.status === 'live' && props.joining.joinPending}>
        <Alerts scope="initial-blocker" lifetime="condition">
          <Alert
            severity="warning"
            dataSet={{ testid: Handles.spaceJoinNotConfirmed }}
          >
            <Trans>
              We haven't heard back about your join. Check if you're in.
            </Trans>
          </Alert>
        </Alerts>
      </Show>
      <Show
        when={
          props.joining.needsConnection && props.joining.status !== 'offline'
        }
      >
        <SpacesNeedConnectionNotice />
      </Show>
      <Show
        when={
          props.joining.status === 'live' &&
          props.joining.connection === 'host-offline'
        }
      >
        <SpaceHostOfflineNotice />
      </Show>
    </>
  );
}

/**
 * `/space/:id` for a space the viewer is not in, presentational: a live
 * space's summary with Join and, under it, what joining leads to (the one
 * thing a person coming from a link cannot see from the card), or why it
 * cannot be joined (not allowed, not found, offline, host away). A space
 * whose host is away says on its card when a person can join or return.
 * `SpaceJoinPrompt` wires it to the space.
 */
export function SpaceJoinScreenView(
  props: SpaceJoinScreenViewProps
): JSX.Element {
  const pageTitle = useSpaceJoinPageTitle(props);
  return (
    <Page
      purpose={props.status === 'live' ? 'invitation' : 'unavailable'}
      route="space-join"
      onRefresh={() => props.onRetry().catch(() => undefined)}
      dataSet={{ testid: Handles.spaceJoinPrompt }}
      trail={[
        { name: <Trans>Spaces</Trans>, href: '/' },
        { name: pageTitle() },
      ]}
      decision={
        props.status === 'live' && props.connection !== 'loading' ? (
          <SpaceJoinFooter joining={props} />
        ) : undefined
      }
    >
      <Section purpose="process">
        <SpaceJoinConditions joining={props} />
        <Show
          when={props.status === 'live' && props.connection === 'host-offline'}
          fallback={<JoinPromptBody space={props} />}
        >
          <Section purpose="chapter">
            <Show when={props.space}>
              {(space) => (
                <SpaceJoinInvitation
                  space={space()}
                  host="offline"
                  member={props.canLeave}
                />
              )}
            </Show>
          </Section>
        </Show>
      </Section>
    </Page>
  );
}
