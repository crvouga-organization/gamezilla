import { describe, expect, test } from 'bun:test';
import { opponentSearchRange } from '@libs/game-matchmaking-search-shared-ts/search-config';

describe('opponentSearchRange', () => {
  test('expands from base radius by 10 points per second up to max radius', () => {
    expect(opponentSearchRange(-5)).toEqual({
      radius: 50,
      maxRadius: 400,
      widest: false,
    });
    expect(opponentSearchRange(0)).toEqual({
      radius: 50,
      maxRadius: 400,
      widest: false,
    });
    expect(opponentSearchRange(10)).toEqual({
      radius: 150,
      maxRadius: 400,
      widest: false,
    });
    expect(opponentSearchRange(35)).toEqual({
      radius: 400,
      maxRadius: 400,
      widest: true,
    });
    expect(opponentSearchRange(120)).toEqual({
      radius: 400,
      maxRadius: 400,
      widest: true,
    });
  });
});
