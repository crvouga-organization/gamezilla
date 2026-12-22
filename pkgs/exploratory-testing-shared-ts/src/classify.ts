import type { ScenarioFailure } from '@pkgs/deterministic-scenario-shared-ts/failure';
import {
  isTestInfrastructureFrame,
  productFrame,
} from '@pkgs/deterministic-scenario-shared-ts/failure';
import type {
  InvariantSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type { Severity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import type { Confirmation } from './confirm';

export const FINDING_KINDS = [
  'unconfirmed',
  'product-bug',
  'simulator-bug',
  'invalid-invariant',
  'generator-bug',
  'infrastructure-bug',
  'fidelity-discrepancy',
  'unreproducible',
  'false-positive',
  'duplicate',
] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

export type Classification = {
  readonly finding: FindingKind;
  readonly reproduction: 'confirmed' | 'failed';
  readonly severity: Severity;
  readonly reasons: readonly string[];
};

export type ClassificationInput = {
  readonly target: ScenarioTarget;
  readonly failure: ScenarioFailure;
  readonly confirmation: Confirmation;
  readonly otherFidelity: 'reproduced' | 'different' | 'unsupported' | null;
};

type Judgement = Pick<Classification, 'finding' | 'reasons'>;

function judgeCrash({ target, failure }: ClassificationInput): Judgement {
  const frame = productFrame(failure.frames);
  const [top] = failure.frames;
  if (frame === null || (top !== undefined && isTestInfrastructureFrame(top)))
    return {
      finding: 'unconfirmed',
      reasons: [
        'The error was thrown by test code, so it does not yet say whether the product or the test infrastructure is wrong.',
      ],
    };
  if (!target.simulated)
    return {
      finding: 'product-bug',
      reasons: [
        `Product code threw at ${frame} for an input its contract allows, and no simulator was involved.`,
      ],
    };
  return {
    finding: 'unconfirmed',
    reasons: [
      `Product code threw at ${frame} inside a simulation; check that real infrastructure can produce the same conditions.`,
    ],
  };
}

function judgeInvariant(
  { target }: ClassificationInput,
  invariant: InvariantSpec | null
): Judgement {
  if (invariant?.trust === 'proven' && !target.simulated)
    return {
      finding: 'product-bug',
      reasons: [
        `${invariant.id} is a proven contract (${invariant.basis}) and the product code broke it directly, without a simulator.`,
      ],
    };
  return {
    finding: 'unconfirmed',
    reasons: [
      'A broken invariant shows a problem but not where it is: the product, the invariant, the reference model or the simulator can be wrong.',
    ],
  };
}

function judge(
  input: ClassificationInput,
  invariant: InvariantSpec | null
): Judgement {
  const { failure, confirmation, otherFidelity } = input;
  if (failure.kind === 'nondeterminism')
    return {
      finding: 'infrastructure-bug',
      reasons: ['The same recorded scenario ran in two different ways.'],
    };
  if (confirmation.reproduced === 0)
    return {
      finding: 'unreproducible',
      reasons: ['No replay of the recorded scenario showed the failure again.'],
    };
  if (confirmation.reproduced < confirmation.attempts)
    return {
      finding: 'infrastructure-bug',
      reasons: [
        `Only ${String(confirmation.reproduced)} of ${String(confirmation.attempts)} replays failed, so something is not deterministic.`,
      ],
    };
  if (failure.kind === 'generator')
    return {
      finding: 'generator-bug',
      reasons: ['The generator failed before the product was exercised.'],
    };
  if (otherFidelity === 'reproduced')
    return {
      finding: 'product-bug',
      reasons: ['The failure also happens at a higher fidelity.'],
    };
  return failure.kind === 'crash'
    ? judgeCrash(input)
    : judgeInvariant(input, invariant);
}

export function classify(input: ClassificationInput): Classification {
  const invariant =
    input.target.invariants.find(({ id }) => id === input.failure.invariant) ??
    null;
  const { finding, reasons } = judge(input, invariant);
  return {
    finding,
    reproduction: input.confirmation.reproduced > 0 ? 'confirmed' : 'failed',
    severity: invariant?.severity ?? 'medium',
    reasons:
      input.otherFidelity === 'different'
        ? [
            ...reasons,
            'A higher fidelity behaved differently, which alone proves neither a product nor a simulator defect.',
          ]
        : reasons,
  };
}
