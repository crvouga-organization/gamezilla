import type { ScenarioFailure } from '@platform/deterministic-scenario-shared/failure';
import { describeFailure } from '@platform/deterministic-scenario-shared/failure';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import type {
  ExecutionLimits,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { familyOf } from '@platform/deterministic-scenario-shared/target';
import { classify } from './classify';
import type { Confirmation } from './confirm';
import { confirm } from './confirm';
import type { Discovery, ExploratoryFinding } from './exploratory-finding';
import { invariantOf } from './exploratory-finding';
import { minimize } from './minimize';

export type InvestigationBudget = {
  readonly now: () => number;
  readonly stopRequested?: () => boolean;
  readonly limits: ExecutionLimits | null;
  readonly minimizeMs: number;
  readonly maxReplays: number;
  readonly confirmations: number;
};

export function timeIsUp(
  { now, stopRequested }: InvestigationBudget,
  deadlineMs: number
): boolean {
  return stopRequested?.() === true || now() >= deadlineMs;
}

export async function investigate(args: {
  readonly target: ScenarioTarget;
  readonly discovery: Discovery;
  readonly original: ScenarioOutcome;
  readonly smallest: ScenarioOutcome;
  readonly budget: InvestigationBudget;
}): Promise<ExploratoryFinding> {
  const { target, budget, original } = args;
  const { failure } = original;
  if (failure === null) throw new Error('investigate needs a failing outcome');
  const replays = {
    target,
    fingerprint: failure.fingerprint,
    attempts: budget.confirmations,
    limits: budget.limits,
  };
  const first = await confirm({
    ...replays,
    original,
    scenario: original.scenario,
  });
  const reproducible = first.reproduced > 0;
  const deadlineMs = budget.now() + budget.minimizeMs;
  const reduced = reproducible
    ? await minimize({
        target,
        outcome: args.smallest,
        maxReplays: budget.maxReplays,
        expired: () => timeIsUp(budget, deadlineMs),
        limits: budget.limits,
      })
    : { outcome: original, replays: 0, exhausted: false };
  const confirmation: Confirmation = reproducible
    ? await confirm({
        ...replays,
        original: reduced.outcome,
        scenario: reduced.outcome.scenario,
      })
    : first;
  return {
    target,
    invariant: invariantOf(target, failure),
    failure: reduced.outcome.failure ?? failure,
    discovery: args.discovery,
    original,
    minimized: reduced.outcome,
    minimization: { replays: reduced.replays, exhausted: reduced.exhausted },
    confirmation,
    classification: classify({
      target,
      failure,
      confirmation,
    }),
  };
}

export async function auditDeterminism(args: {
  readonly target: ScenarioTarget;
  readonly outcome: ScenarioOutcome;
  readonly discovery: Discovery;
  readonly budget: InvestigationBudget;
}): Promise<ExploratoryFinding | null> {
  const { target, outcome, budget } = args;
  const confirmation = await confirm({
    target,
    scenario: outcome.scenario,
    original: outcome,
    fingerprint: outcome.failure?.fingerprint ?? null,
    attempts: 2,
    limits: budget.limits,
  });
  if (confirmation.identical && confirmation.reproduced === 2) return null;
  const where = confirmation.divergence ?? 'the verdict';
  const failure: ScenarioFailure = describeFailure({
    family: familyOf(target.id),
    kind: 'nondeterminism',
    invariant: null,
    error: new Error(`replays of one recorded scenario differ at ${where}`),
    site: { phase: 'steps', step: 0, action: null, virtualMs: 0 },
  });
  return {
    target,
    invariant: null,
    failure,
    discovery: args.discovery,
    original: outcome,
    minimized: outcome,
    minimization: { replays: 0, exhausted: false },
    confirmation,
    classification: classify({
      target,
      failure,
      confirmation,
    }),
  };
}
