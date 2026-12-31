import type { Clock } from './host-ports';
import {
  failedAttempt,
  type MergeOutcome,
  type MergePlan,
  mergeReport,
  mergeState,
  type PullRequest,
  planMerges,
} from './merge-plan';
import type {
  Backlog,
  MergeAction,
  MergeQueue,
  Pause,
} from './operations-ports';
import { Paused } from './paused';
import { MAX_ATTEMPTS } from './work';
import type { WorkQueue } from './work-ports';

const SETTLE_RETRIES = 5;
const SETTLE_MS = 5000;
const NAMED_CHECKS = 5;

export type MergeQueuePorts = {
  readonly mergeQueue: MergeQueue;
  readonly queue: Pick<WorkQueue, 'failed' | 'triage'>;
  readonly backlog: Pick<Backlog, 'enqueue'>;
  readonly pause: Pick<Pause, 'active'>;
  readonly clock: Clock;
};
type Act = (
  request: PullRequest,
  name: string,
  action: (request: PullRequest) => Promise<MergeAction>
) => Promise<MergeAction>;

async function unpaused(ports: MergeQueuePorts): Promise<void> {
  if (await ports.pause.active())
    throw new Paused('The factory is paused: the merge queue does nothing.');
}

async function readPlan(ports: MergeQueuePorts, merged: string | null) {
  await unpaused(ports);
  const read = await ports.mergeQueue.open();
  const requests = read.requests.filter(({ id }) => id !== merged);
  return {
    errors: read.errors,
    requests,
    plan: planMerges(requests, ports.clock.now()),
  };
}

function isMoving(plan: MergePlan, merged: string | null): boolean {
  const unknown = [...plan.states.values()].includes('unknown');
  return unknown || (merged !== null && plan.merge !== null);
}

async function readSettled(ports: MergeQueuePorts, merged: string | null) {
  let current = await readPlan(ports, merged);
  for (let retry = 0; retry < SETTLE_RETRIES; retry += 1) {
    if (!isMoving(current.plan, merged)) break;
    await ports.clock.sleep(SETTLE_MS);
    current = await readPlan(ports, merged);
  }
  return current;
}

async function confirmEligibility(
  ports: MergeQueuePorts,
  request: PullRequest
) {
  await unpaused(ports);
  const [fresh] = (await ports.mergeQueue.refresh(request.id)).requests;
  const now = ports.clock.now();
  if (
    !fresh ||
    fresh.id !== request.id ||
    fresh.handle !== request.handle ||
    fresh.head !== request.head ||
    (request.autoMerge && !fresh.autoMerge) ||
    mergeState(fresh, now) !== mergeState(request, now)
  )
    throw new Error('eligibility changed');
}

function guarded(ports: MergeQueuePorts, errors: string[]): Act {
  return async (request, name, action) => {
    try {
      await confirmEligibility(ports, request);
    } catch (error) {
      if (error instanceof Paused) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      errors.push(`#${request.id}: ${reason}`);
      return { ok: false, reason, final: false };
    }
    const done = await action(request);
    if (!done.ok) errors.push(`${name} #${request.id}: ${done.reason}`);
    return done;
  };
}

async function autoMergeBehind(
  ports: MergeQueuePorts,
  requests: readonly PullRequest[],
  plan: MergePlan,
  act: Act
) {
  const refused = new Set<string>();
  for (const request of requests) {
    if (plan.states.get(request.id) !== 'behind' || request.autoMerge) continue;
    if (
      !(
        await act(
          request,
          'enable auto-merge',
          ports.mergeQueue.enableAutoMerge
        )
      ).ok
    )
      refused.add(request.id);
  }
  return requests.filter(({ id }) => !refused.has(id));
}

function failureNote(id: string, checks: readonly string[]): string {
  if (checks.length === 0)
    return `Pull request #${id} conflicts with the trunk.`;
  const named = checks.slice(0, NAMED_CHECKS).join(', ');
  const more = checks.length - NAMED_CHECKS;
  return `Pull request #${id} failed its checks: ${named}${more > 0 ? ` and ${more} more` : ''}.`;
}

async function tryAgain(
  ports: MergeQueuePorts,
  item: string,
  note: string
): Promise<void> {
  const attempts = await ports.queue.failed(item, note);
  if (attempts < MAX_ATTEMPTS) await ports.backlog.enqueue(item);
  else await ports.queue.triage(item, `${attempts} pull requests failed`);
}

async function closeFailed(
  ports: MergeQueuePorts,
  requests: readonly PullRequest[],
  plan: MergePlan,
  act: Act
): Promise<readonly string[]> {
  const closed: string[] = [];
  for (const request of requests) {
    const failure = failedAttempt(request, plan.states.get(request.id));
    if (failure === null) continue;
    const note = failureNote(request.id, failure.checks);
    const done = await act(request, 'close', async (found) => {
      await tryAgain(ports, failure.item, note);
      return ports.mergeQueue.close(found, note);
    });
    if (done.ok) closed.push(request.id);
  }
  return closed;
}

async function updateNext(
  ports: MergeQueuePorts,
  start: readonly PullRequest[],
  act: Act
): Promise<string | null> {
  let candidates = start;
  for (let attempt = 0; attempt < start.length; attempt += 1) {
    const next = planMerges(candidates, ports.clock.now()).update;
    if (!next) return null;
    const done = await act(next, 'update', ports.mergeQueue.update);
    if (done.ok) return next.id;
    if (!done.final) return null;
    candidates = candidates.filter(({ id }) => id !== next.id);
  }
  return null;
}

export async function runMergeQueue(
  ports: MergeQueuePorts
): Promise<MergeOutcome> {
  const errors: string[] = [];
  const act = guarded(ports, errors);
  let merged: string | null = null;
  let current = await readSettled(ports, null);
  const ready = current.plan.merge;
  if (
    ready !== null &&
    (await act(ready, 'merge', ports.mergeQueue.merge)).ok
  ) {
    merged = ready.id;
    current = await readSettled(ports, merged);
  }
  errors.push(...current.errors);
  const retried = await closeFailed(ports, current.requests, current.plan, act);
  const open = current.requests.filter(({ id }) => !retried.includes(id));
  const candidates = await autoMergeBehind(ports, open, current.plan, act);
  const updated = await updateNext(ports, candidates, act);
  return {
    merged,
    updated,
    retried,
    ...mergeReport(open, current.plan.states, ports.clock.now()),
    errors,
  };
}
