export type Task = {
  number: number;
  title: string;
  body: string | null;
  ready: boolean;
  close: boolean;
};
export type Change = { path: string; content: string };
export type Job = { task: Task; base: string; key: string };
type Review = { covered: boolean; owned?: number };
export type Source = {
  files: () => Result<Set<string>>;
  read: (path: string) => Result<string>;
  search: (text: string) => Result<readonly string[]>;
};
type Result<T> = T | Promise<T>;
export type Queue = {
  list: () => Result<Task[]>;
  get: (id: number) => Result<Task>;
  done: (id: number) => Result<unknown>;
  triage: (id: number, reason: string) => Result<unknown>;
};
export type Outcome =
  | { kind: 'idle' }
  | { kind: 'saved'; job: Job }
  | { kind: 'proposal'; job: Job; changes: Change[] }
  | { kind: 'triage'; job: Job; reason: string };
export type Storage = {
  existing: (job: Job) => Result<string | undefined>;
  save: (job: Job, changes: Change[]) => Result<string | undefined>;
};
export type Reviews = {
  snapshot: (owners?: boolean) => Result<(task: Task) => Review>;
  publish: (job: Job, reference: string) => Result<number>;
  checkSaved?: (reference: string) => Promise<void>;
  mark: (id: number) => Result<unknown>;
};
export type Factory = {
  queue: Queue;
  paused: () => Result<boolean>;
  revision: () => Result<string>;
  storage: Storage;
  reviews: Reviews;
  key: (task: Task, base: string) => string;
  select: (tasks: readonly Task[]) => Task | undefined;
  work: (task: Task) => Promise<Change[]>;
  validate: (changes: Change[]) => Result<void>;
  report: (message: string) => void;
};
export class InvalidProposal extends Error {}

function changed(before: Task, after: Task) {
  return (
    before.number !== after.number ||
    before.title !== after.title ||
    before.body !== after.body ||
    before.close !== after.close
  );
}
async function stale(f: Factory, job: Job): Promise<boolean> {
  const latest = await f.queue.get(job.task.number);
  return (
    !latest.ready ||
    changed(job.task, latest) ||
    f.key(latest, job.base) !== job.key ||
    (await f.reviews.snapshot())(latest).covered ||
    (await f.paused())
  );
}
async function dropped(f: Factory, job: Job): Promise<boolean> {
  if (!(await stale(f, job))) return false;
  f.report(
    `Dropped the result: #${job.task.number} changed, has a pull request, or the factory is paused.`
  );
  return true;
}
async function finish(f: Factory, task: Task, id: number) {
  if (await f.paused()) return;
  await f.reviews.mark(id);
  await f.queue.done(task.number);
}
async function saved(f: Factory, job: Job): Promise<boolean> {
  const reference = await f.storage.existing(job);
  if (reference === undefined) return false;
  if (f.reviews.checkSaved) await f.reviews.checkSaved(reference);
  return true;
}
export async function candidate(f: Factory): Promise<Task | undefined> {
  if (await f.paused()) return undefined;
  const queue = (await f.queue.list()).filter((task) => task.ready);
  if (!queue.length) return undefined;
  const status = await f.reviews.snapshot();
  return f.select(queue.filter((item) => !status(item).covered));
}
export async function prepare(f: Factory): Promise<Outcome> {
  const task = await candidate(f);
  if (!task) return { kind: 'idle' };
  const base = await f.revision();
  const job = { task, base, key: f.key(task, base) };
  f.report(`Processing #${task.number}`);
  try {
    if (await saved(f, job)) return { kind: 'saved', job };
    const changes = await f.work(job.task);
    await f.validate(changes);
    return { kind: 'proposal', job, changes };
  } catch (error) {
    if (!(error instanceof InvalidProposal)) throw error;
    return { kind: 'triage', job, reason: error.message };
  }
}
async function settle(f: Factory) {
  const status = await f.reviews.snapshot(true);
  for (const task of await f.queue.list()) {
    const owned = task.ready ? status(task).owned : undefined;
    if (owned !== undefined && (await f.queue.get(task.number)).ready)
      await finish(f, task, owned);
  }
}
async function store(
  f: Factory,
  outcome: Exclude<Outcome, { kind: 'idle' | 'triage' }>
): Promise<string | undefined> {
  if (outcome.kind === 'saved') return f.storage.existing(outcome.job);
  await f.validate(outcome.changes);
  if (await dropped(f, outcome.job)) return undefined;
  return f.storage.save(outcome.job, outcome.changes);
}
async function reject(f: Factory, job: Job, reason: string) {
  if (await dropped(f, job)) return undefined;
  await f.queue.triage(job.task.number, reason);
  await f.queue.done(job.task.number);
  return reason;
}
export async function publish(
  f: Factory,
  outcome: Outcome
): Promise<string | undefined> {
  await settle(f);
  if (outcome.kind === 'idle') return undefined;
  const { job } = outcome;
  if (outcome.kind === 'triage') return reject(f, job, outcome.reason);
  try {
    const reference = await store(f, outcome);
    if (reference === undefined || (await dropped(f, job))) return undefined;
    await finish(f, job.task, await f.reviews.publish(job, reference));
    return undefined;
  } catch (error) {
    if (!(error instanceof InvalidProposal)) throw error;
    return reject(f, job, error.message);
  }
}
export async function sweep(f: Factory) {
  const rejected = await publish(f, await prepare(f));
  if (rejected !== undefined) throw new InvalidProposal(rejected);
}
