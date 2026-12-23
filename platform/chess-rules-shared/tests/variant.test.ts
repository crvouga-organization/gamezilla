import { expect, test } from 'bun:test';
import { readNotation, writePgn } from '@platform/chess-rules-shared/notation';
import { variantLine } from '@platform/chess-rules-shared/variant';

const hill = 'King of the Hill';
const checks = 'Three-check';
test('a legal central king move wins even with bare kings and before fifty moves', () => {
  const position = '7k/8/8/8/8/4K3/8/8 w - - 99 1';
  const line = { position, actions: ['e3e4'], variant: hill } as const;
  expect(variantLine(position, [], hill)?.result).toBeNull();
  expect(variantLine(position, line.actions, hill)?.result).toBe('w');
  expect(variantLine(position, ['e3e4', 'h8h7'], hill)).toBeNull();
  expect(
    variantLine('4r2k/8/8/8/8/3K4/8/8 w - - 0 1', ['d3e4'], hill)
  ).toBeNull();
  expect(readNotation(writePgn(line), 20)).toEqual(line);
});
test('identical placement with new check counts is not repetition and rewind restores counts', () => {
  const position = '7k/8/8/8/8/8/R7/4K3 w - - 0 1';
  const actions = ['a2a8', 'h8h7', 'a8a7', 'h7h8', 'a7a8'];
  const line = { position, actions, variant: checks } as const;
  expect(variantLine(position, actions.slice(0, 4), checks)).toMatchObject({
    checks: { w: 2, b: 0 },
    result: null,
  });
  expect(variantLine(position, actions, checks)).toMatchObject({
    checks: { w: 3, b: 0 },
    result: 'w',
  });
  expect(variantLine(position, [...actions, 'h8h7'], checks)).toBeNull();
  expect(readNotation(writePgn(line), 20)).toEqual(line);
  expect(writePgn(line)).toContain('1-0');
});
