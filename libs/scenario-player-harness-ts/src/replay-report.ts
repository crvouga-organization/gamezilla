import type {
  ScenarioOutcome,
  TimelineEntry,
} from '@pkgs/deterministic-scenario-shared-ts/outcome';
import {
  IncompatibleReplay,
  readReplay,
  replayScenario,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type {
  Replayed,
  ReplayVerdict,
  RequestedReplay,
} from './replay-request';

type Verdict = { readonly verdict: ReplayVerdict; readonly detail: string };

function judge({ failure }: ScenarioOutcome, recorded: string | null): Verdict {
  if (failure === null)
    return { verdict: 'passes', detail: 'every invariant held' };
  const detail = `${failure.invariant ?? failure.kind}: ${failure.message}`;
  if (failure.kind === 'generator') return { verdict: 'incompatible', detail };
  return recorded === null || failure.fingerprint === recorded
    ? { verdict: 'fails-as-recorded', detail }
    : { verdict: 'fails-differently', detail };
}

function stepLine({
  step,
  action,
  args,
  fromMs,
  toMs,
  changed,
}: TimelineEntry): string {
  const shown = args.map((arg) => JSON.stringify(arg)).join(', ');
  const effect = changed.length === 0 ? '' : `  changed ${changed.join(', ')}`;
  return `${String(step).padStart(3)}  ${String(fromMs).padStart(7)} ms  ${action}(${shown})  took ${String(toMs - fromMs)} ms${effect}`;
}

function outcomeText(
  { timeline, failure }: ScenarioOutcome,
  { verdict, detail }: Verdict
): string {
  const where =
    failure === null
      ? []
      : [
          `failed during ${failure.phase}${failure.action === null ? '' : ` at ${failure.action}`}, fingerprint ${failure.fingerprint}`,
          ...failure.frames.map((frame) => `     ${frame}`),
        ];
  return [...timeline.map(stepLine), ...where, `${verdict}: ${detail}`].join(
    '\n'
  );
}

function notPlayed(key: string, verdict: Verdict): Replayed {
  return {
    key,
    ...verdict,
    text: `${verdict.verdict}: ${verdict.detail}`,
    outcome: null,
  };
}

export async function replayed(
  { key, replay, fidelity }: RequestedReplay,
  targets: readonly ScenarioTarget[],
  limits: ExecutionLimits | null
): Promise<Replayed> {
  try {
    const { scenario, fingerprint } = readReplay(replay);
    const target = targets.find(({ id }) => id === scenario.target);
    if (target === undefined)
      throw new IncompatibleReplay(`no target is named ${scenario.target}`);
    const at = fidelity ?? scenario.fidelity;
    if (!target.fidelities.includes(at))
      return notPlayed(key, {
        verdict: 'unsupported',
        detail: `${target.id} does not run ${at}; it runs ${target.fidelities.join(', ')}`,
      });
    const outcome = await replayScenario(
      target,
      at === scenario.fidelity
        ? scenario
        : { ...scenario, fidelity: at, decisions: null },
      limits
    );
    const verdict = judge(outcome, fingerprint);
    return {
      key,
      ...verdict,
      text: outcomeText(outcome, verdict),
      outcome: {
        scenario: outcome.scenario,
        failure: outcome.failure,
        commands: outcome.commands,
      },
    };
  } catch (error) {
    if (!(error instanceof IncompatibleReplay)) throw error;
    return notPlayed(key, { verdict: 'incompatible', detail: error.message });
  }
}
