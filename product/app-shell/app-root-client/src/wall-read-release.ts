// @io-wall-ok network timers
import {
  parsePublishedPage,
  parseRelease,
  type Release,
  type RunningBuild,
} from './release-signal';

const READ_TIMEOUT_MS = 8_000;

async function readPublished(url: string): Promise<Response | undefined> {
  const response = await globalThis.fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  return response.ok ? response : undefined;
}

export async function readRelease(
  origin: string
): Promise<Release | undefined> {
  const response = await readPublished(origin + '/release.json');
  const value: unknown = await response?.json();
  return parseRelease(value);
}

export async function readPublishedBuild(
  origin: string
): Promise<RunningBuild | undefined> {
  const response = await readPublished(origin + '/');
  const page = await response?.text();
  return page === undefined ? undefined : parsePublishedPage(page);
}
