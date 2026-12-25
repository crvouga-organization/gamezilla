import { expect, test } from 'bun:test';
import { executionBatches, mergeRunSummaries } from './verify-shard-exclusive';
import type { VerifyTask } from './verify-shards';

const JOURNEYS = '@apps/product-ts#test:release-journeys:0';

function task(id: string, dependencies: string[] = []): VerifyTask {
  return {
    taskId: id,
    seconds: 10,
    dependencies,
    hash: '0123456789abcdef',
    hit: false,
    source: null,
    command: 'bun test',
    directory: 'platform/db/example',
    durationSource: 'history',
  };
}

const tasks = [
  task('//#task:i18n:compile'),
  task(JOURNEYS, ['//#task:i18n:compile']),
  task('pkgs#test'),
];
const ids = tasks.map((item) => item.taskId);

test('a task that times the browser runs after the rest, with the runner to itself', () => {
  const batches = executionBatches(ids, tasks, { TURBO_CONCURRENCY: '4' });
  expect(
    batches.map((batch) => [batch.ids, batch.env['TURBO_CONCURRENCY']])
  ).toEqual([
    [['//#task:i18n:compile', 'pkgs#test'], '4'],
    [['//#task:i18n:compile', JOURNEYS], '1'],
  ]);
});

test('a runner with one slot keeps a single pass', () => {
  const env = { TURBO_CONCURRENCY: '1' };
  expect(executionBatches(ids, tasks, env)).toEqual([{ ids, env }]);
});

test('a later replay from cache keeps the result of the pass that ran the task', () => {
  const ran = { taskId: 'a#test', cache: { status: 'MISS' } };
  const replay = { taskId: 'a#test', cache: { status: 'HIT' } };
  const own = { taskId: 'b#test', cache: { status: 'MISS' } };
  expect(mergeRunSummaries({ tasks: [ran] }, { tasks: [replay, own] })).toEqual(
    { tasks: [ran, own] }
  );
});
