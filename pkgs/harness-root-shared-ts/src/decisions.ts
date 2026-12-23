import { assert } from '@pkgs/assert-root-shared-ts/singleton';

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

export type DecisionLog = {
  readonly schedule: readonly ScheduleDecision[];
  readonly network: readonly NetworkPick[];
  readonly sent: readonly string[];
};

export type Decisions = {
  readonly pickTask: (
    scopes: readonly string[],
    seeded: () => number
  ) => number;
  readonly deliver: (
    link: string,
    usual: readonly number[],
    seeded: () => NetworkDecision
  ) => NetworkDecision;
  readonly log: () => DecisionLog;
};

export const NO_DECISIONS: DecisionLog = {
  schedule: [],
  network: [],
  sent: [],
};

function sameDeliveries(
  left: readonly number[],
  right: readonly number[]
): boolean {
  return (
    left.length === right.length && left.every((ms, at) => ms === right[at])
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

function pinnedNetwork(
  plan: DecisionPlan
): ReadonlyMap<string, NetworkDecision> {
  const picks = plan.network?.picks ?? [];
  for (const pick of picks) {
    assert.nonNegativeInteger(pick.nth, 'a network pick counts on one link');
    for (const ms of pick.deliveries)
      assert.nonNegative(ms, 'a message is never delivered before it is sent');
  }
  return new Map(
    picks.map(({ link, nth, ...decision }) => [
      messageName(link, nth),
      decision,
    ])
  );
}

export function createDecisions(plan: DecisionPlan = {}): Decisions {
  const tasks = pinnedSchedule(plan);
  const messages = pinnedNetwork(plan);
  const schedule: ScheduleDecision[] = [];
  const network: NetworkPick[] = [];
  const sent: string[] = [];
  const counts = new Map<string, number>();
  return {
    pickTask(scopes, seeded) {
      assert.positive(scopes.length, 'a choice needs at least one task');
      const at = schedule.length;
      const usual = plan.schedule?.rest === 'first' ? 0 : seeded();
      const index = Math.min(tasks.get(at) ?? usual, scopes.length - 1);
      schedule.push({ at, index, size: scopes.length, scopes });
      return index;
    },
    deliver(link, usual, seeded) {
      const nth = counts.get(link) ?? 0;
      counts.set(link, nth + 1);
      sent.push(link);
      const seededOrUsual =
        plan.network?.rest === 'reliable' ? { deliveries: usual } : seeded();
      const decision = messages.get(messageName(link, nth)) ?? seededOrUsual;
      if (
        decision.partition !== undefined ||
        !sameDeliveries(decision.deliveries, usual)
      )
        network.push({ link, nth, ...decision });
      return decision;
    },
    log: () => ({ schedule, network, sent }),
  };
}
