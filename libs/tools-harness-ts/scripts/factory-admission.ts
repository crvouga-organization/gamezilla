// @io-wall-ok filesystem process clock
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function sufficient(value: unknown, minimum: number) {
  return (
    typeof value === 'number' && Number.isFinite(value) && value >= minimum
  );
}

function healthy(machine: unknown) {
  if (!record(machine)) return false;
  const { pressure, memoryAvailableGb, diskFreeGb, cpuUsedPercent } = machine;
  return (
    record(pressure) &&
    ['memory', 'io', 'disk', 'cpu'].every(
      (resource) => pressure[resource] === 'none'
    ) &&
    sufficient(memoryAvailableGb, 12) &&
    sufficient(diskFreeGb, 15) &&
    typeof cpuUsedPercent === 'number' &&
    cpuUsedPercent >= 0 &&
    cpuUsedPercent < 85
  );
}

function busy(threads: unknown): number {
  if (!Array.isArray(threads)) return Infinity;
  let total = 0;
  for (const thread of threads) {
    if (!record(thread)) return Infinity;
    const { status, pendingBackgroundTasks: tasks } = thread;
    if (
      status === 'waiting' &&
      Array.isArray(tasks) &&
      tasks.length > 0 &&
      tasks.every(
        (t: unknown) =>
          record(t) &&
          typeof t['taskId'] === 'string' &&
          t['taskId'].startsWith('pull-request-watch:')
      )
    )
      continue;
    if (status !== 'running' && status !== 'waiting') return Infinity;
    total++;
  }
  return total;
}

function hasCapacity(id: string, candidates: readonly unknown[]) {
  const matches = candidates.filter(
    (c) => record(c) && c['environmentId'] === id
  );
  const candidate = matches[0];
  return (
    matches.length === 1 &&
    record(candidate) &&
    count(candidate['slots']) &&
    candidate['slots'] > 0
  );
}

function adviceFor(id: string, advice: unknown) {
  if (advice === 'uninstalled') return 1;
  if (
    !record(advice) ||
    advice['version'] !== 1 ||
    advice['decision'] !== 'prefer' ||
    typeof advice['environmentId'] !== 'string' ||
    !advice['environmentId'] ||
    !Array.isArray(advice['candidates'])
  )
    return 0;
  if (!hasCapacity(id, advice['candidates'])) return 0;
  return advice['environmentId'] === id ? 2 : 1;
}

function request(input: Record<string, unknown>, now: number) {
  const { workers, factoryBusy, items, sampledAt, complete, advice } = input;
  if (
    complete !== true ||
    !count(sampledAt) ||
    now < sampledAt ||
    now - sampledAt > 30_000 ||
    !Array.isArray(workers) ||
    !count(factoryBusy) ||
    !Array.isArray(items) ||
    !items.length ||
    !items.every((item: unknown) => count(item) && item > 0)
  )
    return null;
  return { workers, items, factoryBusy, advice };
}

type Hold = (key: string, ms: number) => void;

function candidateFor(
  worker: Record<string, unknown>,
  id: string,
  advice: unknown,
  held: ReadonlySet<string>,
  hold: Hold
) {
  const { machine, threads, maxBusy } = worker;
  const preference = adviceFor(id, advice);
  if (!healthy(machine) || !preference) {
    hold('cool:' + id, 60_000);
    return null;
  }
  const load = busy(threads);
  if (
    !count(maxBusy) ||
    load >= Math.min(4, maxBusy) ||
    held.has('cool:' + id) ||
    held.has('start:' + id)
  )
    return null;
  return { id, preference, load };
}

function selectWorker(
  workers: readonly unknown[],
  advice: unknown,
  held: ReadonlySet<string>,
  hold: Hold
) {
  const seen = new Set<string>();
  const candidates = [];
  for (const worker of workers) {
    if (!record(worker)) return null;
    const id = worker['environmentId'];
    if (
      typeof id !== 'string' ||
      !id ||
      seen.has(id) ||
      !count(worker['maxBusy'])
    )
      return null;
    seen.add(id);
    const candidate = candidateFor(worker, id, advice, held, hold);
    if (candidate) candidates.push(candidate);
  }
  return candidates.sort(
    (a, b) => b.preference - a.preference || a.load - b.load
  )[0];
}

function choose(db: Database, input: Record<string, unknown>, now: number) {
  const valid = request(input, now);
  if (!valid) return null;
  const { workers, advice, items, factoryBusy } = valid;
  db.run('DELETE FROM holds WHERE expires <= ?', [now]);
  const held = new Set(
    db
      .query<{ key: string }, []>('SELECT key FROM holds')
      .all()
      .map((row) => row.key)
  );
  const hold = (key: string, ms: number) =>
    db.run('INSERT OR REPLACE INTO holds VALUES (?,?)', [key, now + ms]);
  const selected = selectWorker(workers, advice, held, hold);
  const pending = [...held].filter((key) => key.startsWith('start:')).length;
  if (
    factoryBusy + pending >= 10 ||
    held.has('pace') ||
    items.some((item) => held.has('item:' + String(item)))
  )
    return null;
  if (!selected) return null;
  hold('pace', 30_000);
  hold('start:' + selected.id, 300_000);
  for (const item of items) hold('item:' + String(item), 300_000);
  return selected.id;
}

export function reserve(
  path: string,
  input: unknown,
  now: number
): string | null {
  if (!record(input)) return null;
  const db = new Database(path, { create: true });
  try {
    db.run('PRAGMA busy_timeout=500');
    db.run(
      'CREATE TABLE IF NOT EXISTS holds (key TEXT PRIMARY KEY, expires INTEGER NOT NULL)'
    );
    return db.transaction(() => choose(db, input, now)).immediate();
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const dir = join(homedir(), '.cache', 'factory-admission');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const input: unknown = await Bun.stdin.json();
  const environmentId = reserve(join(dir, 'starts.sqlite'), input, Date.now());
  process.stdout.write(
    JSON.stringify(
      environmentId
        ? { decision: 'launch', environmentId }
        : { decision: 'queue' }
    ) + '\n'
  );
}
