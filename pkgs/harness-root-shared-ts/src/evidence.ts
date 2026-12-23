import type { Transition } from './checkpoint';
import type { DecisionLog } from './decisions';
import type { Step } from './recording';
import type { Run, RunInternal } from './run-types';
import type { TraceRecord } from './trace';

export type RunEvidence = {
  readonly args: unknown;
  readonly steps: readonly Step[];
  readonly transitions: readonly Transition[];
  readonly checks: Readonly<Record<string, number>>;
  readonly decisions: DecisionLog;
  readonly trace: readonly TraceRecord[];
  readonly nowMs: number;
  readonly starvedAdvances: number;
};

const evidence = new WeakMap<object, () => RunEvidence>();

export function recordRunEvidence<S>(
  run: Run<S>,
  internal: RunInternal<S>
): void {
  const { session } = internal;
  const decided = (): DecisionLog => {
    const { schedule, network, sent } = session.decisions();
    return {
      schedule: schedule.slice(),
      network: network.slice(),
      sent: sent.slice(),
    };
  };
  evidence.set(run, () => ({
    args: internal.args,
    steps: internal.steps.slice(),
    transitions: internal.transitions.slice(),
    checks: Object.fromEntries(
      internal.monitors.map((monitor) => [
        monitor.property.name,
        monitor.checks,
      ])
    ),
    decisions: decided(),
    trace: session.trace?.records() ?? [],
    nowMs: session.ports.clock.now(),
    starvedAdvances: session.scheduler.starvedAdvances(),
  }));
}

export function runEvidence<S>(run: Run<S>): RunEvidence {
  const read = evidence.get(run);
  if (read === undefined)
    throw new Error('runEvidence: this run was not opened by a system');
  return read();
}
