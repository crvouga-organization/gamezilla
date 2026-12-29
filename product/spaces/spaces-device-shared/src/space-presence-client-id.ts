const AWAY_PREFIX = 'away:';
const LOBBY_PREFIX = 'lobby:';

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
    !clientId.startsWith(AWAY_PREFIX) && !clientId.startsWith(LOBBY_PREFIX)
  );
}

export function isPresentSpaceClient(clientId: string): boolean {
  return !clientId.startsWith(LOBBY_PREFIX);
}

const kinds = [
  'iphone',
  'ipad',
  'android',
  'edge',
  'firefox',
  'chrome',
  'safari',
] as const;
export type SpaceDeviceKind = (typeof kinds)[number];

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
  return kind ? `${id}.device-${kind}` : id;
}

export function sessionDeviceKind(id: string): SpaceDeviceKind | undefined {
  return kinds.find((kind) => id.endsWith(`.device-${kind}`));
}
