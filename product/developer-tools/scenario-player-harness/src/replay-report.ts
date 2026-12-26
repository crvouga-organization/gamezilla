import {
  doubtAbout,
  missingAt,
  unseenAt,
} from '@platform/deterministic-scenario-shared/fidelity-gaps';
import type {
  ScenarioOutcome,
  TimelineEntry,
} from '@platform/deterministic-scenario-shared/outcome';
import {
  IncompatibleReplay,
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import type { LimitsAt } from './player-limits';
import type {
  Replayed,
  ReplayVerdict,
  RequestedReplay,
} from './replay-request';

type Verdict = { readonly verdict: ReplayVerdict; readonly detail: string };

function unsupportedReason(
  outcome: ScenarioOutcome,
  invariant: string | null
): string | null {
  const { unsupported } = outcome;
  if (unsupported === undefined) return null;
  if (invariant !== null) {
    const reason = unsupported[invariant];
    return reason === undefined ? null : `${invariant}: ${reason}`;
  }
  return Object.entries(unsupported)
    .map(([id, reason]) => `${id}: ${reason}`)
    .join(', ');
}

function judge(
  target: ScenarioTarget,
  outcome: ScenarioOutcome,
  recorded: string | null,
  invariant: string | null
): Verdict {
  const { failure } = outcome;
  if (failure === null) {
    const gap = unsupportedReason(outcome, invariant);
    return gap === null
      ? { verdict: 'passes', detail: 'every invariant held' }
      : { verdict: 'unsupported', detail: gap };
  }
  const detail = `${failure.invariant ?? failure.kind}: ${failure.message}`;
  if (failure.fingerprint === recorded)
    return { verdict: 'fails-as-recorded', detail };
  const doubt = doubtAbout(target, outcome);
  if (doubt !== null) return { verdict: 'inconclusive', detail: doubt };
  if (failure.kind === 'generator') return { verdict: 'incompatible', detail };
  return recorded === null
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

async function alsoWarm(
  play: () => Promise<ScenarioOutcome>
): Promise<ScenarioOutcome> {
  const withColdStart = await play();
  return withColdStart.failure === null ? play() : withColdStart;
}

export async function replayed(
  { key, replay, fidelity, invariant = null }: RequestedReplay,
  targets: readonly ScenarioTarget[],
  limitsAt: LimitsAt
): Promise<Replayed> {
  try {
    const { scenario, fingerprint } = readReplay(replay);
    const target = targets.find(({ id }) => id === scenario.target);
    if (target === undefined)
      throw new IncompatibleReplay(`no target is named ${scenario.target}`);
    const at = fidelity ?? scenario.fidelity;
    const missing = missingAt(target, scenario, at);
    if (missing.length > 0)
      return notPlayed(key, {
        verdict: 'unsupported',
        detail: missing.join('; '),
      });
    const unseen = unseenAt(target, invariant, at);
    if (unseen !== null)
      return notPlayed(key, { verdict: 'unsupported', detail: unseen });
    const play = (): Promise<ScenarioOutcome> =>
      replayScenario(
        target,
        at === scenario.fidelity
          ? scenario
          : { ...scenario, fidelity: at, decisions: null },
        limitsAt(at)
      );
    const outcome = at === 'in-process' ? await alsoWarm(play) : await play();
    const verdict = judge(target, outcome, fingerprint, invariant);
    return {
      key,
      ...verdict,
      text: outcomeText(outcome, verdict),
      outcome: {
        scenario: outcome.scenario,
        failure: outcome.failure,
        commands: outcome.commands,
        ...(outcome.unsupported === undefined
          ? {}
          : { unsupported: outcome.unsupported }),
      },
    };
  } catch (error) {
    if (!(error instanceof IncompatibleReplay)) throw error;
    return notPlayed(key, { verdict: 'incompatible', detail: error.message });
  }
}
