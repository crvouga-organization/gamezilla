import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { createMessageRouter } from '@platform/message-shared/router';
import { ROOM_PRESENCE_IDENTITY } from '@platform/room-shared/builtin';
import type {
  HandleResult,
  RoomActor,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  spaceDevicePresenceEvents,
  spaceDeviceRosterChanges,
} from '@product/spaces-device-shared/space-device-presence';
import { isSpaceDeviceRoster } from '@product/spaces-device-shared/space-device-state';
import type { GameCommandContext } from './game';
import { MemberLeft, SpaceEnded } from './space-log-messages';
import {
  isWholeNumber,
  nextSpaceAway,
  SpaceAwayChanged,
  SpaceHostObserved,
  SpaceMembersRoomAttr,
  SpaceRestrictionsChanged,
  SpaceSeatJoined,
  SpaceSeatLeft,
  spaceAwayChanges,
  spaceRestrictionPairs,
  spaceSeatMemberIds,
} from './space-members-messages';

export const spaceServiceCmdNs = createMessageNamespace('space-service-cmd');
export const ApplySpaceMembership = spaceServiceCmdNs(
  'apply-membership',
  (
    value
  ): value is {
    memberId: string;
    change: 'joined' | 'left' | 'stopped' | 'ended';
    revision?: number;
    by?: string;
  } =>
    isPlainRecord(value) &&
    typeof value['memberId'] === 'string' &&
    value['memberId'].length > 0 &&
    ['joined', 'left', 'stopped', 'ended'].includes(String(value['change'])) &&
    (value['revision'] === undefined || isWholeNumber(value['revision'])) &&
    (value['by'] === undefined ||
      (typeof value['by'] === 'string' && value['by'].length > 0))
);

export const ApplySpaceRestrictions = spaceServiceCmdNs(
  'apply-restrictions',
  (value): value is { blocks: readonly (readonly [string, string])[] } =>
    isPlainRecord(value) &&
    Array.isArray(value['blocks']) &&
    value['blocks'].every(
      (pair) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every((id) => typeof id === 'string' && id.length > 0)
    )
);

export const ObserveSpacePresence = spaceServiceCmdNs(
  'observe-presence',
  (
    value
  ): value is {
    present: readonly string[];
    roster?: readonly RoomActor[];
    hostMemberId?: string;
  } =>
    isPlainRecord(value) &&
    Array.isArray(value['present']) &&
    value['present'].every((id) => typeof id === 'string') &&
    (value['hostMemberId'] === undefined ||
      (typeof value['hostMemberId'] === 'string' &&
        value['hostMemberId'].length > 0)) &&
    (value['roster'] === undefined || isSpaceDeviceRoster(value['roster']))
);

export function spacePresenceCommand(
  state: RoomState,
  present: readonly string[],
  roster?: readonly RoomActor[],
  authorities: readonly string[] = []
): ReturnType<typeof ObserveSpacePresence> | null {
  if (present.length === 0 && spaceSeatMemberIds(state).length <= 1)
    return null;
  const hostMemberId = authorities[0];
  return (hostMemberId !== undefined &&
    SpaceMembersRoomAttr.hostMemberId.from(state) !== hostMemberId) ||
    spaceAwayChanges(state, present) ||
    (roster !== undefined && spaceDeviceRosterChanges(state, roster))
    ? ObserveSpacePresence({
        present: [...present].sort(),
        ...(hostMemberId === undefined ? {} : { hostMemberId }),
        ...(roster === undefined ? {} : { roster }),
      })
    : null;
}

type MembershipChange = ReturnType<typeof ApplySpaceMembership>['payload'];

function isKnownSeat(
  state: RoomState,
  { memberId, revision }: MembershipChange
): boolean {
  return (
    revision !== undefined &&
    SpaceMembersRoomAttr.revisions.from(state)[memberId] === revision &&
    spaceSeatMemberIds(state).includes(memberId)
  );
}

function isOvertaken(state: RoomState, change: MembershipChange): boolean {
  if (change.change === 'joined' && SpaceMembersRoomAttr.stopped.from(state))
    return true;
  const known = SpaceMembersRoomAttr.revisions.from(state)[change.memberId];
  return (
    known !== undefined &&
    change.revision !== undefined &&
    change.revision < known
  );
}

export const spaceServiceCommandRouter = createMessageRouter<
  RoomState,
  GameCommandContext,
  HandleResult
>(spaceServiceCmdNs)
  .on(ApplySpaceMembership, (state, _ctx, command) => {
    const { memberId, change, revision, by } = command.payload;
    if (change === 'stopped' || change === 'ended')
      return { ok: true, events: [SpaceEnded({})] };
    if (isOvertaken(state, command.payload))
      return {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.conflict,
          reason: 'a newer change of this membership is known',
        },
      };
    const seat = revision === undefined ? { memberId } : { memberId, revision };
    if (change === 'joined')
      return {
        ok: true,
        events: isKnownSeat(state, command.payload)
          ? []
          : [SpaceSeatJoined(seat)],
      };
    const remover = by === undefined ? {} : { by };
    return {
      ok: true,
      events: [
        SpaceSeatLeft({ ...seat, ...remover }),
        MemberLeft({ memberId, ...remover }),
      ],
    };
  })
  .on(ApplySpaceRestrictions, (_state, _ctx, command) => {
    return {
      ok: true,
      events: [
        SpaceRestrictionsChanged({
          pairs: spaceRestrictionPairs(command.payload.blocks),
        }),
      ],
    };
  })
  .on(ObserveSpacePresence, (state, ctx, command) => {
    if (ctx.identity !== ROOM_PRESENCE_IDENTITY)
      return {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.unauthorized,
          reason: 'requires the room engine',
        },
      };
    const awayChanged = spaceAwayChanges(state, command.payload.present);
    const roster = command.payload.roster;
    const rosterChanged =
      roster !== undefined && spaceDeviceRosterChanges(state, roster);
    const host = command.payload.hostMemberId;
    const hostChanged =
      host !== undefined &&
      SpaceMembersRoomAttr.hostMemberId.from(state) !== host;
    if (!awayChanged && !rosterChanged && !hostChanged)
      return {
        ok: false,
        error: { type: ROOM_ERROR_TYPE.conflict, reason: 'presence unchanged' },
      };
    return {
      ok: true,
      events: [
        ...(hostChanged ? [SpaceHostObserved({ memberId: host })] : []),
        ...(awayChanged
          ? [
              SpaceAwayChanged({
                away: nextSpaceAway(state, command.payload.present, ctx.ts),
              }),
            ]
          : []),
        ...(rosterChanged
          ? spaceDevicePresenceEvents(state, roster, ctx.commandId)
          : []),
      ],
    };
  });
