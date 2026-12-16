import { describe, expect, test } from 'bun:test';
import { heartsBots } from '@libs/hearts-shared-ts/hearts-bot';
import {
  encodeHearts,
  type HeartsPosition,
} from '@libs/hearts-shared-ts/hearts-position';

function encodePlay(overrides: Partial<HeartsPosition>): string {
  return encodeHearts({
    deal: 1,
    phase: 'play',
    scores: [0, 0, 0, 0],
    lead: 0,
    plays: ['2C', '3C', '4C', '5C'],
    last: null,
    ...overrides,
  });
}

describe('heartsBots', () => {
  test('registers easy, medium, and hard difficulties', () => {
    expect(heartsBots.difficulties).toEqual(['easy', 'medium', 'hard']);
  });

  test('leading never picks Queen of Spades when an equal-rank safe card is legal', () => {
    const position = encodePlay({});
    expect(heartsBots.choose(position, 'medium', () => 0.99, 'QDQS')).toBe(
      'QD'
    );
    expect(heartsBots.choose(position, 'hard', () => 0.99, 'QDQS')).toBe('QD');
  });

  test('fourth seat on a clean spade trick does not dump Queen of Spades when a clean spade is held', () => {
    const spadeTrick = encodePlay({
      plays: ['2C', '3C', '4C', '5C', '2S', '3S', '4S'],
    });
    expect(heartsBots.choose(spadeTrick, 'medium', () => 0, '6STSQS')).toBe(
      'TS'
    );
    expect(heartsBots.choose(spadeTrick, 'hard', () => 0, '6STSQS')).toBe('TS');
  });

  test('medium dumps highest safe card when forced to win a penalty trick in 4th seat', () => {
    const penaltyDiamonds = encodePlay({
      plays: ['2C', '3C', '4C', '5C', '4D', '2H', '5D'],
    });
    expect(heartsBots.choose(penaltyDiamonds, 'medium', () => 0, '6DAD')).toBe(
      'AD'
    );
  });
});

describe('heartsBots passing and format tactics', () => {
  test('medium and hard respect Spot Hearts scoring', () => {
    const spotHeartsTrick = encodePlay({
      format: 'spot',
      plays: ['2C', '3C', '4C', '5C', '2D', '2H', '5D', '6D', '5H', '3H', '4H'],
    });
    expect(heartsBots.choose(spotHeartsTrick, 'medium', () => 0, '7HAH')).toBe(
      '7H'
    );
    expect(heartsBots.choose(spotHeartsTrick, 'hard', () => 0, '7HAH')).toBe(
      '7H'
    );

    const spotDiscard = encodePlay({
      format: 'spot',
      plays: ['2C', '3C', '4C', '5C', '4D', '5D', '6D'],
    });
    expect(heartsBots.choose(spotDiscard, 'medium', () => 0, '2HAHKS')).toBe(
      'AH'
    );
  });

  test('medium sloughs highest dangerous honor when void on trick 1', () => {
    const trickOne = encodePlay({
      plays: ['2C', '3C', '4C'],
    });
    expect(heartsBots.choose(trickOne, 'medium', () => 0, '8SASAD')).toBe('AS');
  });

  test('medium and hard do not overvalue low hearts when passing', () => {
    const passPos = encodePlay({
      phase: 'pass',
      lead: null,
      plays: [],
    });
    const hand = '3C4C7C9CJCQDTDKD2H3H4H5SQS';
    const mediumPass = heartsBots.choose(passPos, 'medium', () => 0, hand);
    const hardPass = heartsBots.choose(passPos, 'hard', () => 0, hand);
    expect(mediumPass).not.toContain('2H');
    expect(mediumPass).not.toContain('3H');
    expect(mediumPass).toContain('QS');
    expect(hardPass).toContain('QS');
    expect(hardPass).not.toContain('2H');
  });
});

describe('heartsBots hard difficulty tactics', () => {
  test('hard avoids leading a suit where an opponent is known void and flushes Queen of Spades', () => {
    const voidPosition = encodePlay({
      plays: ['2C', '3C', '4C', '5C', '4D', '6C', '5D', '6D'],
    });
    const choice = heartsBots.choose(voidPosition, 'hard', () => 0, '3D3S8S');
    expect(choice === '3S' || choice === '8S').toBe(true);
  });

  test('hard drives Shoot-the-Moon offense when holding dominant masters', () => {
    const moonFollowPos = encodePlay({
      plays: ['2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', '5H', 'KH'],
    });
    const hand = '4HAHASKSQSADKDQD';
    expect(heartsBots.choose(moonFollowPos, 'hard', () => 0, hand)).toBe('AH');
  });

  test('hard defends against an opponent Shoot-the-Moon attempt', () => {
    const feedAvoidPos = encodePlay({
      plays: ['2C', '3C', '4C', '5C', '2S', 'QS', 'KS', '3S', 'AD', '5D', '6D'],
    });
    expect(heartsBots.choose(feedAvoidPos, 'hard', () => 0, '5H6S')).toBe('6S');

    const overtakePos = encodePlay({
      plays: ['2C', '3C', '4C', '5C', '2S', 'QS', 'KS', '3S', '9D', '7H', '8D'],
    });
    expect(heartsBots.choose(overtakePos, 'hard', () => 0, '2DKD')).toBe('KD');
  });
});
