import { assert } from '@platform/assert-shared/singleton';

export type SchedulePick = { readonly at: number; readonly index: number };

export type NetworkDecision = {
  readonly deliveries: readonly number[];
  readonly partition?: 'cut' | 'healed';
};

export type NetworkPick = NetworkDecision & {
  readonly link: string;
  readonly nth: number;
};

export type DecisionPlan = {
  readonly schedule?: {
    readonly rest: 'seeded' | 'first';
    readonly picks: readonly SchedulePick[];
  };
  readonly network?: {
    readonly rest: 'seeded' | 'reliable';
    readonly picks: readonly NetworkPick[];
  };
};

export type ScheduleDecision = SchedulePick & {
  readonly size: number;
  readonly scopes: readonly string[];
};

export function commutes(decision: ScheduleDecision, index: number): boolean {
  const moved = decision.scopes[index] ?? '';
  if (moved === '') return false;
  return decision.scopes
    .slice(0, index)
    .every((scope) => scope !== '' && scope !== moved);
}

type SendSite = {
  readonly link: string;
  readonly nth: number;
  readonly decision: NetworkDecision;
  readonly nextChoice: number;
  readonly latencyMs: number | null;
};

export type DecisionLog = {
  readonly schedule: readonly ScheduleDecision[];
  readonly network: readonly NetworkPick[];
  readonly sent: readonly SendSite[];
};

export type Decisions = {
  readonly resumeSampling: () => void;
  readonly withSeededNetwork: <T>(body: () => Promise<T>) => Promise<T>;
  readonly startRecovery: () => void;
  readonly pickTask: (
    scopes: readonly string[],
    seeded: () => number
  ) => number;
  readonly deliver: (
    link: string,
    usual: readonly number[],
    seeded: () => NetworkDecision,
    canStillHappen: (pinned: NetworkDecision) => boolean
  ) => NetworkDecision;
  readonly log: () => DecisionLog;
};

export const NO_DECISIONS: DecisionLog = {
  schedule: [],
  network: [],
  sent: [],
};

function isUsual(
  { deliveries, partition }: NetworkDecision,
  usual: readonly number[]
): boolean {
  return (
    partition === undefined &&
    deliveries.length === usual.length &&
    deliveries.every((ms, at) => ms === usual[at])
  );
}

function pinnedSchedule(plan: DecisionPlan): ReadonlyMap<number, number> {
  const picks = plan.schedule?.picks ?? [];
  for (const pick of picks) {
    assert.nonNegativeInteger(pick.at, 'a schedule pick names a choice');
    assert.nonNegativeInteger(pick.index, 'a schedule pick names a task');
  }
  return new Map(picks.map((pick) => [pick.at, pick.index]));
}

function messageName(link: string, nth: number): string {
  return `${link}#${String(nth)}`;
}

function pinnedNetwork(plan: DecisionPlan) {
  const picks = plan.network?.picks ?? [];
  for (const pick of picks) {
    assert.nonNegativeInteger(pick.nth, 'a network pick counts on one link');
    for (const ms of pick.deliveries)
      assert.nonNegative(ms, 'a message is never delivered before it is sent');
  }
  const pinned = new Map<string, NetworkDecision>(
    picks.map(({ link, nth, ...decision }) => [
      messageName(link, nth),
      decision,
    ])
  );
  let recovering = false;
  return {
    startRecovery() {
      recovering = true;
    },
    find(
      link: string,
      nth: number,
      canStillHappen: (pinned: NetworkDecision) => boolean
    ): NetworkDecision | undefined {
      const decision = pinned.get(messageName(link, nth));
      if (decision === undefined || !recovering) return decision;
      return canStillHappen(decision) ? decision : undefined;
    },
  };
}

export function createDecisions(plan: DecisionPlan = {}): Decisions {
  const tasks = pinnedSchedule(plan);
  const messages = pinnedNetwork(plan);
  const schedule: ScheduleDecision[] = [];
  const network: NetworkPick[] = [];
  const sent: SendSite[] = [];
  const counts = new Map<string, number>();
  let sampling = false;
  let replaying = true;
  return {
    resumeSampling() {
      replaying = false;
    },
    async withSeededNetwork(body) {
      const previous = sampling;
      sampling = true;
      try {
        return await body();
      } finally {
        sampling = previous;
      }
    },
    startRecovery: messages.startRecovery,
    pickTask(scopes, seeded) {
      assert.positive(scopes.length, 'a choice needs at least one task');
      const at = schedule.length;
      const usual = replaying && plan.schedule?.rest === 'first' ? 0 : seeded();
      const pinned = replaying ? tasks.get(at) : undefined;
      const index = Math.min(pinned ?? usual, scopes.length - 1);
      schedule.push({ at, index, size: scopes.length, scopes });
      return index;
    },
    deliver(link, usual, seeded, canStillHappen) {
      const nth = counts.get(link) ?? 0;
      counts.set(link, nth + 1);
      const nextChoice = schedule.length;
      const sample = sampling || !replaying;
      const seededOrUsual =
        !sample && plan.network?.rest === 'reliable'
          ? { deliveries: usual }
          : seeded();
      const decision = sample
        ? seededOrUsual
        : (messages.find(link, nth, canStillHappen) ?? seededOrUsual);
      sent.push({
        link,
        nth,
        nextChoice,
        latencyMs: usual[0] ?? null,
        decision,
      });
      if (!isUsual(decision, usual)) network.push({ link, nth, ...decision });
      return decision;
    },
    log: () => ({ schedule, network, sent }),
  };
}
