// @io-wall-ok network timers
import { parseRelease, type Release } from './release-signal';

const READ_TIMEOUT_MS = 8_000;

export async function readRelease(
  origin: string
): Promise<Release | undefined> {
  const response = await globalThis.fetch(origin + '/release.json', {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!response.ok) return undefined;
  const value: unknown = await response.json();
  return parseRelease(value);
}
