import { assert } from '@platform/assert-shared/singleton';
import type { CaseInput } from '@product/permissions-shared/people';
import { countInput, DMN_INPUT } from '@product/permissions-shared/people';
import { utcMidnightOf } from '@product/permissions-shared/puzzle-ledger';

const MAX_MATCHED_GAMES = 10_000;

export function startedMatchedGameTimes(
  input: CaseInput,
  nowMs: number
): readonly string[] {
  const midnight = utcMidnightOf(nowMs);
  const matchedToday = countInput(input, DMN_INPUT.matchedToday);
  const matchedEarlier = countInput(input, DMN_INPUT.matchedEarlier);
  assert.inRange(
    matchedToday,
    0,
    MAX_MATCHED_GAMES,
    'matched today count exceeds bound'
  );
  assert.inRange(
    matchedEarlier,
    0,
    MAX_MATCHED_GAMES,
    'matched earlier count exceeds bound'
  );
  const at = (ms: number) => new Date(ms).toISOString();
  return [
    ...Array.from({ length: matchedToday }, () => at(midnight)),
    ...Array.from({ length: matchedEarlier }, () => at(midnight - 1)),
  ];
}
