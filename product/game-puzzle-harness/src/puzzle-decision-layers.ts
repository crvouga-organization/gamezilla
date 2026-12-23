import { useDecision } from '@product/permissions-client/use-can';
import { clientGatingLayer } from '@product/permissions-harness/client';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import {
  CASE_NOW_MS,
  capabilityOf,
  factsOf,
  identityFor,
  personOf,
} from '@product/permissions-shared/people';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';
import { tableAnswer } from '@product/permissions-shared/reasons';
import { resolveResourceRoles } from '@product/permissions-shared/resource-roles';
import { serverEnforcementLayer } from '@product/permissions-shared/server';
import type { DecisionLayer } from '@platform/dmn-shared/registry';
import { decide } from '@platform/permissions-shared/decision';
import { policyAt } from '@platform/permissions-shared/policy';
import { resolveSubject } from '@platform/permissions-shared/resolve';
import { puzzleDecisionOperation } from './puzzle-decision-operations';
import {
  PUZZLE_DECISION_TABLES,
  puzzleDecisionScope,
  seedPuzzleDecision,
} from './puzzle-decision-world';

const REASONS = { not_granted: 'belongs to someone else' } as const;

export function puzzleContentDecisionLayers(): Readonly<
  Record<string, DecisionLayer>
> {
  return {
    'application decision': {
      observes: ['answer', 'reason'],
      decide(input) {
        const policy = policyAt(DEFAULT_PERMISSION_POLICY, CASE_NOW_MS);
        const actorId = identityFor(personOf(input)).actorId;
        const subject = resolveSubject(
          policy,
          factsOf(input, CASE_NOW_MS),
          resolveResourceRoles(actorId, puzzleDecisionScope(input))
        );
        return tableAnswer(
          decide(policy, subject, grantKeyOf(capabilityOf(input))),
          REASONS
        );
      },
    },
    'server enforcement': serverEnforcementLayer({
      tables: PUZZLE_DECISION_TABLES,
      seed: seedPuzzleDecision,
      operationFor: puzzleDecisionOperation,
      reasons: REASONS,
    }),
    'client gating': clientGatingLayer({
      tables: PUZZLE_DECISION_TABLES,
      observes: ['answer', 'reason'],
      probe(input) {
        const decision = useDecision(grantKeyOf(capabilityOf(input)), () =>
          puzzleDecisionScope(input)
        );
        return () => tableAnswer(decision(), REASONS);
      },
    }),
  };
}
