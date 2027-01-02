import {
  createMessageNamespace,
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import { isReservedRoomIdentity } from '@platform/room-shared/service-identity';
import {
  type HandleResult,
  ROOM_ERROR_TYPE,
  type RoomActor,
  type RoomCommand,
  type RoomError,
  type RoomState,
} from '@platform/room-shared/types';
import { RequestSimulationSnapshot } from '@product/game-simulation-protocol-shared/simulation-snapshot-request';
import { spaceDeviceInControl } from '@product/spaces-device-shared/space-device-in-control';
import {
  SpaceDeviceControlAttr,
  SpaceDeviceControlChanged,
  SpaceDeviceControlReleased,
} from '@product/spaces-device-shared/space-device-state';
import { isViewingSpaceClient } from '@product/spaces-device-shared/space-presence-client-id';
import { NoteActivity } from './space-activity';
import { AnnounceMemberJoined } from './space-log-messages';
import { MarkQuiet } from './space-quiet';

export type {
  SpaceDeviceControl,
  SpaceDeviceControls,
} from '@product/spaces-device-shared/space-device-state';
export {
  SpaceDeviceControlAttr,
  spaceDeviceControlFor,
} from '@product/spaces-device-shared/space-device-state';

const nonempty = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;
const spaceDeviceCmdNs = createMessageNamespace('space-device-cmd');
export const UseSpaceDevice = spaceDeviceCmdNs(
  'use-device',
  (value): value is { clientId: string; expectedToken: string | null } =>
    isPlainRecord(value) &&
    nonempty(value['clientId']) &&
    (value['expectedToken'] === null || nonempty(value['expectedToken']))
);
export const ReleaseSpaceDevice = spaceDeviceCmdNs(
  'release-device',
  (value): value is { clientId: string; expectedToken: string } =>
    isPlainRecord(value) &&
    nonempty(value['clientId']) &&
    nonempty(value['expectedToken'])
);
export const SpaceDeviceCommand = spaceDeviceCmdNs(
  'command',
  (value): value is { clientId: string; token: string; command: Message } =>
    isPlainRecord(value) &&
    nonempty(value['clientId']) &&
    nonempty(value['token']) &&
    isMessageEnvelope(value['command'])
);
type Preview = {
  readonly attemptId: string;
  readonly positionId: string;
  readonly action: string | null;
};

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256;
}

const preview = createMessageNamespace('puzzle-path-preview');
export const PreviewPuzzlePath = preview(
  'show',
  (value): value is Preview =>
    isPlainRecord(value) &&
    isId(value['attemptId']) &&
    isId(value['positionId']) &&
    (value['action'] === null ||
      (typeof value['action'] === 'string' && value['action'].length <= 8192))
);

type BoardTargetPreview = {
  readonly gameId: string;
  readonly side: string;
  readonly target: string | null;
};

const boardTargetPreview = createMessageNamespace('board-target-preview');
export const PreviewBoardTarget = boardTargetPreview(
  'show',
  (value): value is BoardTargetPreview =>
    isPlainRecord(value) &&
    isId(value['gameId']) &&
    typeof value['side'] === 'string' &&
    value['side'].length > 0 &&
    value['side'].length <= 32 &&
    (value['target'] === null ||
      (typeof value['target'] === 'string' &&
        value['target'].length > 0 &&
        value['target'].length <= 64))
);

