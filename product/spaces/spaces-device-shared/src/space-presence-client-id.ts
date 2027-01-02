import {
  SPACE_CLIENT_DEVICE_CODES,
  SPACE_CLIENT_PLACE_PREFIX,
} from '@product/app-module-shared/room-schema';

const AWAY_PREFIX = SPACE_CLIENT_PLACE_PREFIX['hosting-from-lobby'];
const LOBBY_PREFIX = SPACE_CLIENT_PLACE_PREFIX.lobby;

export type SpaceClientPlace = 'viewing' | 'hosting-from-lobby' | 'lobby';

const PREFIX: Record<SpaceClientPlace, string> = {
  viewing: '',
  'hosting-from-lobby': AWAY_PREFIX,
  lobby: LOBBY_PREFIX,
};

export function spacePresenceClientId(
  sessionClientId: string,
  place: SpaceClientPlace
): string {
  return `${PREFIX[place]}${sessionClientId}`;
}

export function spaceDeviceClientId(presenceClientId: string): string {
  if (presenceClientId.startsWith(AWAY_PREFIX))
    return presenceClientId.slice(AWAY_PREFIX.length);
  if (presenceClientId.startsWith(LOBBY_PREFIX))
    return presenceClientId.slice(LOBBY_PREFIX.length);
  return presenceClientId;
}

export function isViewingSpaceClient(clientId: string): boolean {
  return (
    clientId.length > 0 &&
    !clientId.startsWith(AWAY_PREFIX) &&
    !clientId.startsWith(LOBBY_PREFIX)
  );
}

export function isPresentSpaceClient(clientId: string): boolean {
  return !clientId.startsWith(LOBBY_PREFIX);
}

export type SpaceDeviceKind = (typeof SPACE_CLIENT_DEVICE_CODES)[number][0];

function deviceKind(agent: string): SpaceDeviceKind | undefined {
  if (/iPhone/i.test(agent)) return 'iphone';
  if (/iPad/i.test(agent)) return 'ipad';
  if (/Android/i.test(agent)) return 'android';
  if (/Edg\//i.test(agent)) return 'edge';
  if (/Firefox\//i.test(agent)) return 'firefox';
  if (/OPR\/|SamsungBrowser\/|Chromium\//i.test(agent)) return undefined;
  if (/Chrome\//i.test(agent)) return 'chrome';
  if (/Version\/.*Safari\//i.test(agent)) return 'safari';
  return undefined;
}

export function spaceSessionId(id: string, agent: string | null): string {
  const kind = deviceKind(agent ?? '');
  const code = SPACE_CLIENT_DEVICE_CODES.find(([name]) => name === kind)?.[1];
  return code ? `${id}.${code}` : id;
}

export function sessionDeviceKind(id: string): SpaceDeviceKind | undefined {
  return SPACE_CLIENT_DEVICE_CODES.find(([, code]) =>
    id.endsWith(`.${code}`)
  )?.[0];
}
