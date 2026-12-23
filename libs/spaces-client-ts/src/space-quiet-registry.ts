import { createBoundedCache } from '@pkgs/cache-shared-ts/bounded-cache';

const QUIET_CLIENT_CAPACITY = 512;

const marks = new Map<string, (quiet: boolean) => void>();
const notedQuiet = createBoundedCache<string, true>(QUIET_CLIENT_CAPACITY);

export function setSpaceClientQuiet(clientId: string): void {
  notedQuiet.set(clientId, true);
}

export function clearSpaceClientQuiet(clientId: string): void {
  notedQuiet.delete(clientId);
}

export function spaceClientIsQuiet(clientId: string): boolean {
  return notedQuiet.has(clientId);
}

export function registerSpaceQuiet(
  clientId: string,
  mark: (quiet: boolean) => void
): () => void {
  marks.set(clientId, mark);
  return () => {
    if (marks.get(clientId) === mark) marks.delete(clientId);
  };
}

export function markSpaceQuiet(clientId: string, quiet: boolean): void {
  const mark = marks.get(clientId);
  if (mark !== undefined) mark(quiet);
}
