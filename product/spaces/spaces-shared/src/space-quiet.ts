import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import type { MessageRouter } from '@platform/message-shared/router';
import { createMessageRouter } from '@platform/message-shared/router';
import type { HandleResult, RoomState } from '@platform/room-shared/types';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import type { GameCommandContext } from './game';

const quietNs = createAttrNamespace('space', 'quiet');

export type SpaceQuietMap = Readonly<Record<string, true>>;

function parseQuiet(value: unknown): SpaceQuietMap {
  if (!isPlainRecord(value)) return {};
  const out: Record<string, true> = {};
  for (const [clientId, mark] of Object.entries(value)) {
    if (mark === true && clientId.length > 0) out[clientId] = true;
  }
  return out;
}

export const SpaceQuietRoomAttr = {
  quiet: quietNs.json('marks', parseQuiet),
} as const;

function validateMark(payload: unknown): payload is SpaceQuietMark {
  return (
    isPlainRecord(payload) &&
    typeof payload['clientId'] === 'string' &&
    payload['clientId'].length > 0 &&
    typeof payload['quiet'] === 'boolean'
  );
}

export type SpaceQuietMark = {
  readonly clientId: string;
  readonly quiet: boolean;
};

export const spaceQuietCmdNs = createMessageNamespace('space-quiet-cmd');
export const MarkQuiet = spaceQuietCmdNs('mark-quiet', validateMark);

export const spaceQuietEvtNs = createMessageNamespace('space-quiet-evt');
export const QuietMarked = spaceQuietEvtNs('quiet-marked', validateMark);

export const spaceQuietCommandRouter: MessageRouter<
  RoomState,
  GameCommandContext,
  HandleResult
> = createMessageRouter<RoomState, GameCommandContext, HandleResult>(
  spaceQuietCmdNs
).on(MarkQuiet, (state, _ctx, cmd) => {
  const isQuiet =
    SpaceQuietRoomAttr.quiet.from(state)[cmd.payload.clientId] === true;
  return {
    ok: true,
    events: isQuiet === cmd.payload.quiet ? [] : [QuietMarked(cmd.payload)],
  };
});

export const spaceQuietEventReducer: MessageRouter<RoomState, void, RoomState> =
  createMessageRouter<RoomState, void, RoomState>(spaceQuietEvtNs).on(
    QuietMarked,
    (state, _ctx, evt) => {
      const quiet = { ...SpaceQuietRoomAttr.quiet.from(state) };
      if (evt.payload.quiet) quiet[evt.payload.clientId] = true;
      else delete quiet[evt.payload.clientId];
      return { ...state, ...SpaceQuietRoomAttr.quiet(quiet) };
    }
  );

export function memberIsIdle(
  quiet: SpaceQuietMap,
  clientIds: readonly string[]
): boolean {
  const looking = clientIds.filter((id) => isViewingSpaceClient(id));
  return looking.length > 0 && looking.every((id) => quiet[id] === true);
}
