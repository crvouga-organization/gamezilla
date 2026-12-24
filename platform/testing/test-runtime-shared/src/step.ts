import { present } from '@platform/assert-shared/present';
import type { SeededRng } from '@platform/uuid-shared/seeded-rng';
import type { TraceRecorder } from './trace';

export function choose<T>(
  rng: SeededRng,
  choiceId: string,
  alternatives: readonly T[],
  trace?: TraceRecorder
): T {
  if (alternatives.length === 0) {
    throw new Error(`choose(${choiceId}): no alternatives`);
  }
  if (alternatives.length === 1) {
    trace?.record({
      type: 'choice',
      id: choiceId,
      index: 0,
      size: 1,
      consumed: false,
    });
    return present(alternatives[0], 'alternatives[0]');
  }
  const index = rng.int(alternatives.length);
  trace?.record({
    type: 'choice',
    id: choiceId,
    index,
    size: alternatives.length,
    consumed: true,
  });
  return present(alternatives[index], 'alternatives[index]');
}
