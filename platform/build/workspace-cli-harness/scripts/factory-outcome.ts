import type { Change, Job, Outcome } from './factory-core';

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error('The worker result has an unknown shape');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || value.length > limit)
    throw new Error('The worker result has an unknown shape');
  return value;
}
function job(value: unknown): Job {
  const { task, base, key } = record(value);
  const { number, title, body, ready, close } = record(task);
  if (
    typeof number !== 'number' ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    typeof ready !== 'boolean' ||
    typeof close !== 'boolean' ||
    !/^[0-9a-f]{40}$/.test(text(base, 40))
  )
    throw new Error('The worker result has an unknown shape');
  return {
    task: {
      number,
      title: text(title, 1000),
      body: body === null ? null : text(body, 200_000),
      ready,
      close,
    },
    base: text(base, 40),
    key: text(key, 200),
  };
}
function changes(value: unknown): Change[] {
  if (!Array.isArray(value) || value.length > 12)
    throw new Error('The worker result has an unknown shape');
  return value.map((item) => {
    const { path, content } = record(item);
    return { path: text(path, 400), content: text(content, 100_000) };
  });
}

export function parseOutcome(raw: string): Outcome {
  const value = record(JSON.parse(raw));
  const kind = value['kind'];
  if (kind === 'idle') return { kind };
  if (kind === 'saved') return { kind, job: job(value['job']) };
  if (kind === 'triage')
    return {
      kind,
      job: job(value['job']),
      reason: text(value['reason'], 2000),
    };
  if (kind === 'proposal')
    return {
      kind,
      job: job(value['job']),
      changes: changes(value['changes']),
    };
  throw new Error('The worker result has an unknown shape');
}
