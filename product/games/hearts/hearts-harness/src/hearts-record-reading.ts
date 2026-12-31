import type { GameWinner } from '@platform/turn-game-shared/game-rules';
import { plainWinner } from '@platform/turn-game-shared/game-winner';
import type { ReadGameRecord } from '@product/game-session-harness/harness-game';
import { heartsSideLabel } from '@product/hearts-shared/hearts-game';
import { HEARTS_SIDES } from '@product/hearts-shared/seating';

function winnersNamed(result: string): GameWinner {
  const names = result.split(', ');
  const winners = HEARTS_SIDES.filter((side) =>
    names.includes(heartsSideLabel(side))
  );
  if (winners.map(heartsSideLabel).join(', ') !== result)
    throw new Error(`the Hearts record gives the result "${result}"`);
  return plainWinner(winners, HEARTS_SIDES);
}

export function readHeartsRecord(record: string): ReadGameRecord {
  const [headers = '', moves = ''] = record.split('\n\n');
  const tags = new Map(
    Array.from(headers.matchAll(/^\[(\w+) "(.*)"\]$/gm), (match) => [
      match[1],
      match[2],
    ])
  );
  const participants = HEARTS_SIDES.map(
    (side) => tags.get(heartsSideLabel(side)) ?? ''
  );
  return {
    participants,
    firstSide: participants[0] ?? null,
    secondSide: participants[1] ?? null,
    result: winnersNamed(tags.get('Result') ?? ''),
    clockChoice: tags.get('Clock') === '-' ? null : (tags.get('Clock') ?? null),
    moves:
      moves.match(
        /Cards passed (?:left|right|across)|Claimed remaining tricks|Shot the (?:sun|moon) \([^)]+\)|(?:10|[2-9JQKA])[♣♦♥♠]/gu
      ) ?? [],
  };
}
