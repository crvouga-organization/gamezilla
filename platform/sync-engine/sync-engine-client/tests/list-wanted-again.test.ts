import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SubscriptionRuntime } from '@platform/sync-engine-client/subscription-runtime';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import { emptySql, mergeDepsDouble } from './engine-doubles';

const MOST_ROUNDS = 4;

async function pass(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

function openScreen() {
  const db = emptySql();
  const asked: (readonly string[])[] = [];
  const answers: (() => void)[] = [];
  const runtime = new SubscriptionRuntime({
    actorId: () => 'host',
    db,
    postQueries: (batch) => {
      asked.push(batch.map(({ name }) => name));
      const answer = Promise.withResolvers<readonly QueryResponse[]>();
      answers.push(() =>
        answer.resolve(batch.map(() => ({ status: 'not_modified' })))
      );
      return answer.promise;
    },
    getMergeDeps: () => mergeDepsDouble(db),
    onError: (error) => {
      throw error;
    },
    onSynced: () => undefined,
    timers: createHarnessClock().timers,
    coalesceMs: 0,
    reconcileIntervalMs: 0,
  });
  return {
    asked,
    runtime,
    want: (name: string) => runtime.subscribe({ name, params: {} }),
    answerAll: async () => {
      for (let round = 0; round < MOST_ROUNDS; round += 1) {
        await pass(200);
        for (const answer of answers.splice(0)) answer();
      }
      await pass(200);
      expect(answers).toEqual([]);
    },
  };
}

async function isAnswered(
  list: ReturnType<ReturnType<typeof openScreen>['want']>
): Promise<boolean> {
  const unanswered = pass(5).then(() => false);
  return Promise.race([list.waitForFirstSync().then(() => true), unanswered]);
}

// regression: list-wanted-again-is-never-answered
test('a list that is wanted again while its question is still out is asked for once more', async () => {
  const { answerAll, asked, runtime, want } = openScreen();
  runtime.start();
  const people = want('people');
  await pass(200);
  expect(asked).toEqual([['people']]);
  people.unsubscribe();
  const again = want('people');
  await answerAll();
  expect(await isAnswered(again)).toBe(true);
  expect(asked).toEqual([['people'], ['people']]);
  await runtime.stopAndDrain();
});

test('it does not matter how far the question had come when the list was let go', async () => {
  const lost: number[] = [];
  for (let turns = 0; turns < 60; turns += 1) {
    const { answerAll, runtime, want } = openScreen();
    want('spaces');
    runtime.start();
    await answerAll();
    const people = want('people');
    await pass(turns);
    people.unsubscribe();
    const again = want('people');
    await answerAll();
    if (!(await isAnswered(again))) lost.push(turns);
    await runtime.stopAndDrain();
  }
  expect(lost).toEqual([]);
});

test('a list that nobody wants any more is not asked for again', async () => {
  const { answerAll, asked, runtime, want } = openScreen();
  runtime.start();
  const people = want('people');
  await pass(200);
  people.unsubscribe();
  await answerAll();
  expect(asked).toEqual([['people']]);
  await runtime.stopAndDrain();
});

test('a list that is let go and wanted again before anybody asked is asked for once', async () => {
  const { answerAll, asked, runtime, want } = openScreen();
  runtime.start();
  want('people').unsubscribe();
  const again = want('people');
  await answerAll();
  expect(await isAnswered(again)).toBe(true);
  expect(asked).toEqual([['people']]);
  await runtime.stopAndDrain();
});

test('somebody else who still looks at the list keeps its question', async () => {
  const { answerAll, asked, runtime, want } = openScreen();
  runtime.start();
  const stays = want('people');
  const goes = want('people');
  await pass(200);
  goes.unsubscribe();
  await answerAll();
  expect(await isAnswered(stays)).toBe(true);
  expect(asked).toEqual([['people']]);
  await runtime.stopAndDrain();
});
