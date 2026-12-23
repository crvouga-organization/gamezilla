import type { AssistantClock } from '@platform/assistant-shared/clock';

export function createTestClock(now: () => number): AssistantClock {
  return {
    now,
    setTimeout(fn, _ms) {
      fn();
      return { cancel() {} };
    },
  };
}
