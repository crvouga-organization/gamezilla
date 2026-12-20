import { isJsonRecord } from '../src/json-shapes';

export function record(value: unknown): Readonly<Record<string, unknown>> {
  if (!isJsonRecord(value)) throw new Error('Expected an evidence record');
  return value;
}

export function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected evidence records');
  return value;
}

export function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Expected a nonnegative count or timestamp');
  return value;
}

export function text(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '')
    throw new Error('Expected an evidence identifier');
  return value;
}

export function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Expected a boolean verdict');
  return value;
}

export function fraction(matched: number, total: number) {
  if (count(matched) > count(total))
    throw new Error('Inconsistent sample size');
  return { matched, total, rate: total === 0 ? null : matched / total };
}

export function distribution(values: readonly number[]) {
  const sorted = values.map(count).sort((a, b) => a - b);
  return {
    samples: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1] ?? null,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null,
  };
}

type Timing = {
  readonly started: number;
  readonly ended: number;
  readonly passed: boolean;
};

function timing(value: unknown): Timing | null {
  if (value == null) return null;
  const row = record(value);
  if (row['exitCode'] === undefined) return null;
  const started = count(row['startTime']);
  const ended = count(row['endTime']);
  if (ended < started) throw new Error('Reversed execution interval');
  const code = count(row['exitCode']);
  if ([130, 137, 143].includes(code)) return null;
  return { started, ended, passed: code === 0 };
}

type Attempt = Timing & {
  readonly task: string;
  readonly hash: string;
};

function attempt(value: unknown): Attempt | null {
  const task = record(value);
  const cache = text(record(task['cache'])['status']);
  if (cache === 'HIT') return null;
  const times = timing(task['execution']);
  if (!times) return null;
  return { ...times, task: text(task['taskId']), hash: text(task['hash']) };
}

function runSummary(value: unknown) {
  const run = record(value);
  const execution = timing(run['execution']);
  const tasks: Attempt[] = [];
  for (const value of list(run['tasks'])) {
    const measured = attempt(value);
    if (measured) tasks.push(measured);
  }
  return { id: text(run['id']), execution, tasks };
}

function repeatedTests(tasks: readonly Attempt[]) {
  const groups = new Map<string, { runs: number; passes: number }>();
  for (const task of tasks) {
    if (!/#(?:test(?:$|:)|verify:unit-batch:)/.test(task.task)) continue;
    const key = JSON.stringify([task.task, task.hash]);
    const group = groups.get(key) ?? { runs: 0, passes: 0 };
    group.runs++;
    if (task.passed) group.passes++;
    groups.set(key, group);
  }
  const repeated = [...groups.values()].filter((group) => group.runs > 1);
  const mixed = repeated.filter(
    (group) => group.passes > 0 && group.passes < group.runs
  );
  return fraction(mixed.length, repeated.length);
}

function taskRecovery(tasks: readonly Attempt[]) {
  const open = new Map<string, number>();
  const recovered: number[] = [];
  for (const task of tasks.toSorted((a, b) => a.ended - b.ended)) {
    const failure = open.get(task.task);
    if (!task.passed && failure === undefined) open.set(task.task, task.ended);
    if (task.passed && failure !== undefined && task.started >= failure) {
      recovered.push(task.ended - failure);
      open.delete(task.task);
    }
  }
  return {
    unresolved: open.size,
    untilNextPassingRunMs: distribution(recovered),
  };
}

export function turboMetrics(values: Iterable<unknown>) {
  const seen = new Set<string>();
  const tasks: Attempt[] = [];
  const elapsed: number[] = [];
  const failures: number[] = [];
  let passed = 0;
  for (const value of values) {
    const run = runSummary(value);
    if (seen.has(run.id)) throw new Error('Duplicate Turbo run');
    seen.add(run.id);
    const timing = run.execution;
    if (timing === null) continue;
    tasks.push(...run.tasks);
    elapsed.push(timing.ended - timing.started);
    if (timing.passed) passed++;
    const failure = run.tasks
      .filter((task) => !task.passed)
      .sort((a, b) => a.ended - b.ended)[0];
    if (failure) failures.push(failure.ended - timing.started);
  }
  return {
    completedRuns: fraction(passed, elapsed.length),
    incompleteRuns: seen.size - elapsed.length,
    wallMs: distribution(elapsed),
    firstFailedTaskMs: distribution(failures),
    uncachedTaskMs: distribution(tasks.map((t) => t.ended - t.started)),
    sameHashTestsWithMixedOutcomes: repeatedTests(tasks),
    taskRecovery: taskRecovery(tasks),
  };
}

export function shardMetrics(values: Iterable<unknown>) {
  const shards = new Set<number>();
  let interrupted = 0;
  let cached = 0;
  const elapsed: number[] = [];
  let passed = 0;
  for (const value of values) {
    const shard = record(value);
    const index = count(shard['index']);
    if (shards.has(index)) throw new Error('Duplicate verification shard');
    shards.add(index);
    for (const task of list(shard['tasks']).map(record)) {
      if (task['interrupted'] === true) interrupted++;
      else if (task['cache'] === 'HIT') cached++;
      else {
        passed += Number(flag(task['passed']));
        elapsed.push(count(task['milliseconds']));
      }
    }
  }
  return {
    shards: shards.size,
    interrupted,
    cached,
    uncachedTaskSuccess: fraction(passed, elapsed.length),
    uncachedTaskMs: distribution(elapsed),
  };
}
