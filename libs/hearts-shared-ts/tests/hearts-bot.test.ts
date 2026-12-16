import { describe, expect, test } from 'bun:test';
import { heartsBots } from '@libs/hearts-shared-ts/hearts-bot';
import { encodeHearts } from '@libs/hearts-shared-ts/hearts-position';

describe('heartsBots', () => {
  test('leading never picks Queen of Spades when an equal-rank safe card is legal', () => {
    const position = encodeHearts({
      deal: 1,
      phase: 'play',
      scores: [0, 0, 0, 0],
      lead: 0,
      plays: ['2C', '3C', '4C', '5C'],
      last: null,
    });
    const choice = heartsBots.choose(position, 'medium', () => 0.99, 'QDQS');
    expect(choice).toBe('QD');
  });

  test('fourth seat on a clean spade trick does not dump Queen of Spades when a clean spade is held', () => {
    const spadeTrick = encodeHearts({
      deal: 1,
      phase: 'play',
      scores: [0, 0, 0, 0],
      lead: 0,
      plays: ['2C', '3C', '4C', '5C', '2S', '3S', '4S'],
      last: null,
    });
    const choice = heartsBots.choose(spadeTrick, 'medium', () => 0, '6STSQS');
    expect(choice).toBe('TS');
  });
});
