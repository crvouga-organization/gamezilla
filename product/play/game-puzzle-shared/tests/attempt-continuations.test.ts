import { expect, test } from 'bun:test';
import { attemptContinuations } from '@product/game-puzzle-shared/attempt-library';

function position(id: string, parentId: string | null, attemptId = 'attempt') {
  return {
    id,
    owner_id: 'bob',
    attempt_id: attemptId,
    parent_id: parentId,
    history: '',
    conflicted: false,
    deleted_at: null,
  };
}

const START = position('start', null);
const FIRST = position('first', 'start');
const SECOND = position('second', 'first');

function continuationsOf(positions: readonly ReturnType<typeof position>[]) {
  return attemptContinuations(
    { attempts: [], positions, completions: [] },
    'attempt'
  ).map(({ id }) => id);
}

test('a puzzle played in one go has one continuation, however many steps were kept', () => {
  expect(continuationsOf([START])).toEqual(['start']);
  expect(continuationsOf([START, FIRST, SECOND])).toEqual(['second']);
});

test('a puzzle played on in two places has both ends', () => {
  const elsewhere = position('elsewhere', 'start');
  expect(continuationsOf([elsewhere, FIRST, SECOND, START])).toEqual([
    'elsewhere',
    'second',
  ]);
});

test('another attempt never adds a continuation', () => {
  expect(
    continuationsOf([START, position('other', null, 'another attempt')])
  ).toEqual(['start']);
});
