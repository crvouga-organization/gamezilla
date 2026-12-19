// @io-wall-ok filesystem
import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import type { Options, Report } from './agent-output';
import { isRecord, type JsonRecord, parseJson } from './json-narrow';

const directory = '.cache/agent-sessions';
const measures = [
  'input-tokens',
  'cached-tokens',
  'output-tokens',
  'cost-micros',
] as const;

function localPath(id?: string) {
  if (!id || !/^[a-z0-9][a-z0-9-]{0,47}$/.test(id))
    throw new Error('Use --session with a short lower-case alphanumeric ID');
  const path = directory + '/' + id + '.jsonl';
  for (const part of ['.cache', directory, path]) {
    const stat = lstatSync(part, { throwIfNoEntry: false });
    if (
      stat &&
      (part === path ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory())
    )
      throw new Error('Unsafe session path');
  }
  return path;
}

function append(path: string, event: JsonRecord) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  appendFileSync(path, JSON.stringify(event) + '\n', { mode: 0o600 });
}

function events(path: string) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return [];
  if (stat.size > 4 * 1024 * 1024)
    throw new Error('Session exceeds 4 MiB. Use another ID.');
  return readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => parseJson(line, isRecord, 'session record'));
}

export function recorder(o: Options) {
  const path = localPath(o.session);
  if (events(path).some((e) => e['outcome']))
    throw new Error('Session already closed. Use another ID.');
  if (o.raw) throw new Error('Raw streams cannot be measured');
  return (ms: number, bytes: number, code: number) =>
    append(path, {
      ms: Math.round(ms),
      bytes,
      code,
      retry: Boolean(o.retry),
      check: o.cmd === 'check',
    });
}

function outcome(o: Options) {
  if (o.outcome !== 'success' && o.outcome !== 'failure')
    throw new Error('Expected success or failure');
  const entry: Record<string, string | number> = { outcome: o.outcome };
  for (const key of measures) {
    if (o[key] === undefined) continue;
    const value = Number(o[key]);
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error('Expected nonnegative integer ' + key);
    entry[key] = value;
  }
  if (Number(entry['cached-tokens']) > Number(entry['input-tokens']))
    throw new Error('Cached tokens exceed input tokens');
  return entry;
}

function summary(records: JsonRecord[]) {
  const calls = records.filter((e) => e['code'] !== undefined);
  const finished = records.filter((e) => e['outcome']);
  const sum = (key: string) =>
    records.reduce((n, e) => n + Number(e[key] ?? 0), 0);
  const success = finished.filter((e) => e['outcome'] === 'success').length;
  const rows = [
    `calls ${calls.length} retries ${sum('retry')} failed exits ${calls.filter((e) => e['code'] !== 0).length}`,
    `command ms ${sum('ms')} output bytes ${sum('bytes')} checks ${sum('check')}`,
    `completed ${finished.length} success ${success} failure ${finished.length - success}`,
  ];
  for (const key of measures) {
    const count = finished.filter((e) => e[key] !== undefined).length;
    if (count)
      rows.push(
        `reported ${key} ${sum(key)} (${count}/${finished.length} tasks)`
      );
  }
  if (success && finished.every((e) => e['cost-micros'] !== undefined))
    rows.push(
      'reported cost micros per success ' +
        Math.round(sum('cost-micros') / success)
    );
  return rows;
}

function sessions() {
  localPath('summary');
  if (!lstatSync(directory, { throwIfNoEntry: false })) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith('.jsonl'))
    .sort()
    .flatMap((name) => events(localPath(name.slice(0, -6))));
}

export function metrics(o: Options): Report {
  if (!o.session && !o.outcome) return { rows: summary(sessions()) };
  const path = localPath(o.session);
  const records = events(path);
  if (!records.length) throw new Error('No commands recorded for this session');
  if (o.outcome) {
    if (records.some((e) => e['outcome']))
      throw new Error('Session already closed');
    const event = outcome(o);
    append(path, event);
    records.push(event);
  }
  return { rows: summary(records) };
}
