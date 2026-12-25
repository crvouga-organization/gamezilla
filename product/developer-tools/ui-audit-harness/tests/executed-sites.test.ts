import { expect, test } from 'bun:test';
import { executedSites } from '../src/executed-sites';

const site = (line: number, column: number) => ({
  path: 'screen.tsx',
  line,
  column,
  component: 'Button',
  owner: 'Screen',
});

test('a render site counts as executed only when a mapping to it lands on an executed character', () => {
  const executed = new Uint8Array([1, 0]);
  const mappings = [
    { offset: 0, source: 0, line: 3, column: 5 },
    { offset: 1, source: 0, line: 4, column: 5 },
    { offset: 0, source: 1, line: 9, column: 9 },
  ];
  expect(
    executedSites([site(3, 5), site(4, 5), site(9, 9)], mappings, executed, 0)
  ).toEqual([site(3, 5)]);
});
