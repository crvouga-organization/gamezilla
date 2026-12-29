import { describe, expect, test } from 'bun:test';
import { parseUsageLimitsConfig } from '@product/permissions-server/publish-deployment-policy';

describe('parseUsageLimitsConfig', () => {
  test('parses valid object and JSON string overrides', () => {
    expect(
      parseUsageLimitsConfig({
        puzzleHints: { guest: 0, free: 12, paid: null },
        onlineGames: { guest: 8, free: 20, paid: null },
      })
    ).toEqual({
      puzzleHints: { guest: 0, free: 12, paid: null },
      onlineGames: { guest: 8, free: 20, paid: null },
    });

    expect(
      parseUsageLimitsConfig(
        JSON.stringify({ puzzlesPlayed: { guest: 10, free: 40, paid: null } })
      )
    ).toEqual({
      puzzlesPlayed: { guest: 10, free: 40, paid: null },
    });
  });

  test('rejects negative, non-integer, unknown, and malformed inputs', () => {
    const invalidInputs: readonly unknown[] = [
      { puzzleHints: { guest: -1, free: 10, paid: null } },
      { onlineGames: { guest: 1.5, free: 10, paid: null } },
      { hostedSpaces: { guest: Number.NaN, free: 1, paid: null } },
      { unknownLimit: { guest: 1, free: 2, paid: null } },
      '{bad json',
    ];
    for (const input of invalidInputs) {
      expect(() => parseUsageLimitsConfig(input)).toThrow();
    }
  });
});
