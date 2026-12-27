import { expect, test } from 'bun:test';
import { combineFaults, directFaults } from '../src/system-definition';

test('only one monitor owns an action and its initial and subsequent choices', () => {
  const surface = { member: 'one' };
  const watch = directFaults((state: typeof surface) => ({
    disconnect: { choices: [[state.member, true]], evidence: state.member },
  }));
  const step = { action: 'disconnect', args: ['one', true] };
  const duplicate = combineFaults(watch, watch)(surface, step, true);
  expect(duplicate).toThrow('a fault action has one monitor');
  const finish = combineFaults(watch)(surface, step, true);
  surface.member = 'two';
  expect(finish()['disconnect']).toEqual([
    { args: ['two', true], placement: 'after' },
    { args: step.args, placement: 'initial' },
    { args: step.args, fired: true },
  ]);
  expect(watch(surface, step, false)()['disconnect']).toEqual([
    { args: ['two', true], placement: 'after' },
  ]);
});
