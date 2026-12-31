import { isUuid } from '@platform/uuid-shared/uuid';

export const SPACE_ROOM_MODULE_NAME = 'space';

export const SPACE_ROOM_SCHEMA_VERSION = '2';

export const ROOM_ENDED = 'room ended';

export const SPACE_CLIENT_PLACE_PREFIX = {
  'hosting-from-lobby': 'away:',
  lobby: 'lobby:',
} as const;

export const SPACE_CLIENT_DEVICE_CODES = [
  ['iphone', 'i'],
  ['ipad', 'p'],
  ['android', 'a'],
  ['edge', 'e'],
  ['firefox', 'f'],
  ['chrome', 'c'],
  ['safari', 's'],
] as const;

export function isSpaceSessionId(value: string): boolean {
  const suffix = SPACE_CLIENT_DEVICE_CODES.map(([, code]) => `.${code}`).find(
    (kind) => value.endsWith(kind)
  );
  return isUuid(value.slice(0, value.length - (suffix?.length ?? 0)));
}

export function isSpaceClientId(clientId: string): boolean {
  const prefix = Object.values(SPACE_CLIENT_PLACE_PREFIX).find((place) =>
    clientId.startsWith(place)
  );
  return isSpaceSessionId(clientId.slice(prefix?.length ?? 0));
}
