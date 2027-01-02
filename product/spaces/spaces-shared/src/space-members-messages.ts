import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { MessageRouter } from '@platform/message-shared/router';
import { createMessageRouter } from '@platform/message-shared/router';
import type { RoomState } from '@platform/room-shared/types';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import {
  isNonEmptyString,
  isPair,
  isWholeNumber,
  parsePersonNumbers,
  type SpaceAwayMap,
  SpaceMembersRoomAttr,
  type SpaceRestrictions,
  type SpaceSeatsMap,
  validateMemberPayload,
} from './space-members-attributes';

export { spaceRestrictionPairs } from './space-members-attributes';
export {
  isWholeNumber,
  type SpaceAwayMap,
  SpaceMembersRoomAttr,
  type SpaceRestrictions,
  type SpaceSeatsMap,
};

type SeatChange = { readonly memberId: string; readonly revision?: number };

function isSeatChange(p: unknown): p is SeatChange {
  return (
    isPlainRecord(p) &&
    (p['revision'] === undefined || isWholeNumber(p['revision'])) &&
    validateMemberPayload(p)
  );
}

export const spaceMembersEvtNs = createMessageNamespace('space-members-evt');
export const SpaceHostObserved = spaceMembersEvtNs(
  'host-observed',
  validateMemberPayload
);
export const SpaceSeatJoined = spaceMembersEvtNs('seat-joined', isSeatChange);
export const SpaceSeatLeft = spaceMembersEvtNs(
  'seat-left',
  (p): p is SeatChange & { readonly by?: string } =>
    isPlainRecord(p) &&
    (p['by'] === undefined || isNonEmptyString(p['by'])) &&
    isSeatChange(p)
);
export const SpaceAwayChanged = spaceMembersEvtNs(
  'away-changed',
  (p): p is { readonly away: SpaceAwayMap } =>
    isPlainRecord(p) &&
    isPlainRecord(p['away']) &&
    Object.keys(parsePersonNumbers(p['away'])).length ===
      Object.keys(p['away']).length
);
export const SpaceRestrictionsChanged = spaceMembersEvtNs(
  'restrictions-changed',
  (p): p is { readonly pairs: SpaceRestrictions } =>
    isPlainRecord(p) && Array.isArray(p['pairs']) && p['pairs'].every(isPair)
);

function readSeats(state: RoomState): SpaceSeatsMap {
  return SpaceMembersRoomAttr.seats.from(state);
}

export function spaceMemberArrived(
  state: RoomState,
  memberId: string
): RoomState {
  const arrived = SpaceMembersRoomAttr.arrived.from(state);
  return Object.hasOwn(arrived, memberId)
    ? state
    : {
        ...state,
        ...SpaceMembersRoomAttr.arrived({ ...arrived, [memberId]: true }),
      };
}

export function spaceMemberDeparted(
  state: RoomState,
  memberId: string
): RoomState {
  const arrived = { ...SpaceMembersRoomAttr.arrived.from(state) };
  if (!Object.hasOwn(arrived, memberId)) return state;
  delete arrived[memberId];
  return { ...state, ...SpaceMembersRoomAttr.arrived(arrived) };
}

function knownRevision(
  state: RoomState,
  { memberId, revision }: SeatChange
): RoomState {
  return revision === undefined
    ? {}
    : SpaceMembersRoomAttr.revisions({
        ...SpaceMembersRoomAttr.revisions.from(state),
        [memberId]: revision,
      });
}

export function createSpaceMembersEventReducer(
  now: () => number
): MessageRouter<RoomState, void, RoomState> {
  return createMessageRouter<RoomState, void, RoomState>(spaceMembersEvtNs)
    .on(SpaceHostObserved, (state, _ctx, evt) => ({
      ...state,
      ...SpaceMembersRoomAttr.hostMemberId(evt.payload.memberId),
    }))
    .on(SpaceSeatJoined, (state, _ctx, evt) => {
      const seats = { ...readSeats(state) };
      if (seats[evt.payload.memberId] === undefined) {
        seats[evt.payload.memberId] = {
          joinedAt: new Date(now()).toISOString(),
        };
      }
      return {
        ...state,
        ...SpaceMembersRoomAttr.seats(seats),
        ...knownRevision(state, evt.payload),
      };
    })
    .on(SpaceSeatLeft, (state, _ctx, evt) => {
      const seats = { ...readSeats(state) };
      delete seats[evt.payload.memberId];
      const controls = { ...SpaceDeviceControlAttr.controls.from(state) };
      delete controls[evt.payload.memberId];
      const away = { ...SpaceMembersRoomAttr.away.from(state) };
      const wasAway = Object.hasOwn(away, evt.payload.memberId);
      delete away[evt.payload.memberId];
      return {
        ...spaceMemberDeparted(state, evt.payload.memberId),
        ...SpaceMembersRoomAttr.seats(seats),
        ...SpaceDeviceControlAttr.controls(controls),
        ...SpaceDeviceControlAttr.released(
          SpaceDeviceControlAttr.released
            .from(state)
            .filter((id) => id !== evt.payload.memberId)
        ),
        ...SpaceDeviceControlAttr.roster(
          SpaceDeviceControlAttr.roster
            .from(state)
            .filter((actor) => actor.id !== evt.payload.memberId)
        ),
        ...(wasAway ? SpaceMembersRoomAttr.away(away) : {}),
        ...knownRevision(state, evt.payload),
      };
    })
    .on(SpaceAwayChanged, (state, _ctx, evt) => ({
      ...state,
      ...SpaceMembersRoomAttr.away(evt.payload.away),
    }))
    .on(SpaceRestrictionsChanged, (state, _ctx, evt) => ({
      ...state,
      ...SpaceMembersRoomAttr.restrictions(evt.payload.pairs),
    }));
}

export function spaceMembersRestricted(
  state: RoomState,
  a: string,
  b: string
): boolean {
  return SpaceMembersRoomAttr.restrictions
    .from(state)
    .some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function nextSpaceAway(
  state: RoomState,
  present: readonly string[],
  now: number
): SpaceAwayMap {
  const away = SpaceMembersRoomAttr.away.from(state);
  const next: Record<string, number> = {};
  for (const memberId of spaceSeatMemberIds(state))
    if (!present.includes(memberId)) next[memberId] = away[memberId] ?? now;
  return next;
}

export function spaceAwayChanges(
  state: RoomState,
  present: readonly string[]
): boolean {
  if (SpaceMembersRoomAttr.stopped.from(state)) return false;
  const away = Object.keys(SpaceMembersRoomAttr.away.from(state)).sort();
  const next = Object.keys(nextSpaceAway(state, present, 0)).sort();
  return away.join('\n') !== next.join('\n');
}

export function spaceSeatMemberIds(state: RoomState): readonly string[] {
  return Object.keys(readSeats(state)).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );
}
