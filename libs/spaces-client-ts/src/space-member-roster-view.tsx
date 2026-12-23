import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  Presence,
  type PresenceEntry,
} from '@pkgs/collab-ui-client-ts/presence';
import { Plural, Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { RoomActor } from '@pkgs/room-root-shared-ts/types';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Empty, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { SessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, mapArray, Show, Switch } from 'solid-js';
import type { MemberDevices } from './space-member-devices';
import type { SpacePerson } from './space-person-view';
import { SpacePersonAvatar, SpacePersonName } from './space-person-view';
import type { SpacePresenceFace } from './space-presence-strip-view';
import { SpaceProbe } from './space-probe';

export type SpaceMemberRow = SpacePresenceFace & {
  readonly isYou: boolean;
  readonly devices: MemberDevices | null;
  readonly idle: boolean;
  readonly isHost: boolean;
};

export type SpaceMemberRosterViewProps = {
  /** Connected people, in roster order. */
  readonly participants?: readonly string[] | undefined;
  readonly members: readonly SpaceMemberRow[];
  /** Live presence count for the presence probe; defaults to `members.length`. */
  readonly presentCount?: number | undefined;
  /** Whether the people list is still loading with no rows yet. */
  readonly loading?: boolean | undefined;
  /** Action bar shown below the people list (Add person and Share). */
  readonly actions?: JSX.Element;
  /** Opens Share, right under the empty list's invitation when no action bar is shown. */
  readonly onShare?: (() => void) | undefined;
  /**
   * The host removes a guest from here: when given, each guest's row
   * (never the host's or the viewer's own) offers Remove.
   */
  readonly onRemove?: ((person: SpacePerson) => void) | undefined;
};

function SpaceMemberBadges(props: {
  readonly member: SpaceMemberRow;
  readonly onRemove?: ((person: SpacePerson) => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const removable = (): SpacePerson | null =>
    props.onRemove !== undefined && !props.member.isHost && !props.member.isYou
      ? props.member.person
      : null;
  const named = (person: SpacePerson): string =>
    person.name.trim() === '' ? t`Guest` : person.name;
  const removeName = () => {
    const person = removable();
    return person === null ? t`Remove` : t`Remove ${named(person)}`;
  };
  const removeTestId = (): string =>
    Handles.spaceRemovePerson(removable()?.id ?? props.member.actor.id);
  return (
    <Section purpose="attribute">
      <Show when={props.member.isHost}>
        <SessionStatus state="host" />
      </Show>
      <Show when={removable() !== null}>
        <Action
          scope="item"
          purpose="alternative"
          label={<Trans>Remove</Trans>}
          name={removeName()}
          opens="dialog"
          run={() => {
            const person = removable();
            if (person !== null) props.onRemove?.(person);
          }}
          dataSet={{ testid: removeTestId() }}
        />
      </Show>
    </Section>
  );
}

function DeviceRoles(props: { readonly devices: MemberDevices }): JSX.Element {
  const watching = (): number =>
    props.devices.count - 1 - Number(props.devices.controller === 'other');
  return (
    <Switch>
      <Match when={props.devices.controller === 'absent'}>
        <Phrase purpose="annotation" meaning="warning">
          <Trans>Controlling device offline</Trans>
        </Phrase>
      </Match>
      <Match
        when={
          props.devices.here &&
          props.devices.count > 1 &&
          props.devices.controller !== 'unknown'
        }
      >
        <Phrase purpose="metadata">
          <Show
            when={props.devices.controller === 'here'}
            fallback={<Trans>Other device · In control</Trans>}
          >
            <Trans>This device · In control</Trans>
          </Show>
        </Phrase>
        <Show when={props.devices.controller === 'other'}>
          <Phrase purpose="annotation" meaning="information">
            <Trans>This device · Spectating</Trans>
          </Phrase>
        </Show>
        <Show when={watching() > 0}>
          <Phrase purpose="metadata">
            <Plural
              value={watching()}
              one="Other device · Spectating"
              other="# other devices · Spectating"
            />
          </Phrase>
        </Show>
      </Match>
    </Switch>
  );
}

function tellsDevices(devices: MemberDevices): boolean {
  return devices.count > 1 || devices.controller === 'absent';
}

function MemberPresence(props: {
  readonly member: SpaceMemberRow;
}): JSX.Element {
  const devices = (): MemberDevices | null => props.member.devices;
  return (
    <Switch>
      <Match when={devices() === null}>
        <Phrase purpose="metadata">
          <Trans>Offline</Trans>
        </Phrase>
      </Match>
      <Match when={devices()?.count === 0}>
        <Phrase purpose="metadata">
          <Trans>In lobby</Trans>
        </Phrase>
      </Match>
      <Match when={devices()}>
        {(connected) => (
          <>
            <Phrase purpose="metadata">
              <Show when={props.member.idle} fallback={<Trans>Online</Trans>}>
                <Phrase
                  purpose="citation"
                  testId={Handles.spaceMemberIdle(props.member.actor.id)}
                >
                  <Trans>Idle</Trans>
                </Phrase>
              </Show>
              <Show
                when={!props.member.person?.bot && tellsDevices(connected())}
              >
                {' · '}
                <Show
                  when={connected().here && connected().count === 1}
                  fallback={
                    <Plural
                      value={connected().count}
                      one="# device"
                      other="# devices"
                    />
                  }
                >
                  <Trans>This device</Trans>
                </Show>
              </Show>
            </Phrase>
            <DeviceRoles devices={connected()} />
          </>
        )}
      </Match>
    </Switch>
  );
}

type RosterRowArgs = {
  readonly id: string;
  readonly member: () => SpaceMemberRow;
  readonly you: () => string;
  readonly unnamed: () => string;
  readonly onRemove: () => ((person: SpacePerson) => void) | undefined;
};

function rosterRow({
  id,
  member,
  you,
  unnamed,
  onRemove,
}: RosterRowArgs): PresenceEntry {
  return {
    get client() {
      return member().actor;
    },
    title: (
      <Section purpose="summary">
        <Show when={!member().isYou} fallback={you()}>
          <Show when={member().person} fallback={unnamed()}>
            {(person) => (
              <SpacePersonName
                person={person()}
                testId={Handles.spaceMemberName(id)}
                purpose="participant"
              />
            )}
          </Show>
        </Show>
        <MemberPresence member={member()} />
      </Section>
    ),
    get state() {
      const current = member();
      return current.devices === null
        ? 'absent'
        : current.idle
          ? 'idle'
          : 'present';
    },
    details: <SpaceMemberBadges member={member()} onRemove={onRemove()} />,
    testId: Handles.spaceMemberRow(id),
  };
}

function RosterEmpty(props: {
  readonly hasActions: boolean;
  readonly onShare?: (() => void) | undefined;
}): JSX.Element {
  const canInvite = () => props.hasActions || props.onShare !== undefined;
  return (
    <Empty
      scope="section"
      subject="friends"
      title={
        canInvite() ? (
          <Trans>No one else is here yet</Trans>
        ) : (
          <Trans>Can’t see who’s here</Trans>
        )
      }
      body={
        canInvite() ? (
          <Trans>Send the space link to invite people.</Trans>
        ) : (
          <Trans>Waiting for the space to reconnect.</Trans>
        )
      }
      action={
        props.hasActions || props.onShare === undefined
          ? undefined
          : { label: <Trans>Invite people</Trans>, onClick: props.onShare }
      }
    />
  );
}

function sameIds(
  previous: readonly string[],
  next: readonly string[]
): boolean {
  return (
    previous.length === next.length &&
    previous.every((id, index) => id === next[index])
  );
}

function useStableRosterRows(props: SpaceMemberRosterViewProps) {
  const { t } = useLingui();
  const membersById = createMemo(() => {
    const byId = new Map<string, SpaceMemberRow>();
    for (const member of props.members) {
      if (!byId.has(member.actor.id)) byId.set(member.actor.id, member);
    }
    return byId;
  });
  const memberIds = createMemo(() => [...membersById().keys()], {
    equals: sameIds,
  });
  const rows = mapArray(memberIds, (id) => {
    const initial = present(
      membersById().get(id),
      'member row for listed actor'
    );
    const member = createMemo(() => membersById().get(id) ?? initial);
    return rosterRow({
      id,
      member,
      you: () => t`You`,
      unnamed: () => t`Guest`,
      onRemove: () => props.onRemove,
    });
  });
  const personOf = (actor: RoomActor): SpacePerson | null =>
    membersById().get(actor.id)?.person ?? null;
  return { rows, personOf };
}

/** Shows who is in the space, their connection status and the actions available to the viewer. */
export function SpaceMemberRosterView(
  props: SpaceMemberRosterViewProps
): JSX.Element {
  const { rows, personOf } = useStableRosterRows(props);
  return (
    <Section purpose="workflow">
      {props.actions}
      <Switch
        fallback={
          <RosterEmpty
            hasActions={props.actions !== undefined}
            onShare={props.onShare}
          />
        }
      >
        <Match when={props.loading === true && rows().length === 0}>
          <Loading scope="item" caption={<Trans>Loading people…</Trans>} />
        </Match>
        <Match when={rows().length > 0}>
          <Presence
            purpose="directory"
            rows={rows()}
            participants={props.participants}
            portrait={(actor) => (
              <SpacePersonAvatar person={personOf(actor)} purpose="roster" />
            )}
          />
        </Match>
      </Switch>
      <SpaceProbe testId={Handles.spacePresenceCount}>
        {props.presentCount ?? rows().length}
      </SpaceProbe>
    </Section>
  );
}
