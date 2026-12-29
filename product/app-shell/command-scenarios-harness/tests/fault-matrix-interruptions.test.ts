import { expect, test } from 'bun:test';
import { COMMAND_STEPS } from '../src/actions';
import { commandsMissedBy, type Strike } from './struck-commands';

const DURING_SAVE = 8;

test.each<[string, Strike]>([
  ['refused commit', (s) => s.apply(COMMAND_STEPS.nextCommitIsRefused)],
  [
    'deadlock',
    (s) => s.apply(COMMAND_STEPS.nextStatementMeetsDeadlock, DURING_SAVE),
  ],
  [
    'stopped worker',
    (s) => s.apply(COMMAND_STEPS.nextWorkerStops, DURING_SAVE),
  ],
])('every command survives a %s', async (label, strike) => {
  expect(await commandsMissedBy(label, strike)).toEqual([]);
});
