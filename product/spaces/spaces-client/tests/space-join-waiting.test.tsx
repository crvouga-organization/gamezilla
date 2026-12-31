import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { MutationFeedback } from '@platform/sync-engine-snapshots-client/mutation-status';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { useJoinAction } from '@product/spaces-client/space-join-prompt';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { syncEngineDouble } from './sync-engine-double';

afterEach(cleanup);

const SPACE = '5bace000-0000-4000-8000-000000000051';
const JOIN = 'a0a0a000-0000-4000-8000-000000000051';

const UNANSWERED: MutationFeedback = {
  mutationId: JOIN,
  status: 'pending',
  rejectionId: null,
  code: null,
  message: null,
};

function joinQueue() {
  let held: readonly MutationFeedback[] = [];
  const listeners = new Set<() => void>();
  return {
    feedback: {
      getSnapshot: () => held,
      getHydrated: () => true,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    holds: (next: readonly MutationFeedback[]): void => {
      held = next;
      for (const listener of [...listeners]) listener();
      flush();
    },
  };
}

function writesAnsweredBy(
  answer: ReturnType<MutationClient['mutate']>,
  queue: ReturnType<typeof joinQueue>
): MutationClient {
  return {
    query: () => Promise.resolve([]),
    mutate: () => {
      queue.holds([UNANSWERED]);
      return answer;
    },
    drain: () => Promise.resolve(),
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
  flush();
}

function openInvitation(held: readonly MutationFeedback[] = []) {
  const time = createHarnessClock();
  const queue = joinQueue();
  queue.holds(held);
  const answer = Promise.withResolvers<{
    readonly ok: true;
    readonly mutationId: string;
  }>();
  const engine = syncEngineDouble({
    mutationFeedback: () => queue.feedback,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
  });
  let action: ReturnType<typeof useJoinAction> | undefined;
  function Page() {
    action = useJoinAction(
      () => SPACE,
      () => undefined
    );
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <SyncEngineProvider value={engine}>
        <MutationClientContext value={writesAnsweredBy(answer.promise, queue)}>
          <Page />
        </MutationClientContext>
      </SyncEngineProvider>
    </ClockProvider>
  ));
  return {
    saysUnanswered: () => action?.pending(),
    pressJoin: async () => {
      const outcomes: unknown[] = [];
      void action?.join().then((outcome) => outcomes.push(outcome));
      await settle();
      return outcomes;
    },
    pass: async (ms: number): Promise<void> => {
      time.clock.advance(ms);
      await settle();
    },
    serverAnswers: async (): Promise<void> => {
      answer.resolve({ ok: true, mutationId: JOIN });
      queue.holds([{ ...UNANSWERED, status: 'confirmed' }]);
      await settle();
    },
  };
}

// regression: join-called-unanswered-the-moment-it-is-sent
test('a join is called unanswered only after five seconds without an answer', async () => {
  const page = openInvitation();
  const outcomes = await page.pressJoin();
  expect(page.saysUnanswered()).toBe(false);
  await page.pass(4_999);
  expect(page.saysUnanswered()).toBe(false);
  expect(outcomes).toEqual([]);
  await page.pass(1);
  expect(page.saysUnanswered()).toBe(true);
  expect(outcomes).toEqual(['handled']);
});

test('a join answered in time was never called unanswered', async () => {
  const page = openInvitation();
  const outcomes = await page.pressJoin();
  await page.pass(4_000);
  await page.serverAnswers();
  expect(outcomes).toEqual([undefined]);
  await page.pass(10_000);
  expect(page.saysUnanswered()).toBe(false);
  expect(outcomes).toEqual([undefined]);
});

test('a join without an answer from an earlier visit is told at once', async () => {
  const page = openInvitation([UNANSWERED]);
  expect(page.saysUnanswered()).toBe(true);
  const outcomes = await page.pressJoin();
  expect(page.saysUnanswered()).toBe(true);
  await page.serverAnswers();
  expect(outcomes).toEqual([undefined]);
  expect(page.saysUnanswered()).toBe(false);
});
