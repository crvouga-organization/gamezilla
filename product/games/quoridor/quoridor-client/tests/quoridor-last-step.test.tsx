import { expect, test } from 'bun:test';
import { squareDescription } from '@product/quoridor-board-client/position';

test('the last step of a route is not spoken of like several', () => {
  const described = (distance: number) =>
    squareDescription({
      id: 'e8',
      mode: 'classic',
      player: null,
      goal: false,
      enabled: false,
      move: 'none',
      edges: [],
      previewEdges: [],
      wall: undefined,
      route: { name: 'North gold diamond', distance },
    });
  expect(described(1)).toEndWith('1 step remaining');
  expect(described(4)).toEndWith('4 steps remaining');
});
