import { zoneOffsetMs } from '@platform/policy-shared/quota-window';

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;
const WAKE = 8 * 60;
const SLEEP = 22 * 60;

type Window = { readonly deferUntil?: number; readonly keepForMs: number };

export function pushWindow(
  zone: string | null,
  now: number,
  ttl: number
): Window {
  if (!zone) return { keepForMs: ttl };
  let offset: number;
  try {
    offset = zoneOffsetMs(now, zone);
  } catch {
    return { keepForMs: 0 };
  }
  const minute = Math.floor((now + offset) / MINUTE_MS) % DAY_MINUTES;
  const quiet = minute < WAKE || minute >= SLEEP;
  const target = quiet ? WAKE : SLEEP;
  const wait = (target - minute + DAY_MINUTES) % DAY_MINUTES;
  const estimated = (Math.floor(now / MINUTE_MS) + wait) * MINUTE_MS;
  const edge = estimated + offset - zoneOffsetMs(estimated, zone);
  return quiet
    ? { deferUntil: edge, keepForMs: 0 }
    : { keepForMs: Math.min(ttl, edge - now) };
}
