import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { Held } from './scope-progress';
import type { PendingEntry } from './subscription-pending';

const MOST_OUTDATED_FIRST_ANSWERS = 3;

function hasWaitedLongEnough(entry: PendingEntry): boolean {
  return entry.outdatedFirstAnswers >= MOST_OUTDATED_FIRST_ANSWERS;
}

export function heldForAnswer(
  entry: PendingEntry,
  held: Held | undefined
): Held | undefined {
  return held?.checkpoint === null && hasWaitedLongEnough(entry)
    ? undefined
    : held;
}

export function askedFor(
  entry: PendingEntry,
  held: Held | undefined
): {
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows: boolean;
} {
  const heldWhenAsked = heldForAnswer(entry, held);
  return {
    heldWhenAsked,
    keepHeldRows: held !== undefined && heldWhenAsked === undefined,
  };
}

export function mustAskAgain(
  ctx: { readonly askAgain?: (scope: string) => void },
  entry: PendingEntry,
  outcome: 'applied' | 'stale',
  asked: { readonly heldWhenAsked?: Held | undefined }
): boolean {
  if (outcome === 'applied') {
    if (hasWaitedLongEnough(entry)) ctx.askAgain?.(entry.scope);
    entry.outdatedFirstAnswers = 0;
    return false;
  }
  ctx.askAgain?.(entry.scope);
  if (asked.heldWhenAsked?.checkpoint !== null) return false;
  entry.outdatedFirstAnswers += 1;
  return true;
}

export function markSweepFirst(entry: PendingEntry): void {
  if (entry.firstDone) return;
  entry.firstDone = true;
  entry.resolveFirst();
}

export function isHttpNetworkError(error: unknown): boolean {
  return (
    error instanceof HttpNetworkError ||
    (error instanceof Error && error.name === 'HttpNetworkError')
  );
}

export function markFirstOnNetworkError(
  active: readonly PendingEntry[],
  gens: Map<string, number>,
  ctx: { readonly isRunning: () => boolean }
): void {
  for (const entry of active) {
    if (entry.spec.settleOnNetworkError !== true) continue;
    if (gens.get(entry.scope) !== entry.generation) continue;
    if (!ctx.isRunning() || entry.stopped) continue;
    markSweepFirst(entry);
  }
}

export function waitForFirstAnswers(
  entries: ReadonlyMap<string, PendingEntry>,
  scopes?: readonly string[]
): Promise<void> {
  const waits: Promise<void>[] = [];
  for (const key of scopes === undefined ? entries.keys() : new Set(scopes)) {
    const entry = entries.get(key);
    if (entry) waits.push(entry.firstSync);
  }
  return Promise.all(waits).then(() => undefined);
}
