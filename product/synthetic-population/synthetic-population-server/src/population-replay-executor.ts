import {
  POPULATION_OPERATION_REJECTIONS,
  replaySyntheticUser,
} from '@product/synthetic-population-shared/population-operations';
import {
  POPULATION_REPLAY_DECISIONS_SHOWN,
  type ReplayedDecision,
} from '@product/synthetic-population-shared/population-views';
import { wireInstant } from '@platform/sync-engine-results-shared/result-values';
import { implementMutation } from '@platform/sync-engine-server/implement-mutation';
import { rejectOperation } from '@platform/sync-engine-server/operation-errors';
import { replaySyntheticPopulationDecisions } from './decision-replay';
import { populationRun } from './population-execution';
import { clipped } from './population-view-mappers';

type Replayed = ReturnType<typeof replaySyntheticPopulationDecisions>[number];

function shownDecision(decision: Replayed): ReplayedDecision {
  const result = decision.result;
  return {
    eventId: decision.eventId,
    createdAt: wireInstant(decision.createdAt),
    version: clipped(decision.version),
    result:
      result === null
        ? null
        : {
            selected: {
              activity: result.selected.activity,
              targetControlId: clipped(result.selected.targetControlId),
              ...(result.selected.game === undefined
                ? {}
                : { game: result.selected.game }),
            },
            matches: result.matches,
          },
  };
}

export const replayExecutor = implementMutation(replaySyntheticUser, {
  execute: async (ctx, { userId }) => {
    const run = populationRun(ctx);
    if ((await run.reads.user(userId)) === null)
      throw rejectOperation(
        POPULATION_OPERATION_REJECTIONS.userNotFound,
        'Synthetic User not found.'
      );
    const decisions = replaySyntheticPopulationDecisions(
      await run.reads.decisions(userId)
    );
    const outcomes = decisions.map((decision) => decision.result);
    return {
      userId,
      scope: 'recorded-decision-policy' as const,
      examined: decisions.length,
      reproduced: outcomes.filter((outcome) => outcome?.matches === true)
        .length,
      changed: outcomes.filter((outcome) => outcome?.matches === false).length,
      unavailable: outcomes.filter((outcome) => outcome === null).length,
      decisions: decisions
        .slice(0, POPULATION_REPLAY_DECISIONS_SHOWN)
        .map(shownDecision),
    };
  },
});
