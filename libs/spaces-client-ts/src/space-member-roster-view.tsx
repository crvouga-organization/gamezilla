import { Handles } from '@libs/test-ids-shared-ts/handles';
import { resolveParticipantColor } from '@pkgs/collab-root-shared-ts/participant-color';
import type { PresenceRosterRow } from '@pkgs/collab-ui-client-ts/presence-roster-list';
import { PresenceRosterList } from '@pkgs/collab-ui-client-ts/presence-roster-list';
import { Plural, Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { RoomActor } from '@pkgs/room-root-shared-ts/types';
import { FriendsArt } from '@pkgs/ui-root-client-ts/illustration';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-root-client-ts/semantic-content';
import { Empty } from '@pkgs/ui-root-client-ts/semantic-state';
import { HostStatus } from '@pkgs/ui-root-client-ts/semantic-status';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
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
  readonly members: readonly SpaceMemberRow[];
  /** Opens Share, right under the empty list's invitation. */
  readonly onShare?: (() => void) | undefined;
  /**
   * The host removes a guest from here as from Share: given, each guest's
   * row (never the host's or the viewer's own) offers Remove.
   */
  readonly onRemove?: ((person: SpacePerson) => void) | undefined;
};

function SpaceMemberBadges(props: {
  readonly member: SpaceMemberRow;
  readonly onRemove?: ((person: SpacePerson) => void) | undefined;
}): JSX.Element {
  const removable = (): SpacePerson | null =>
    props.onRemove !== undefined && !props.member.isHost && !props.member.isYou
      ? props.member.person
      : null;
  return (
    <StackHorizontal align="center" gap="xs">
      <Show when={props.member.isHost}>
        <HostStatus />
      </Show>
      <Show when={removable()} keyed>
        {(person) => (
          <Action
            scope="item"
            purpose="alternative"
            label={<Trans>Remove</Trans>}
            run={() => props.onRemove?.(person)}
            dataSet={{ testid: `space-member-remove-${person.id}` }}
          />
        )}
      </Show>
    </StackHorizontal>
  );
}

function DeviceRoles(props: { readonly devices: MemberDevices }): JSX.Element {
  const devices = props.devices;
  const watching = devices.count - 1 - Number(devices.controller === 'other');
  return (
    <Switch>
      <Match when={devices.controller === 'absent'}>
        <Phrase purpose="annotation" meaning="warning">
          <Trans>Controlling device offline</Trans>
        </Phrase>
      </Match>
      <Match
        when={
          devices.here && devices.count > 1 && devices.controller !== 'unknown'
        }
      >
        <Phrase purpose="metadata">
          <Show
            when={devices.controller === 'here'}
            fallback={<Trans>Other device · In control</Trans>}
          >
            <Trans>This device · In control</Trans>
          </Show>
        </Phrase>
        <Show when={devices.controller === 'other'}>
          <Phrase purpose="annotation" meaning="information">
            <Trans>This device · Spectating</Trans>
          </Phrase>
        </Show>
        <Show when={watching > 0}>
          <Phrase purpose="metadata">
            <Plural
              value={watching}
              one="Other device · Spectating"
              other="# other devices · Spectating"
            />
          </Phrase>
        </Show>
      </Match>
    </Switch>
  );
}

function MemberPresence(props: {
  readonly member: SpaceMemberRow;
}): JSX.Element {
  const devices = props.member.devices;
  if (!devices)
    return (
      <Phrase purpose="metadata">
        <Trans>Offline</Trans>
      </Phrase>
    );
  if (!devices.count)
    return (
      <Phrase purpose="metadata">
        <Trans>In lobby</Trans>
      </Phrase>
    );
  return (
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
        <Show when={!props.member.person?.bot}>
          {' · '}
          <Show
            when={devices.here && devices.count === 1}
            fallback={
              <Plural value={devices.count} one="# device" other="# devices" />
            }
          >
            <Trans>This device</Trans>
          </Show>
        </Show>
      </Phrase>
      <DeviceRoles devices={devices} />
    </>
  );
}

function rosterRow(
  member: SpaceMemberRow,
  you: string,
  unnamed: string,
  onRemove?: ((person: SpacePerson) => void) | undefined
): PresenceRosterRow {
  const id = member.actor.id;
  return {
    client: member.actor,
    title: (
      <StackVertical gap="xs" grow>
        {member.isYou ? (
          you
        ) : member.person === null ? (
          unnamed
        ) : (
          <SpacePersonName
            person={member.person}
            testId={Handles.spaceMemberName(id)}
            purpose="participant"
          />
        )}
        <MemberPresence member={member} />
      </StackVertical>
    ),
    isYou: member.isYou,
    isThisTab: member.devices?.here ?? false,
    offline: member.devices === null,
    idle: member.idle,
    badges: <SpaceMemberBadges member={member} onRemove={onRemove} />,
    dataSet: { testid: Handles.spaceMemberRow(id) },
  };
}

/** Shows who is in the space, their connection status and the actions available to the viewer. */
export function SpaceMemberRosterView(
  props: SpaceMemberRosterViewProps
): JSX.Element {
  const { t } = useLingui();
  const rows = createMemo(() =>
    props.members.map((member) =>
      rosterRow(member, t`You`, t`Guest`, props.onRemove)
    )
  );
  const find = (id: string): SpaceMemberRow | undefined =>
    props.members.find((member) => member.actor.id === id);
  const personOf = (actor: RoomActor): SpacePerson | null =>
    find(actor.id)?.person ?? null;
  return (
    <>
      <Show
        when={rows().length > 0}
        fallback={
          <Empty
            scope="section"
            icon={FriendsArt}
            title={
              props.onShare ? (
                <Trans>No one else is here yet</Trans>
              ) : (
                <Trans>Presence unavailable</Trans>
              )
            }
            body={
              props.onShare ? (
                <Trans>Share the space link to invite people.</Trans>
              ) : (
                <Trans>Waiting for the space to reconnect.</Trans>
              )
            }
            action={
              props.onShare === undefined
                ? undefined
                : { label: <Trans>Share</Trans>, onClick: props.onShare }
            }
          />
        }
      >
        <PresenceRosterList
          rows={rows()}
          colorForParticipant={(id) =>
            (find(id)?.color ?? resolveParticipantColor(id)).css
          }
          renderAvatar={(actor, size) => (
            <SpacePersonAvatar person={personOf(actor)} size={size} />
          )}
        />
      </Show>
      <SpaceProbe testId={Handles.spacePresenceCount}>
        {rows().length}
      </SpaceProbe>
    </>
  );
}