export function isSpaceDevicePassiveCommand(payload: Message): boolean {
  return (
    RequestSimulationSnapshot.is(payload) ||
    NoteActivity.is(payload) ||
    MarkQuiet.is(payload) ||
    AnnounceMemberJoined.is(payload)
  );
}
const denied = (reason: string): RoomError => ({
  type: ROOM_ERROR_TYPE.unauthorized,
  reason,
});
const conflict = (reason: string): RoomError => ({
  type: ROOM_ERROR_TYPE.conflict,
  reason,
});
function viewing(
  state: RoomState,
  identity: string,
  clientId: string
): boolean {
  return (
    isViewingSpaceClient(clientId) &&
    SpaceDeviceControlAttr.roster
      .from(state)
      .some((actor) => actor.id === identity && actor.clientId === clientId)
  );
}
export function useSpaceDevice(
  state: RoomState,
  command: RoomCommand,
  identity: string
): HandleResult {
  if (!UseSpaceDevice.is(command.payload))
    return { ok: false, error: denied('invalid device claim') };
  const claim = command.payload.payload;
  if (
    command.clientId !== claim.clientId ||
    !viewing(state, identity, claim.clientId)
  )
    return {
      ok: false,
      error: denied('device must belong to the connected member'),
    };
  const control = SpaceDeviceControlAttr.controls.from(state)[identity];
  if ((control?.token ?? null) !== claim.expectedToken)
    return {
      ok: false,
      error: conflict('device control changed; refresh before taking control'),
    };
  return {
    ok: true,
    events: [
      SpaceDeviceControlChanged({
        memberId: identity,
        clientId: claim.clientId,
        token: command.id,
      }),
    ],
  };
}
export function releaseSpaceDevice(
  state: RoomState,
  command: RoomCommand,
  identity: string
): HandleResult {
  if (!ReleaseSpaceDevice.is(command.payload))
    return { ok: false, error: denied('invalid device release') };
  const release = command.payload.payload;
  if (
    command.clientId !== release.clientId ||
    !viewing(state, identity, release.clientId)
  )
    return {
      ok: false,
      error: denied('device must belong to the connected member'),
    };
  const control = SpaceDeviceControlAttr.controls.from(state)[identity];
  if (
    !spaceDeviceInControl(control, release.clientId) ||
    control?.token !== release.expectedToken
  )
    return {
      ok: false,
      error: conflict('this device no longer controls the space'),
    };
  return {
    ok: true,
    events: [
      SpaceDeviceControlReleased({
        memberId: identity,
        clientId: release.clientId,
      }),
    ],
  };
}
type CheckedCommand =
  | { command: RoomCommand; error: null }
  | { error: RoomError };

function isNestedDeviceCommand(type: string): boolean {
  return (
    type === SpaceDeviceCommand.type ||
    type === UseSpaceDevice.type ||
    type === ReleaseSpaceDevice.type
  );
}

function unwrapEnvelope(
  state: RoomState,
  command: RoomCommand,
  sender: { readonly identity: string; readonly actor: RoomActor | undefined },
  envelope: ReturnType<typeof SpaceDeviceCommand>['payload']
): CheckedCommand {
  const { identity, actor } = sender;
  const control = SpaceDeviceControlAttr.controls.from(state)[identity];
  const connected =
    actor === undefined
      ? viewing(state, identity, envelope.clientId)
      : actor.id === identity &&
        actor.clientId === envelope.clientId &&
        isViewingSpaceClient(actor.clientId);
  if (command.clientId !== envelope.clientId || !connected)
    return { error: denied('device must belong to the connected member') };
  if (
    !spaceDeviceInControl(control, envelope.clientId) ||
    control?.token !== envelope.token
  )
    return { error: conflict('this device no longer controls the space') };
  if (isNestedDeviceCommand(envelope.command.type))
    return { error: denied('nested device commands are not allowed') };
  return { command: { ...command, payload: envelope.command }, error: null };
}

function passiveCommand(command: RoomCommand): CheckedCommand {
  const payload = command.payload;
  if (
    (NoteActivity.is(payload) || MarkQuiet.is(payload)) &&
    command.clientId !== undefined &&
    command.clientId !== payload.payload.clientId
  )
    return { error: denied('presence must belong to the connected device') };
  return { command, error: null };
}

export function unwrapSpaceDeviceCommand(
  state: RoomState,
  command: RoomCommand,
  identity: string,
  options: {
    readonly allowUninitialized?: boolean;
    readonly actor?: RoomActor;
  } = {}
): CheckedCommand {
  if (SpaceDeviceCommand.is(command.payload))
    return unwrapEnvelope(
      state,
      command,
      { identity, actor: options.actor },
      command.payload.payload
    );
  if (isReservedRoomIdentity(identity)) return { command, error: null };
  if (isSpaceDevicePassiveCommand(command.payload))
    return passiveCommand(command);
  if (
    (command.clientId !== undefined && !options.allowUninitialized) ||
    Object.hasOwn(SpaceDeviceControlAttr.controls.from(state), identity)
  )
    return { error: denied('send a command from the controlling device') };
  return { command, error: null };
}
