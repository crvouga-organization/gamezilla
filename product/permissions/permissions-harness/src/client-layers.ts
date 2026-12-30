import type { TableDef } from '@platform/db-schema-shared/define-table';
import type { DecisionLayer } from '@platform/dmn-shared/registry';
import { useDecision } from '@product/permissions-client/use-can';
import { usePermissions } from '@product/permissions-client/use-permissions';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import {
  type CaseInput,
  capabilityOf,
  identityFor,
  personOf,
} from '@product/permissions-shared/people';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import {
  insertStarted,
  startedEntries,
} from '@product/permissions-shared/puzzle-ledger';
import {
  ACCESS_REASONS,
  DAILY_PUZZLE_LIMIT_REASONS,
  tableAnswer,
} from '@product/permissions-shared/reasons';
import type { AppPolicy } from '@product/permissions-shared/world';
import { clientGatingLayer } from './client';

type ClientOptions = {
  readonly tables: readonly TableDef[];
  readonly policy?: AppPolicy;
};

export function accessClientLayer(
  options: ClientOptions,
  scopeOf?: (input: CaseInput) => AccessScope
): DecisionLayer {
  return clientGatingLayer({
    ...options,
    observes: ['answer', 'reason'],
    probe: (input) => {
      const decision = useDecision(grantKeyOf(capabilityOf(input)), () =>
        scopeOf?.(input)
      );
      return () => tableAnswer(decision(), ACCESS_REASONS);
    },
  });
}

export function dailyPuzzleLimitClientLayer(
  options: ClientOptions
): DecisionLayer {
  return clientGatingLayer({
    ...options,
    observes: ['answer', 'reason'],
    seed: (c) =>
      insertStarted(c.db, {
        ownerId: identityFor(personOf(c.input)).actorId,
        entries: startedEntries(c.input, c.nowMs),
      }),
    probe: () => {
      const permissions = usePermissions();
      return () =>
        tableAnswer(
          permissions.can(ACTION.puzzleRatedSolve),
          DAILY_PUZZLE_LIMIT_REASONS
        );
    },
  });
}
