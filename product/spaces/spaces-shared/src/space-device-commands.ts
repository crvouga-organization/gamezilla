import {
  createMessageNamespace,
  isMessageEnvelope,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';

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
