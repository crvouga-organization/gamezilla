import { describe, expect, test } from 'bun:test';
import {
  isTxPreempted,
  retryWhenPreempted,
  txPreemptedError,
} from '../src/preemption';

const nobodyLetsGo = (): AbortSignal => new AbortController().signal;

describe('a transaction of the background', () => {
  test('is tried again after a person interrupted it', async () => {
    const attempts: boolean[] = [];
    const answer = await retryWhenPreempted(async (mayBePreempted) => {
      attempts.push(mayBePreempted);
      if (attempts.length === 1) throw txPreemptedError();
      return 'saved';
    }, nobodyLetsGo());
    expect(answer).toBe('saved');
    expect(attempts).toEqual([true, true]);
  });

  // regression: background-saves-gave-up-on-a-busy-screen
  test('is not interrupted a fourth time', async () => {
    const attempts: boolean[] = [];
    const answer = await retryWhenPreempted(async (mayBePreempted) => {
      attempts.push(mayBePreempted);
      if (mayBePreempted) throw txPreemptedError();
      return 'saved';
    }, nobodyLetsGo());
    expect(answer).toBe('saved');
    expect(attempts).toEqual([true, true, true, false]);
  });

  test('is not tried again after another failure', async () => {
    let attempts = 0;
    const failing = retryWhenPreempted(async () => {
      attempts += 1;
      throw new Error('disk full');
    }, nobodyLetsGo());
    await expect(failing).rejects.toThrow('disk full');
    expect(attempts).toBe(1);
  });

  test('is not tried again after its client let go of the database', async () => {
    const letGo = new AbortController();
    let attempts = 0;
    const failing = retryWhenPreempted(async () => {
      attempts += 1;
      letGo.abort(new Error('page released'));
      throw txPreemptedError();
    }, letGo.signal);
    await expect(failing).rejects.toThrow('page released');
    expect(attempts).toBe(1);
  });
});

test('an interruption is recognized after it was sent as data', () => {
  const error = txPreemptedError();
  expect(isTxPreempted(error)).toBe(true);
  expect(isTxPreempted({ code: 'E_TX_PREEMPTED' })).toBe(true);
  expect(isTxPreempted(new Error('E_TX_PREEMPTED'))).toBe(false);
  expect(isTxPreempted(null)).toBe(false);
  expect(isTxPreempted('E_TX_PREEMPTED')).toBe(false);
});
