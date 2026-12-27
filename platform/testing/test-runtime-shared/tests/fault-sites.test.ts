import { expect, test } from 'bun:test';
import { createFaultRecorder, createFaultSlot } from '../src/fault-sites';

test('only an eligible, consumed effect can confirm a deferred fault', () => {
  const recorder = createFaultRecorder();
  const slot = createFaultSlot<string>(recorder);
  const action = 'drop';
  const choice = { action, args: (at: number) => [{ link: 'A', at }] };
  const finish = recorder.watch(action);
  slot.expect('letter', choice, 2, 2);
  slot.offer('send', [choice]);
  expect(slot.take(false)).toBeNull();
  expect(slot.take()).toBeNull();
  slot.offer('send', [choice]);
  const first = slot.take();
  expect(first?.value).toBe('letter');
  expect(slot.pending()).toBe('letter');
  expect(finish()[action]).toEqual(
    [1, 2].map((at) => ({
      args: choice.args(at),
      fired: false,
      placement: 'before',
    }))
  );
  const done = recorder.watch(action);
  slot.take()?.fire();
  expect(slot.pending()).toBeNull();
  expect(done()[action]).toEqual([
    { args: choice.args(2), fired: true, placement: 'before' },
  ]);
});

test('cancellation and a fresh step reset the arm and the call order independently', () => {
  const recorder = createFaultRecorder();
  const slot = createFaultSlot<number>(recorder);
  const choice = { action: 'stop', args: ['worker'] };
  slot.expect(1, choice);
  const finish = recorder.watch('stop');
  slot.calm();
  expect(slot.take()).toBeNull();
  slot.offer('job', [choice]);
  slot.offer('job', [choice]);
  expect(finish()['stop']?.map((site) => site.args)).toEqual([
    ['worker'],
    ['worker', 2],
  ]);
  const next = recorder.watch('stop');
  slot.offer('job', [choice]);
  expect(next()['stop']?.map((site) => site.args)).toEqual([['worker']]);
  expect(() => slot.expect(1, choice, 0)).toThrow();
  expect(() => slot.expect(1, choice, 1, -1)).toThrow();
});

test('identical arguments at different operation phases keep independent evidence', () => {
  const recorder = createFaultRecorder();
  const finish = recorder.watch('stop');
  recorder.visit('stop', [], false, { phase: 'before-commit' });
  recorder.visit('stop', [], true, { phase: 'after-commit' });
  recorder.visit('stop', [], false, { phase: 'after-commit' });
  expect(finish()['stop']).toMatchObject([
    { phase: 'before-commit', fired: false },
    { phase: 'after-commit', fired: true },
  ]);
});
