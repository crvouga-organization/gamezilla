import type { ObservationFacts } from '@product/chess-puzzle-shared/observation-policy';
import { chooseObservation } from '@product/chess-puzzle-shared/observation-policy';
import { bindDecisions } from '@platform/dmn-shared/registry';

const STATUSES: readonly ObservationFacts['status'][] = [
  'solving',
  'wrong',
  'solved',
  'revealed',
  'skipped',
  'unavailable',
];

function statusOf(text: unknown): ObservationFacts['status'] {
  return STATUSES.find((status) => status === text) ?? 'wrong';
}

bindDecisions({
  spec: 'assistant-observation',
  layers: {
    'semantic observation': {
      decide: (input) => ({
        observation: chooseObservation({
          status: statusOf(input['puzzle state']),
          check: input['king is in check'] === 'yes',
          mate: input['checkmate is available'] === 'yes',
          hanging: input['a hanging piece is established'] === 'yes',
          fork: input['a knight fork is established'] === 'yes',
        }),
      }),
    },
  },
});
