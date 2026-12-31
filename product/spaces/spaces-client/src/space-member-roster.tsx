import { createSteadyEffect } from '@platform/clock-client/steady';
import { useNamedRoomRoster } from '@platform/room-client/room-clients-context';
import { useMyId } from '@product/auth-client/use-current-user';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import type { JSX } from '@solidjs/web';
import { createMemo, mapArray } from 'solid-js';
import { memberDevices } from './space-member-devices';
import type { SpaceMemberRow } from './space-member-roster-view';
import { SpaceMemberRosterView } from './space-member-roster-view';
import type { SpacePerson } from './space-person-view';
import { useSpaceRoomClientId } from './space-room-context';
import { useMemberRole } from './use-member-role';
import { useOpenSpacePresence } from './use-open-space-presence';
import { useSpaceCan } from './use-space-can';
import { useClearSpaceQuiet } from './use-space-device-quiet';
import { useSpacePerson } from './use-space-people';
import {
  SPACE_ROOM_NAME,
  useSpaceRoomSelector,
} from './use-space-room-selector';

export type SpaceMemberRosterProps = {
  spaceId: string;
  visible: boolean;
  /** People with access to this space; those not currently present appear as offline. */
  accessPeople?: readonly SpacePerson[] | undefined;
  /** Host profile id, used to mark offline hosts in the unified list. */
  hostId?: string | null | undefined;
  /** Whether the access list is still loading. */
  loading?: boolean | undefined;
  /** Hide offline access entries and action bar while spectating or paused. */
  presenceOnly?: boolean | undefined;
  readonly onInvited?: (() => void) | undefined;
  /** Action bar shown below the people list (Add person and Share). */
  actions?: JSX.Element;
  /** Starts removing a guest; offered only to someone who may. */
  onRemove?: ((person: SpacePerson) => void) | undefined;
};

function mergeAccessPeople(args: {
  readonly present: readonly SpaceMemberRow[];
  readonly accessPeople?: readonly SpacePerson[] | undefined;
  readonly hostId?: string | null | undefined;
  readonly myId: string;
  readonly presenceOnly: boolean;
}): readonly SpaceMemberRow[] {
  if (args.presenceOnly || !args.accessPeople?.length) return args.present;
  const seen = new Set(args.present.map((member) => member.actor.id));
  const offline: SpaceMemberRow[] = [];
  for (const person of args.accessPeople) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    offline.push({
      actor: { id: person.id, clientId: person.id },
      person,
      isYou: person.id === args.myId,
      devices: null,
      idle: false,
      isHost: person.id === args.hostId,
    });
  }
  return [...args.present, ...offline];
}

/**
 * Wires {@link SpaceMemberRosterView} to the room this device holds and to the
 * space's access list: who is connected, who is idle, who has access offline,
 * and who hosts. Opening it clears the quiet marker.
 */
export function SpaceMemberRoster(props: SpaceMemberRosterProps): JSX.Element {
  const myId = useMyId();
  const presence = useOpenSpacePresence(() => props.spaceId);
  const selfClientId = useSpaceRoomClientId();
  const roster = useNamedRoomRoster(SPACE_ROOM_NAME);
  const controls = useSpaceRoomSelector(SpaceDeviceControlAttr.controls.from);
  const devices = createMemo(() =>
    memberDevices(roster(), controls(), myId(), selfClientId())
  );
  const clearQuiet = useClearSpaceQuiet();
  const canManage = useSpaceCan(
    () => props.spaceId,
    PERMISSION.spacesManageMembers
  );
  createSteadyEffect(
    () => props.visible,
    (visible) => {
      if (visible) clearQuiet();
    }
  );

  const presentMembers = mapArray(presence.people, (person) => {
    const role = useMemberRole(() => props.spaceId, person.id);
    const shown = useSpacePerson(() => person.id);
    return createMemo(
      (): SpaceMemberRow => ({
        actor: { id: person.id, clientId: person.clientId },
        person: shown(),
        isYou: person.id === myId(),
        devices: presence.live() ? devices()(person.id) : null,
        idle: presence.idle().has(person.id),
        isHost: role() === 'host',
      })
    );
  });

  const combinedMembers = createMemo(() =>
    mergeAccessPeople({
      present: presentMembers().map((member) => member()),
      accessPeople: props.accessPeople,
      hostId: props.hostId,
      myId: myId(),
      presenceOnly: props.presenceOnly === true,
    })
  );

  return (
    <SpaceMemberRosterView
      onInvited={props.presenceOnly ? undefined : props.onInvited}
      loading={props.loading}
      actions={props.presenceOnly === true ? undefined : props.actions}
      onRemove={canManage() ? props.onRemove : undefined}
      participants={roster().map((member) => member.id)}
      presentCount={presence.people().length}
      members={combinedMembers()}
    />
  );
}
