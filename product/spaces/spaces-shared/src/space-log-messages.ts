import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { MessageRouter } from '@platform/message-shared/router';
import { createMessageRouter } from '@platform/message-shared/router';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { SpaceDeviceControlAttr } from '@product/spaces-device-shared/space-device-state';
import type { GameCommandContext } from './game';
import {
  SpaceMembersRoomAttr,
  spaceMemberArrived,
  spaceMemberDeparted,
} from './space-members-messages';

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0;
}

function validateMemberPayload(p: unknown): p is { readonly memberId: string } {
  return isPlainRecord(p) && isNonEmptyString(p['memberId']);
}

function validateLeftPayload(
  p: unknown
): p is { readonly memberId: string; readonly by?: string } {
  return (
    isPlainRecord(p) &&
    isNonEmptyString(p['memberId']) &&
    (p['by'] === undefined || isNonEmptyString(p['by']))
  );
}

function validateRenamedPayload(p: unknown): p is { readonly title: string } {
  return isPlainRecord(p) && isNonEmptyString(p['title']);
}

function validateEmptyPayload(p: unknown): p is Record<string, never> {
  return isPlainRecord(p) && Object.keys(p).length === 0;
}

export const spaceLogCmdNs = createMessageNamespace('space-log-cmd');
export const AnnounceMemberJoined = spaceLogCmdNs(
  'announce-member-joined',
  validateMemberPayload
);
export const AnnounceRenamed = spaceLogCmdNs(
  'announce-renamed',
  validateRenamedPayload
);
export const spaceLogEvtNs = createMessageNamespace('space-log-evt');
export const MemberJoined = spaceLogEvtNs(
  'member-joined',
  validateMemberPayload
);
export const MemberLeft = spaceLogEvtNs('member-left', validateLeftPayload);
export const SpaceRenamed = spaceLogEvtNs('renamed', validateRenamedPayload);
export const SpaceEnded = spaceLogEvtNs('ended', validateEmptyPayload);

export const spaceLogCommandRouter: MessageRouter<
  RoomState,
  GameCommandContext,
  HandleResult
> = createMessageRouter<RoomState, GameCommandContext, HandleResult>(
  spaceLogCmdNs
)
  .on(AnnounceMemberJoined, (_state, ctx, cmd) => {
    if (cmd.payload.memberId !== ctx.identity) {
      return {
        ok: false,
        error: {
          type: ROOM_ERROR_TYPE.unauthorized,
          reason: 'cannot announce join for another member',
        },
      };
    }
    return {
      ok: true,
      events: [MemberJoined({ memberId: cmd.payload.memberId })],
    };
  })
  .on(AnnounceRenamed, (_state, _identity, cmd) => ({
    ok: true,
    events: [SpaceRenamed({ title: cmd.payload.title })],
  }));

export const spaceLogEventReducer: MessageRouter<RoomState, void, RoomState> =
  createMessageRouter<RoomState, void, RoomState>(spaceLogEvtNs)
    .on(MemberJoined, (state, _ctx, { payload }) =>
      spaceMemberArrived(state, payload.memberId)
    )
    .on(MemberLeft, (state, _ctx, { payload }) =>
      spaceMemberDeparted(state, payload.memberId)
    )
    .on(SpaceRenamed, (state) => state)
    .on(SpaceEnded, (state) => ({
      ...state,
      ...SpaceMembersRoomAttr.stopped(true),
      ...SpaceDeviceControlAttr.controls({}),
      ...SpaceDeviceControlAttr.released([]),
      ...SpaceDeviceControlAttr.roster([]),
      ...SpaceMembersRoomAttr.seats({}),
    }));
