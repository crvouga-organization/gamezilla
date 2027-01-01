import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { parseNumberlinkAction } from '@product/numberlink-shared/numberlink-action';
import { encodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import type {
  Cell,
  NumberlinkDefinition,
} from '@product/numberlink-shared/numberlink-types';

const { rules } = numberlinkPuzzlePacks;
const hint = present(numberlinkPuzzlePacks.hint, 'path hints');

function cells(text: string): Cell[] {
  return text.split(' ').map((name) => ({
    x: name.charCodeAt(0) - 65,
    y: Number(name.slice(1)) - 1,
  }));
}

const open: NumberlinkDefinition = {
  format: 1,
  width: 3,
  height: 4,
  coverage: 'all',
  pairs: [
    {
      id: 'top',
      label: '1',
      color: 'red',
      endpoints: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
      ],
    },
    {
      id: 'bottom',
      label: '2',
      color: 'blue',
      endpoints: [
        { x: 0, y: 3 },
        { x: 2, y: 3 },
      ],
    },
  ],
};
const alternate = 'A1 A2 A3 B3 C3 C2 B2 B1 C1';
const bottom = 'C4 B4 A4';
const definition = encodeNumberlinkDefinition(open);

function draw(board: string, progress: string, pairId: string, route: string) {
  const result = rules.apply(
    board,
    progress,
    JSON.stringify({ pairId, cells: cells(route) })
  );
  if (!result.accepted) throw new Error('valid player path refused');
  return result.state;
}

function initial(board: string) {
  const result = rules.initial(board);
  if (!result.accepted) throw new Error('valid board refused');
  return result.state;
}

test('a completed alternate solution never gets another hint', () => {
  const first = draw(definition, initial(definition), 'top', alternate);
  const solved = draw(definition, first, 'bottom', bottom);
  expect(rules.complete(definition, solved)).toBe(true);
  expect(hint(definition, solved)).toBeNull();
});

test.each([
  ['plain', open],
  [
    'with a waypoint',
    { ...open, locks: [{ cell: { x: 1, y: 3 }, pairId: 'bottom' }] },
  ],
] as const)('a hint continues a different valid route %s', (_, puzzle) => {
  const board = encodeNumberlinkDefinition(puzzle);
  const start = initial(board);
  const freshHint = hint(board, start);
  const state = draw(board, start, 'top', alternate);
  const help = present(hint(board, state), 'hint for the remaining pair');
  const next = rules.apply(board, state, help);
  expect(parseNumberlinkAction(help)?.pairId).toBe('bottom');
  expect(next.accepted && rules.complete(board, next.state)).toBe(true);
  expect(hint(board, start)).toBe(freshHint);
});

test('a reverse partial path can be extended without disturbing a completed pair', () => {
  const drawn = draw(definition, initial(definition), 'bottom', bottom);
  const state = draw(definition, drawn, 'top', 'C1 B1 B2 C2');
  const help = present(hint(definition, state), 'finish the top pair');
  const route = parseNumberlinkAction(help);
  expect(route?.pairId).toBe('top');
  expect(route?.cells).toEqual(cells(alternate));
  const result = rules.apply(definition, state, help);
  expect(result.accepted && rules.complete(definition, result.state)).toBe(
    true
  );
});
