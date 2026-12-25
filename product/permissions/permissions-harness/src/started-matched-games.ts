import type { CaseInput } from '@libs/permissions-shared-ts/people';
import { countInput, DMN_INPUT } from '@libs/permissions-shared-ts/people';
import { utcMidnightOf } from '@libs/permissions-shared-ts/puzzle-ledger';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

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
