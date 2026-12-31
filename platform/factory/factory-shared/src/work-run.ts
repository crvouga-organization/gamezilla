import type { Report } from './host-ports';
import { InvalidProposal } from './invalid-proposal';
import type { Pause } from './operations-ports';
import { plain } from './text';
import {
  type Change,
  type Job,
  jobFor,
  jobKey,
  MAX_ATTEMPTS,
  NOTE_LENGTH,
  type Outcome,
  reworded,
  type WorkItem,
} from './work';
import type {
  Branches,
  QueueWorker,
  Reviews,
  Source,
  WorkQueue,
} from './work-ports';

export type WorkPorts = {
  readonly queue: WorkQueue;
  readonly pause: Pick<Pause, 'active'>;
  readonly source: Pick<Source, 'revision'>;
  readonly branches: Branches;
  readonly reviews: Reviews;
  readonly select: (items: readonly WorkItem[]) => WorkItem | undefined;
  readonly validate: (changes: readonly Change[]) => void | Promise<void>;
  readonly worker: QueueWorker;
  readonly started: (outcome: Outcome) => void;
  readonly report: Report;
};

const STOPPED = 'The worker was stopped before it finished';
const WITHDRAWN = 'A prior pull request was closed';

async function stale(f: WorkPorts, job: Job): Promise<boolean> {
  const latest = await f.queue.get(job.item.id);
  return (
    !latest.ready ||
    reworded(job.item, latest) ||
    (await jobKey(job.item, job.base)) !== job.key ||
    (await f.reviews.snapshot())(latest).covered ||
    (await f.pause.active())
  );
}
async function dropped(f: WorkPorts, job: Job): Promise<boolean> {
  if (!(await stale(f, job))) return false;
  f.report(
    `Dropped the result: #${job.item.id} changed, has a pull request, or the factory is paused.`
  );
  return true;
}
async function finish(f: WorkPorts, item: WorkItem, request: string) {
  if (await f.pause.active()) return;
  await f.reviews.mark(request);
  await f.queue.done(item.id);
}
async function earlier(f: WorkPorts, job: Job): Promise<Outcome | undefined> {
  const reference = await f.branches.existing(job);
  if (reference === undefined) return undefined;
  if (await f.reviews.withdrawn(reference))
    return { kind: 'triage', job, reason: WITHDRAWN, final: true };
  return { kind: 'saved', job };
}

export async function candidate(f: WorkPorts): Promise<WorkItem | undefined> {
  if (await f.pause.active()) return undefined;
  const queue = (await f.queue.list()).filter((item) => item.ready);
  if (!queue.length) return undefined;
  const status = await f.reviews.snapshot();
  return f.select(queue.filter((item) => !status(item).covered));
}

export async function prepare(f: WorkPorts): Promise<Outcome> {
  const item = await candidate(f);
  if (!item) return { kind: 'idle' };
  const job = await jobFor(item, await f.source.revision());
  f.report(`Processing #${item.id}`);
  try {
    const kept = await earlier(f, job);
    if (kept) return kept;
    f.started({ kind: 'triage', job, reason: STOPPED });
    const notes = item.attempt ? await f.queue.notes(item.id) : [];
    const changes = await f.worker(job.item, notes);
    await f.validate(changes);
    return { kind: 'proposal', job, changes };
  } catch (error) {
    if (!(error instanceof InvalidProposal)) throw error;
    return { kind: 'triage', job, reason: plain(error.message, NOTE_LENGTH) };
  }
}

async function settle(f: WorkPorts) {
  const status = await f.reviews.snapshot(true);
  for (const item of await f.queue.list()) {
    const owned = item.ready ? status(item).owned : undefined;
    if (owned !== undefined && (await f.queue.get(item.id)).ready)
      await finish(f, item, owned);
  }
}
async function saveBranch(
  f: WorkPorts,
  outcome: Exclude<Outcome, { kind: 'idle' | 'triage' }>
): Promise<string | undefined> {
  if (outcome.kind === 'saved') return f.branches.existing(outcome.job);
  await f.validate(outcome.changes);
  if (await dropped(f, outcome.job)) return undefined;
  return f.branches.save(outcome.job, outcome.changes);
}
async function giveUp(f: WorkPorts, id: string, reason: string) {
  await f.queue.triage(id, plain(reason));
  await f.queue.done(id);
  return reason;
}
async function reject(f: WorkPorts, job: Job, reason: string, final = false) {
  if (await dropped(f, job)) return undefined;
  const { id } = job.item;
  if (final) return giveUp(f, id, reason);
  const attempts = await f.queue.failed(id, plain(reason, NOTE_LENGTH));
  if (attempts >= MAX_ATTEMPTS) return giveUp(f, id, reason);
  f.report(
    `#${id} failed attempt ${attempts} of ${MAX_ATTEMPTS} and stays queued.`
  );
  return undefined;
}

export async function publish(
  f: WorkPorts,
  outcome: Outcome
): Promise<string | undefined> {
  await settle(f);
  if (outcome.kind === 'idle') return undefined;
  const { job } = outcome;
  if (outcome.kind === 'triage')
    return reject(f, job, outcome.reason, outcome.final);
  try {
    const reference = await saveBranch(f, outcome);
    if (reference === undefined || (await dropped(f, job))) return undefined;
    await finish(f, job.item, await f.reviews.open(job, reference));
    return undefined;
  } catch (error) {
    if (!(error instanceof InvalidProposal)) throw error;
    return reject(f, job, error.message);
  }
}

export async function runOnce(f: WorkPorts): Promise<void> {
  const rejected = await publish(f, await prepare(f));
  if (rejected !== undefined) throw new InvalidProposal(rejected);
}
