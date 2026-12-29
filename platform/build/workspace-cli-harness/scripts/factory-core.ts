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
  triage: (id: number) => Result<unknown>;
};
export type Storage = {
  existing: (job: Job) => Result<string | undefined>;
  save: (job: Job, changes: Change[]) => Result<string | undefined>;
};
export type Reviews = {
  snapshot: () => Result<(task: Task) => Review>;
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
async function prepare(f: Factory, job: Job): Promise<string | undefined> {
  try {
    const saved = await f.storage.existing(job);
    if (saved) {
      if (f.reviews.checkSaved) await f.reviews.checkSaved(saved);
      return saved;
    }
    const changes = await f.work(job.task);
    await f.validate(changes);
    if (await dropped(f, job)) return undefined;
    return await f.storage.save(job, changes);
  } catch (error) {
    if (!(error instanceof InvalidProposal)) throw error;
    if (await dropped(f, job)) return undefined;
    await f.queue.triage(job.task.number);
    await f.queue.done(job.task.number);
    throw error;
  }
}
export async function sweep(f: Factory) {
  if (await f.paused()) return;
  const queue = (await f.queue.list()).filter((task) => task.ready);
  if (!queue.length) return;
  const status = await f.reviews.snapshot();
  const candidates: Task[] = [];
  for (const task of queue) {
    const review = status(task);
    if (review.owned !== undefined) {
      if ((await f.queue.get(task.number)).ready)
        await finish(f, task, review.owned);
      return;
    }
    if (!review.covered) candidates.push(task);
  }
  const task = f.select(candidates);
  if (!task) return;
  const base = await f.revision();
  const job = { task, base, key: f.key(task, base) };
  f.report(`Processing #${task.number}`);
  const reference = await prepare(f, job);
  if (reference === undefined || (await dropped(f, job))) return;
  const id = await f.reviews.publish(job, reference);
  await finish(f, task, id);
}
