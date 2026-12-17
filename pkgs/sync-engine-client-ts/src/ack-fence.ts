import type { SweepEntry } from './subscription-runtime-sweep';

type AckFenceDeps = {
  readonly entries: ReadonlyMap<string, SweepEntry>;
  readonly inFlightScopes: () => readonly string[];
  readonly scopeTables: (scope: string) => readonly string[] | null;
  readonly enqueue: (scopes: readonly string[]) => void;
};

export function createAckFence(deps: AckFenceDeps) {
  const readBeforeAck = new Set<string>();
  const holdsAny = (
    scope: string,
    written: ReadonlySet<string> | null
  ): boolean => {
    if (written === null) return true;
    const tables = deps.scopeTables(scope);
    return tables === null || tables.some((table) => written.has(table));
  };
  return {
    sweepStarted: (): void => readBeforeAck.clear(),
    acknowledged(written: ReadonlySet<string> | null): void {
      const inFlight = deps.inFlightScopes();
      const needRefetch = inFlight.filter((scope) => holdsAny(scope, written));
      for (const entry of deps.entries.values()) {
        if (inFlight.includes(entry.scope) && !holdsAny(entry.scope, written)) {
          readBeforeAck.add(entry.scope);
          continue;
        }
        entry.generation += 1;
        if (!entry.firstDone && !entry.stopped && entry.refs > 0)
          needRefetch.push(entry.scope);
      }
      if (needRefetch.length > 0) deps.enqueue(needRefetch);
    },
    rereadIfReadBeforeAck(scope: string): boolean {
      if (!readBeforeAck.has(scope)) return false;
      deps.enqueue([scope]);
      return true;
    },
  };
}
