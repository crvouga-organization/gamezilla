import { expect, test } from 'bun:test';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { turnRulesOf } from '../src/choices';
import { rememberedPlay } from '../src/rulings';

test('a remembered move keeps the moves before it, also when another order leads to the same board', () => {
  const play = rememberedPlay();
  const position = APP.turnGames.forControl('word-tiles/3d').initial();
  const rules = turnRulesOf(APP.turnGames, position);
  const after = (...actions: readonly string[]): string =>
    actions.reduce((at, action) => present(play(rules, at, action), action), {
      position,
      history: '',
    }).history;
  expect(after('pass', 'swap:1', 'pass')).toBe('pass swap:1 pass');
  expect(after('swap:1', 'pass', 'pass')).toBe('swap:1 pass pass');
});
