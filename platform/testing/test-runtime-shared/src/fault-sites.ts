import { assert } from '@platform/assert-shared/singleton';
import { canonicalJsonStringify, type JsonValue } from './json';

export const FAULT_PHASES = [
  'before-commit',
  'after-commit',
  'before-ack',
  'retry',
  'recovery',
] as const;
export type FaultPhase = (typeof FAULT_PHASES)[number];

export type FaultSite = {
  readonly phase?: FaultPhase;
  readonly args: readonly JsonValue[];
  readonly placement?: 'before' | 'after' | 'replace' | 'initial';
  readonly picks?: number;
  readonly fired?: boolean;
  readonly seededNetwork?: boolean;
};

export type FaultSites = Readonly<Record<string, readonly FaultSite[]>>;

type Placement = 'before' | 'after' | 'replace';
type Visit =
  | Placement
  | { readonly placement?: Placement; readonly phase?: FaultPhase | undefined };

export function createFaultRecorder() {
  const counts = new Map<string, number>();
  let observing: Map<string, Map<string, FaultSite>> | undefined;
  return {
    count(key: string) {
      if (observing === undefined) return undefined;
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    },
    active: () => observing !== undefined,
    watch(...actions: string[]) {
      const sites = new Map<string, Map<string, FaultSite>>();
      for (const action of actions) sites.set(action, new Map());
      counts.clear();
      observing = sites;
      return (): FaultSites => {
        observing = undefined;
        return Object.fromEntries(
          [...sites].map(([name, records]) => [name, [...records.values()]])
        );
      };
    },
    visit(
      action: string,
      args: readonly JsonValue[],
      fired: boolean,
      visit: Visit = 'before'
    ) {
      const records = observing?.get(action);
      if (records === undefined) return;
      const { placement = 'before', phase } =
        typeof visit === 'string' ? { placement: visit } : visit;
      const key = canonicalJsonStringify([placement, phase ?? null, ...args]);
      if (!records.has(key) || fired)
        records.set(key, { args, fired, placement, ...(phase && { phase }) });
    },
  };
}

export type FaultRecorder = ReturnType<typeof createFaultRecorder>;

export function createCrashArms<Event extends string>(
  visit: (nodeId: string, event: Event, fired: boolean) => void
) {
  const crashes = new Map<string, Set<Event>>();
  function cancelCrash(nodeId: string, event: Event): boolean {
    const set = crashes.get(nodeId);
    if (!set?.delete(event)) return false;
    if (set.size === 0) crashes.delete(nodeId);
    return true;
  }
  return {
    armCrash(nodeId: string, event: Event) {
      const set = crashes.get(nodeId) ?? new Set<Event>();
      set.add(event);
      crashes.set(nodeId, set);
    },
    clearCrashArms(nodeId?: string) {
      if (nodeId === undefined) crashes.clear();
      else crashes.delete(nodeId);
    },
    cancelCrash,
    takeCrash(nodeId: string, event: Event) {
      const fired = cancelCrash(nodeId, event);
      visit(nodeId, event, fired);
      return fired;
    },
    hasAnyArm: () => crashes.size > 0,
  };
}

type Choice = {
  readonly phase?: FaultPhase;
  readonly action: string;
  readonly args?: readonly JsonValue[] | ((at: number) => readonly JsonValue[]);
};

type Armed<T> = {
  readonly value: T;
  readonly choice: {
    readonly phase?: FaultPhase;
    readonly action: string;
    readonly args: readonly JsonValue[];
  };
  remaining: number;
  skip: number;
};

function argsAt({ args = [] }: Choice, at: number) {
  if (typeof args === 'function') return args(at);
  return at === 1 ? args : [...args, at];
}

export function createFaultSlot<T>(recorder: FaultRecorder) {
  let armed: Armed<T> | null = null;
  return {
    expect(value: T, choice: Choice, at = 1, times = 1) {
      assert.ok(Number.isSafeInteger(at) && at > 0, 'positive fault position');
      assert.ok(
        Number.isSafeInteger(times) && times > 0,
        'positive fault count'
      );
      armed = {
        value,
        choice: { ...choice, args: argsAt(choice, at) },
        remaining: times,
        skip: at - 1,
      };
    },
    pending: () => armed?.value ?? null,
    calm() {
      armed = null;
    },
    offer(key: string, choices: readonly Choice[]) {
      const position = recorder.count(key);
      if (position === undefined) return;
      for (const choice of choices)
        recorder.visit(choice.action, argsAt(choice, position), false, {
          phase: choice.phase,
        });
    },
    take(eligible = true) {
      if (!armed || !eligible) return null;
      if (armed.skip > 0) {
        armed.skip--;
        return null;
      }
      const { value, choice } = armed;
      if (--armed.remaining === 0) armed = null;
      return {
        value,
        fire: () =>
          recorder.visit(choice.action, choice.args, true, {
            phase: choice.phase,
          }),
      };
    },
  };
}
