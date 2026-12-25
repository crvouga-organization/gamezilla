import type { ScenarioFailure } from '@platform/deterministic-scenario-shared/failure';
import type { ScenarioResult } from '@platform/deterministic-scenario-shared/fidelity-gaps';
import {
  doubtAbout,
  missingAt,
  unseenAt,
} from '@platform/deterministic-scenario-shared/fidelity-gaps';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { Judgement } from './classify';
import type { ExploratoryFinding } from './exploratory-finding';
import { invariantOf } from './exploratory-finding';

export const COMPARISON_VERDICTS = [
  'agrees',
  'reproduced',
  'differs',
  'unsupported',
  'inconclusive',
] as const;
export type ComparisonVerdict = (typeof COMPARISON_VERDICTS)[number];

type Judged = { readonly verdict: ComparisonVerdict; readonly reason: string };

export type FidelityComparison = Judged & {
  readonly attempts: number;
  readonly reproduced: number;
  readonly judgement: Judgement | null;
  readonly finding: ExploratoryFinding | null;
};

export type ComparisonRequest = {
  readonly target: ScenarioTarget;
  readonly simulated: ScenarioResult;
  readonly fidelity: Fidelity;
  readonly limits: ExecutionLimits | null;
};

function ending({ failure }: ScenarioResult): string {
  return failure === null
    ? 'every invariant held'
    : `${failure.invariant ?? failure.kind} broke (${failure.message})`;
}

function isSame(
  left: ScenarioFailure | null,
  right: ScenarioFailure | null
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.fingerprint === right.fingerprint ||
    (left.invariant !== null && left.invariant === right.invariant)
  );
}

function needsChosenOrder({ decisions }: Scenario): boolean {
  return (
    (decisions?.schedule?.picks.length ?? 0) > 0 ||
    (decisions?.network?.picks.length ?? 0) > 0
  );
}

function judge(
  target: ScenarioTarget,
  simulated: ScenarioResult,
  closer: ScenarioResult
): Judged {
  const invariant = simulated.failure?.invariant;
  if (invariant != null && closer.unsupported?.[invariant] !== undefined)
    return {
      verdict: 'unsupported',
      reason: `${invariant}: ${closer.unsupported[invariant]}`,
    };
  const same = isSame(simulated.failure, closer.failure);
  if (same && closer.failure !== null)
    return { verdict: 'reproduced', reason: `${ending(closer)} there too` };
  const doubt = doubtAbout(target, closer);
  if (doubt !== null) return { verdict: 'inconclusive', reason: doubt };
  const lost = closer.commands.skipped - simulated.commands.skipped;
  if (lost > 0)
    return {
      verdict: 'inconclusive',
      reason: `${String(lost)} recorded commands could not be performed there, so it took another course`,
    };
  if (same)
    return { verdict: 'agrees', reason: 'every invariant held in both' };
  if (closer.failure === null && needsChosenOrder(simulated.scenario))
    return {
      verdict: 'inconclusive',
      reason:
        'the failure needs a chosen order of events, which a real run does not repeat',
    };
  return {
    verdict: 'differs',
    reason: `simulated, ${ending(simulated)}; at ${closer.scenario.fidelity}, ${ending(closer)}`,
  };
}

function whyNotPlayed({
  target,
  simulated: { scenario, failure },
  fidelity,
}: ComparisonRequest): Judged | null {
  if (
    failure !== null &&
    failure.kind !== 'invariant' &&
    failure.kind !== 'crash'
  )
    return {
      verdict: 'inconclusive',
      reason: `the simulated run did not get far enough to be compared: ${failure.message}`,
    };
  const unseen = unseenAt(target, failure?.invariant ?? null, fidelity);
  const gaps = [
    ...missingAt(target, scenario, fidelity),
    ...(unseen === null ? [] : [unseen]),
  ];
  return gaps.length === 0
    ? null
    : { verdict: 'unsupported', reason: gaps.join('; ') };
}

function judgementOn(
  { target, simulated: { failure }, fidelity }: ComparisonRequest,
  { verdict, reason }: Judged
): Judgement | null {
  if (failure === null) return null;
  if (verdict === 'differs')
    return {
      finding: 'fidelity-discrepancy',
      reasons: [
        `${reason}. That alone proves neither a product nor a simulator defect.`,
      ],
    };
  if (verdict !== 'reproduced') return null;
  return invariantOf(target, failure)?.trust === 'proven'
    ? {
        finding: 'product-bug',
        reasons: [
          `${String(failure.invariant)} is a proven contract and also breaks at ${fidelity}, where nothing is simulated.`,
        ],
      }
    : {
        finding: 'unconfirmed',
        reasons: [
          `It also fails at ${fidelity}, so the simulation is not the cause. The product, the invariant or the reference model can still be wrong.`,
        ],
      };
}

function discrepancy(
  target: ScenarioTarget,
  closer: ScenarioOutcome,
  { reason }: Judged
): ExploratoryFinding | null {
  const { failure, scenario } = closer;
  if (failure === null) return null;
  const invariant = invariantOf(target, failure);
  return {
    target,
    invariant,
    failure,
    discovery: {
      strategy: 'cross-fidelity',
      seed: scenario.seed,
      replayPath: null,
      shrinks: 0,
    },
    original: closer,
    minimized: closer,
    minimization: { replays: 0, exhausted: false },
    confirmation: {
      attempts: 2,
      reproduced: 2,
      identical: false,
      divergence: null,
    },
    classification: {
      finding: 'fidelity-discrepancy',
      reproduction: 'confirmed',
      severity: invariant?.severity ?? 'medium',
      reasons: [
        `${reason}. That alone proves neither a product nor a simulator defect.`,
      ],
    },
  };
}

export async function compareFidelities(
  request: ComparisonRequest
): Promise<FidelityComparison> {
  const { target, simulated, fidelity, limits } = request;
  const { scenario, failure } = simulated;
  const compared = (
    judged: Judged,
    attempts: number,
    finding: ExploratoryFinding | null = null
  ): FidelityComparison => ({
    ...judged,
    attempts,
    reproduced: judged.verdict === 'reproduced' ? 1 : 0,
    judgement: judgementOn(request, judged),
    finding,
  });
  const obstacle = whyNotPlayed(request);
  if (obstacle !== null) return compared(obstacle, 0);
  const play = (): Promise<ScenarioOutcome> =>
    replayScenario(target, { ...scenario, fidelity, decisions: null }, limits);
  const first = await play();
  const once = judge(target, simulated, first);
  if (once.verdict !== 'differs') return compared(once, 1);
  const second = await play();
  const twice = judge(target, simulated, second);
  if (twice.verdict === 'reproduced') return compared(twice, 2);
  if (twice.verdict !== 'differs' || !isSame(first.failure, second.failure))
    return compared(
      {
        verdict: 'inconclusive',
        reason: `two runs there ended differently: first ${ending(first)}, then ${ending(second)}`,
      },
      2
    );
  return compared(
    twice,
    2,
    failure === null ? discrepancy(target, second, twice) : null
  );
}
