import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Heading,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Identity,
  People,
} from '@platform/ui-semantic-client/semantic-identity';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import {
  Section,
  Supplementary,
  Task,
} from '@platform/ui-semantic-client/semantic-section';
import {
  Alert,
  Alerts,
  Recovery,
} from '@platform/ui-semantic-client/semantic-state';
import {
  SessionStatus,
  Status,
} from '@platform/ui-semantic-client/semantic-status';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import {
  InvitationHost,
  InvitationSubject,
  spaceCardOthers,
} from '@product/collab-ui-client/space-directory';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { SpaceHostOfflineNotice } from './space-connection-notice';
import { SpaceJoinFooter, SpaceJoinRecoveryActions } from './space-join-footer';
import type { SpacePerson } from './space-person-view';
import { SpacePersonAvatar } from './space-person-view';
import { SpacesNeedConnectionNotice } from './spaces-notices';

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
  /** Joins; the button shows the wait, and a toast says if it failed. */
  readonly onJoin: () => Promise<void>;
  readonly onLeave: () => void;
  readonly onBackToSpaces: () => void;
  /** Offline: asks the server again; rejects while still offline. */
  readonly onRetry: () => Promise<void>;
};

function JoinGuestsLine(props: {
  readonly guests: readonly SpacePerson[];
  readonly viewerId?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const ordered = (): readonly SpacePerson[] => {
    const you = props.guests.find((guest) => guest.id === props.viewerId);
    return you === undefined
      ? props.guests
      : [you, ...props.guests.filter((guest) => guest !== you)];
  };
  const nameOf = (person: SpacePerson | undefined): string => {
    if (person === undefined) return '';
    if (person.id === props.viewerId) return t`You`;
    return person.name.trim() === '' ? t`Guest` : person.name;
  };
  const rest = (): string => {
    const list = ordered();
    if (list.length === 2) return t`and 1 other`;
    if (list.length > 2) return t`and ${list.length - 1} others`;
    return '';
  };
  return (
    <Narrative purpose="turn" testId="space-join-guests">
      <Identity name={nameOf(ordered()[0])} />
      <Show when={rest() !== ''}> {rest()}</Show>
    </Narrative>
  );
}

function SpaceJoinWhoIsHere(props: {
  readonly people: readonly SpacePerson[];
}): JSX.Element {
  const { t } = useLingui();
  const count = (): string => {
    const n = props.people.length;
    return n === 1 ? t`1 person here` : t`${n} people here`;
  };
  return (
    <Section purpose="setup">
      <Phrase purpose="label">{count()}</Phrase>
      <Section purpose="setup">
        <People
          audience="space-invitation"
          people={props.people}
          member={(person, purpose) => (
            <SpacePersonAvatar person={person} purpose={purpose} />
          )}
        />
        <JoinGuestsLine guests={props.people} />
      </Section>
    </Section>
  );
}

type SpaceJoinHost = 'ready' | 'offline' | 'unknown';

function spaceJoinPeopleHere(
  space: SpaceCardData,
  host: SpaceJoinHost
): readonly SpacePerson[] {
  if (host !== 'ready' || !space.hostHere || space.host === null) return [];
  return [space.host, ...spaceCardOthers(space)].filter(
    (person) => person.id !== space.viewerId
  );
}

function SpaceJoinStatusTag(props: {
  readonly space: SpaceCardData;
  readonly host: SpaceJoinHost;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.host === 'ready'}>
        <Switch>
          <Match when={props.space.badge === 'current'}>
            <SessionStatus state="current" />
          </Match>
          <Match when={props.space.badge === 'live'}>
            <SessionStatus state="live" />
          </Match>
        </Switch>
      </Match>
      <Match when={props.host === 'offline'}>
        <Status
          label={<Trans>Host offline</Trans>}
          meaning="neutral"
          dataSet={{ testid: Handles.spaceJoinHostOfflineTag }}
        />
      </Match>
    </Switch>
  );
}

