import { expect, test } from 'bun:test';
import { COMMAND_STEPS } from '../src/actions';
import { commandsMissedBy, type Strike } from './struck-commands';

test.each<[string, Strike]>([
  ['duplicate request', (s) => s.apply(COMMAND_STEPS.nextRequestArrivesTwice)],
  ['lost commit answer', (s) => s.apply(COMMAND_STEPS.nextAnswerIsLost)],
])('every command survives a %s', async (label, strike) => {
  expect(await commandsMissedBy(label, strike)).toEqual([]);
});
