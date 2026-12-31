import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  type MutationOperation,
  type UseMutationLifecycleResult,
  useMutationLifecycle,
} from '@platform/ui-client/mutation-lifecycle';
import { render } from '@solidjs/testing-library';

// regression: mutation-observation-never-settles
test('an uncertain choice stops spinning and checking it does not submit again', async () => {
  const { clock, timers } = createHarnessClock();
  let finish: () => void = () => {};
  let calls = 0;
  const operation = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let lifecycle: UseMutationLifecycleResult | undefined;
  const life = (): UseMutationLifecycleResult =>
    present(lifecycle, 'mutation lifecycle');
  const Probe = () => {
    lifecycle = useMutationLifecycle({
      operation: () => {
        calls++;
        return operation;
      },
    });
    return null;
  };
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  const first = life().run();
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  clock.advance(15_000);
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
  try {
    expect(life().phase()).toBe('error');
    expect(life().error()?.name).toBe('MutationOutcomeUnknownError');
    life().reset();
    const checking = life().run();
    expect(calls).toBe(1);
    finish();
    await Promise.all([first, checking]);
    expect(life().phase()).toBe('success');
    expect(clock.pendingOneShotCount()).toBe(0);
  } finally {
    finish();
    await first;
    view.unmount();
  }
});

async function turns(): Promise<void> {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
}

function observe(operation: MutationOperation) {
  const { clock, timers } = createHarnessClock();
  let lifecycle: UseMutationLifecycleResult | undefined;
  const Probe = () => {
    lifecycle = useMutationLifecycle({ operation });
    return null;
  };
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  return {
    life: () => present(lifecycle, 'mutation lifecycle'),
    leave: view.unmount,
    timersLeft: () => clock.pendingOneShotCount(),
    pass: async (ms: number) => {
      clock.advance(ms);
      await turns();
    },
  };
}

// regression: a-person-who-took-their-time-was-told-that-something-failed
test('a person decides as slowly as they like, and only then an answer is due', async () => {
  const decision = Promise.withResolvers<string>();
  const answer = Promise.withResolvers<undefined>();
  const { life, pass, leave, timersLeft } = observe(
    async (_allowDeparture, whilePersonDecides) => {
      expect(await whilePersonDecides(decision.promise)).toBe('bought');
      await answer.promise;
    }
  );
  const running = life().run();
  await pass(600_000);
  expect(life().phase()).toBe('loading');
  decision.resolve('bought');
  await turns();
  await pass(14_999);
  expect(life().phase()).toBe('loading');
  await pass(1);
  expect(life().error()?.name).toBe('MutationOutcomeUnknownError');
  answer.resolve(undefined);
  await running;
  await turns();
  expect(life().phase()).toBe('success');
  expect(timersLeft()).toBe(0);
  leave();
});

test('a person who calls it off is told so, however long they took', async () => {
  const decision = Promise.withResolvers<never>();
  const { life, pass, leave, timersLeft } = observe(
    (_allowDeparture, whilePersonDecides) =>
      whilePersonDecides(decision.promise)
  );
  const running = life().run();
  await pass(60_000);
  decision.reject(new Error('called off'));
  await running;
  expect(life().error()?.message).toBe('called off');
  expect(timersLeft()).toBe(0);
  leave();
});
