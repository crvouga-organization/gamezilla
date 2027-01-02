import { describe, expect, test } from 'bun:test';
import {
  type SpaceGameFit,
  spaceGameFit,
  spaceGameFitDimmed,
  spaceGameFitWithBots,
} from '@product/space-setup-client/space-game-fit';

function hoistedTheHostFillsMissingSeatsWithBots() {
  expect(spaceGameFitWithBots({ counts: [4], bots: true }, 2)).toEqual({
    kind: 'bots',
    target: 4,
    bots: 2,
  });
  expect(spaceGameFitDimmed({ kind: 'bots', target: 4, bots: 2 })).toBe(false);
  expect(spaceGameFitDimmed({ kind: 'needs', target: 4 })).toBe(true);
  expect(spaceGameFitDimmed({ kind: 'tooMany', max: 2 })).toBe(false);
  expect(spaceGameFitDimmed({ kind: 'solo' })).toBe(false);
}

describe('spaceGameFit', () => {
  const cases: readonly [SpaceGameFit['kind'], SpaceGameFit][] = [
    ['fits', spaceGameFit({ counts: [2, 3, 4], bots: false }, 2)],
    ['bots', spaceGameFitWithBots({ counts: [4], bots: true }, 2)],
    ['needs', spaceGameFit({ counts: [4], bots: true }, 2)],
    ['solo', spaceGameFitWithBots({ counts: [1], bots: false }, 2)],
    ['tooMany', spaceGameFitWithBots({ counts: [2], bots: false }, 3)],
  ];
  test.each(cases)('%p', (kind, fit) => {
    expect(fit.kind).toBe(kind);
  });

  // regression: space-launcher-host-dims-bot-games
  test(
    'the host fills missing seats with bots; only unplayable games dim',
    hoistedTheHostFillsMissingSeatsWithBots
  );
});