type SpaceJoinInvitationProps = {
  readonly space: SpaceCardData;
  readonly host: SpaceJoinHost;
  /** The viewer is already on the space's list: they return, not join. */
  readonly member?: boolean | undefined;
  /** Says what joining leads to; off while a join is being checked. */
  readonly explained?: boolean | undefined;
};

function SpaceJoinInvitation(props: SpaceJoinInvitationProps): JSX.Element {
  return (
    <>
      <Task>
        <SpaceJoinInvitationBody
          space={props.space}
          host={props.host}
          member={props.member}
        />
      </Task>
      <Show
        when={
          props.explained === true &&
          props.host === 'ready' &&
          props.space.badge !== 'current'
        }
      >
        <Narrative purpose="guidance" testId="space-join-what-next">
          <Trans>
            The host chooses what everyone plays. You can leave any time.
          </Trans>
        </Narrative>
      </Show>
    </>
  );
}

function SpaceJoinHostAway(props: { readonly member: boolean }): JSX.Element {
  return (
    <Narrative purpose="guidance" testId="space-join-host-away">
      <Show
        when={props.member}
        fallback={<Trans>You can join when the host is back online.</Trans>}
      >
        <Trans>You can return when the host is back online.</Trans>
      </Show>
    </Narrative>
  );
}

function SpaceJoinDestinationHeading(props: {
  readonly title: string;
}): JSX.Element {
  return (
    <Show
      when={props.title}
      fallback={<Heading purpose="destination">{props.title}</Heading>}
      keyed
    >
      {(title) => <Heading purpose="destination">{title}</Heading>}
    </Show>
  );
}

function SpaceJoinInvitationBody(
  props: Omit<SpaceJoinInvitationProps, 'explained'>
): JSX.Element {
  const here = (): readonly SpacePerson[] =>
    spaceJoinPeopleHere(props.space, props.host);
  return (
    <>
      <Section purpose="invitation">
        <Section purpose="setup">
          <SpaceJoinDestinationHeading title={props.space.title} />
          <Section purpose="host">
            <Show when={props.space.host}>
              {(host) => <SpacePersonAvatar person={host()} purpose="host" />}
            </Show>
            <Section purpose="name">
              <Narrative purpose="summary">
                <InvitationHost space={props.space} />
              </Narrative>
            </Section>
          </Section>
          <Show
            when={props.host === 'ready' ? props.space.gameTitle : undefined}
            keyed
          >
            {(game) => (
              <Narrative purpose="annotation">
                <Trans>Playing {game}</Trans>
              </Narrative>
            )}
          </Show>
          <Show
            when={
              props.host === 'offline' ||
              (props.host === 'ready' &&
                (props.space.badge === 'current' ||
                  props.space.badge === 'live'))
            }
          >
            <Section purpose="prompt">
              <SpaceJoinStatusTag space={props.space} host={props.host} />
            </Section>
          </Show>
          <Show when={props.host === 'offline'}>
            <SpaceJoinHostAway member={props.member === true} />
          </Show>
        </Section>
        <InvitationSubject space={props.space} />
        <Show when={here().length > 0}>
          <Supplementary subject="participants">
            <SpaceJoinWhoIsHere people={here()} />
          </Supplementary>
        </Show>
      </Section>
    </>
  );
}

function SpaceJoinLiveBody(props: {
  readonly space: SpaceCardData | null;
  readonly checkingHost: boolean;
  readonly needsConnection: boolean;
  readonly joinPending: boolean;
}): JSX.Element {
  return (
    <Show
      when={!props.checkingHost}
      fallback={
        <Recovery
          cause="loading"
          title={<Trans>Checking the host’s connection…</Trans>}
          testId={Handles.spaceJoinCheckingHost}
        />
      }
    >
      <Show
        when={props.space}
        fallback={
          <Show when={!props.needsConnection && !props.joinPending}>
            <Recovery
              cause="loading"
              title={<Trans>Loading invitation…</Trans>}
              testId={Handles.spaceJoinOpening}
            />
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
  return () => {
    if (props.status !== 'live') return <Trans>Join space</Trans>;
    if (props.space === null) return props.title ?? <Trans>Join space</Trans>;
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
