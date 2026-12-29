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
import {
  Section,
  Supplementary,
  Task,
} from '@platform/ui-semantic-client/semantic-section';
import { Recovery } from '@platform/ui-semantic-client/semantic-state';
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
import type { SpacePerson } from './space-person-view';
import { SpacePersonAvatar } from './space-person-view';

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

export function SpaceJoinWhatNext(): JSX.Element {
  return (
    <Narrative purpose="guidance" testId="space-join-what-next">
      <Trans>
        The host chooses what everyone plays. You can leave any time.
      </Trans>
    </Narrative>
  );
}

/**
 * The invitation's card before the space is known. It has the room the
 * invitation takes, so nothing under it moves when that arrives.
 */
export function SpaceJoinInvitationArriving(props: {
  readonly wait: JSX.Element;
  readonly title: string | null;
  readonly testId: string;
}): JSX.Element {
  return (
    <Task>
      <Section purpose="invitation" open>
        <Recovery
          cause="loading"
          title={props.wait}
          body={props.title}
          testId={props.testId}
        />
      </Section>
    </Task>
  );
}

/**
 * A live space as its invitation: what it is, who hosts it and who is there,
 * and under the card what joining leads to.
 */
export function SpaceJoinInvitation(
  props: SpaceJoinInvitationProps
): JSX.Element {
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
        <SpaceJoinWhatNext />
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
      <Section purpose="invitation" open={props.host === 'ready'}>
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
