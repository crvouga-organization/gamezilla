import { expect, test } from 'bun:test';
import { parseNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-action';
import { encodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { TWO_ROWS } from './numberlink-fixtures';

const { rules, hint } = numberlinkPuzzleContent;
const DEFINITION = encodeNumberlinkDefinition(TWO_ROWS);

function startState(): string {
  const initial = rules.initial(DEFINITION);
  if (!initial.accepted) throw new Error('valid definition refused');
  return initial.state;
}

function hintFor(state: string): string {
  const action = hint?.(DEFINITION, state);
  if (action === null || action === undefined) throw new Error('no hint');
  return action;
}

function play(state: string, action: string): string {
  const changed = rules.apply(DEFINITION, state, action);
  if (!changed.accepted) throw new Error('hint was refused by the rules');
  return changed.state;
}

test('Numberlink offers a hint', () => {
  expect(hint).toBeDefined();
});

test('repeated hints advance one segment at a time until the board is complete', () => {
  let state = startState();
  const maxSteps = TWO_ROWS.width * TWO_ROWS.height + TWO_ROWS.pairs.length;
  let steps = 0;
  for (let step = 0; step < maxSteps; step += 1) {
    if (rules.complete(DEFINITION, state)) break;
    const action = hintFor(state);
    const parsed = parseNumberlinkAction(action);
    expect(parsed).not.toBeNull();
    expect(parsed?.cells.length).toBeLessThanOrEqual(TWO_ROWS.width);
    state = play(state, action);
    steps += 1;
  }
  expect(steps).toBeGreaterThan(TWO_ROWS.pairs.length);
  expect(rules.complete(DEFINITION, state)).toBe(true);
  expect(hint?.(DEFINITION, state)).toBeNull();
});

test('a hint replaces a pair drawn the wrong way', () => {
  const wrong = JSON.stringify({
    pairId: 'first',
    cells: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
    ],
  });
  const state = rules.apply(DEFINITION, startState(), wrong);
  if (!state.accepted) throw new Error('a partial path is allowed');
  let next = state.state;
  const maxSteps = TWO_ROWS.width * TWO_ROWS.height + TWO_ROWS.pairs.length;
  for (let step = 0; step < maxSteps; step += 1) {
    const action = hint?.(DEFINITION, next);
    if (action === null || action === undefined) break;
    next = play(next, action);
  }
  expect(rules.complete(DEFINITION, next)).toBe(true);
});

test('no hint is offered for a board that cannot be read', () => {
  expect(hint?.('not a board', '{}')).toBeNull();
  expect(hint?.(DEFINITION, 'not progress')).toBeNull();
});
