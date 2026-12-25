import { expect, test } from 'bun:test';
import { movedScreens } from '@product/app-shell-harness/moved-screens';

const still = { layoutShift: 0, moved: [], settled: true };

test('a screen that held still is not reported', () => {
  expect(movedScreens([{ path: '/profile', ...still }])).toEqual([]);
});

test('a screen where anything moved is reported with what moved', () => {
  const moved = {
    path: '/profile',
    layoutShift: 0.12,
    moved: ['profile-match-leaderboard'],
    settled: true,
  };
  expect(movedScreens([{ path: '/more', ...still }, moved])).toEqual([moved]);
});

test('a screen that never finished opening is reported', () => {
  const unsettled = { path: '/search', ...still, settled: false };
  expect(movedScreens([unsettled])).toEqual([unsettled]);
});

test('movement after settling is reported even when the rounded shift is zero', () => {
  const delayed = { ...still, path: '/more', moved: ['settings'] };
  expect(movedScreens([delayed])).toEqual([delayed]);
});
