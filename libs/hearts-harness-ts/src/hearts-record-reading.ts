import type { ReadGameRecord } from '@libs/game-session-harness-ts/harness-game';
import { heartsSideLabel } from '@libs/hearts-shared-ts/hearts-game';
import { HEARTS_SIDES } from '@libs/hearts-shared-ts/hearts-position';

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
  const result = HEARTS_SIDES.find(
    (side) => heartsSideLabel(side) === tags.get('Result')
  );
  return {
    participants,
    firstSide: participants[0] ?? null,
    secondSide: participants[1] ?? null,
    result: result ?? 'draw',
    clockChoice: tags.get('Clock') === '-' ? null : (tags.get('Clock') ?? null),
    moves:
      moves.match(
        /Cards passed (?:left|right|across)|Claimed remaining tricks|Shot the (?:sun|moon) \([^)]+\)|(?:10|[2-9JQKA])[♣♦♥♠]/gu
      ) ?? [],
  };
}
