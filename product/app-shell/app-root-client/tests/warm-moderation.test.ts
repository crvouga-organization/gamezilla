import { expect, test } from 'bun:test';
import { warmModeration } from '@product/app-root-client/warm-moderation';
import { MODERATION_WARM_STEPS } from '@product/moderation-shared/policy';

function recorded() {
  const events: string[] = [];
  return {
    events,
    yieldTurn: async () => {
      events.push('turn');
    },
    rules: {
      ready: async () => {
        events.push('rules');
      },
    },
    loadSteps: async () => [
      () => events.push('first'),
      () => events.push('second'),
    ],
  };
}

test('each text check is warmed in a turn of its own, after the rules load', async () => {
  const { events, ...args } = recorded();
  await warmModeration({ ...args, signal: new AbortController().signal });
  expect(events).toEqual(['turn', 'rules', 'turn', 'first', 'turn', 'second']);
});

test('leaving the app stops the warming before the next check', async () => {
  const { events, ...args } = recorded();
  const abort = new AbortController();
  await warmModeration({
    ...args,
    loadSteps: async () => [
      () => {
        events.push('first');
        abort.abort();
      },
      () => events.push('second'),
    ],
    signal: abort.signal,
  });
  expect(events).toEqual(['turn', 'rules', 'turn', 'first', 'turn']);
});

test('the shipped steps cover every shared text check', () => {
  expect(MODERATION_WARM_STEPS).toHaveLength(7);
  for (const step of MODERATION_WARM_STEPS) expect(step).not.toThrow();
});
