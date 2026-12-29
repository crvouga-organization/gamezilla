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
