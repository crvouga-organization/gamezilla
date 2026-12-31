import { MAX_CHANGES, MAX_CONTENT } from '@platform/factory-shared/edit-policy';
import {
  type Change,
  ITEM_ID,
  type Job,
  type Outcome,
} from '@platform/factory-shared/work';

const UNKNOWN = 'The worker result has an unknown shape';

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Error(UNKNOWN);
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown, limit: number): string {
  if (typeof value !== 'string' || value.length > limit)
    throw new Error(UNKNOWN);
  return value;
}
function flag(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error(UNKNOWN);
  return value;
}
function attemptOf(value: unknown): { readonly attempt?: number } {
  if (value === undefined) return {};
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new Error(UNKNOWN);
  return { attempt: value };
}
function job(value: unknown): Job {
  const { item, base, key } = record(value);
  const { id, title, body, ready, closes, attempt } = record(item);
  if (
    !ITEM_ID.test(text(id, 64)) ||
    !/^[0-9a-f]{40}$/.test(text(base, 40)) ||
    !/^[0-9a-f]{24}$/.test(text(key, 24))
  )
    throw new Error(UNKNOWN);
  return {
    item: {
      id: text(id, 64),
      title: text(title, 1000),
      body: body === null ? null : text(body, 200_000),
      ready: flag(ready),
      closes: flag(closes),
      ...attemptOf(attempt),
    },
    base: text(base, 40),
    key: text(key, 24),
  };
}
function changes(value: unknown): Change[] {
  if (!Array.isArray(value) || value.length > MAX_CHANGES)
    throw new Error(UNKNOWN);
  return value.map((entry) => {
    const { path, content } = record(entry);
    return { path: text(path, 400), content: text(content, MAX_CONTENT) };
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
      ...(value['final'] === true ? { final: true as const } : {}),
    };
  if (kind === 'proposal')
    return {
      kind,
      job: job(value['job']),
      changes: changes(value['changes']),
    };
  throw new Error(UNKNOWN);
}
