export const MULTIPLAYER_SPEEDS = [
  'bullet',
  'blitz',
  'rapid',
  'classical',
  'daily',
] as const;

export type ClockSpeed = (typeof MULTIPLAYER_SPEEDS)[number];

export const MONITOR_POOL_PREFIX = 'monitor:';
export const MONITOR_SIGNATURE_PATTERN = `["${MONITOR_POOL_PREFIX}%`;
