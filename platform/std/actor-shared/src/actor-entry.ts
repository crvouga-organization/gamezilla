import type { Clock } from '@platform/clock-shared/types';
import {
  type ActorDefinition,
  type ActorEntry,
  type ActorPort,
  envelope,
  readyFrame,
} from './actor-protocol';

export const MAX_ACTOR_PENDING = 128;

function publications<E>(
  port: ActorPort,
  valid?: (value: unknown) => value is E
) {
  const lifetime = new AbortController();
  let sent = 0;
  let busy = false;
  function publish(data: E) {
    if (busy || lifetime.signal.aborted) return false;
    if (!valid?.(data)) throw new Error('Invalid actor publication');
    busy = true;
    port.post({ kind: 'publication', id: ++sent, data });
    return true;
  }
  function acknowledge(id: number) {
    if (!busy || id !== sent) return false;
    busy = false;
    return true;
  }
  return { lifetime, publish, acknowledge };
}

type RequestTask = () => Promise<void>;

function mailbox(concurrency: number, stop: () => void) {
  if (
    !Number.isSafeInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > MAX_ACTOR_PENDING
  )
    throw new RangeError('Invalid actor concurrency');
  const waiting: (() => void)[] = [];
  let active = 0;
  async function processTask(task: RequestTask) {
    if (active === concurrency)
      await new Promise<void>((grant) => waiting.push(grant));
    else active++;
    try {
      await Promise.resolve().then(task);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }
  return (task: RequestTask) => void processTask(task).catch(stop);
}

export function actorEntry<I, O, E>(
  definition: ActorDefinition<I, O, E>
): ActorEntry {
  return (port, clock, timers) => {
    const { lifetime, publish, acknowledge } = publications(
      port,
      definition.event
    );
    const handle = definition.create(
      clock && timers
        ? { clock, timers, signal: lifetime.signal, publish }
        : undefined
    );
    const jobs = new Map<number, AbortController>();
    const submit = mailbox(definition.concurrency ?? 1, stop);
    let last = 0;
    function stop() {
      lifetime.abort();
      for (const controller of jobs.values()) controller.abort();
      jobs.clear();
      port.close();
    }
    const run = runner({ port, definition, handle, jobs, clock });
    port.listen((raw) => {
      const msg = envelope(raw);
      if (!msg) return stop();
      if (msg.kind === 'ack') return acknowledge(msg.id) ? undefined : stop();
      if (msg.kind === 'cancel') {
        jobs.get(msg.id)?.abort();
        return;
      }
      if (
        msg.kind !== 'ask' ||
        msg.id <= last ||
        jobs.size >= MAX_ACTOR_PENDING
      )
        return stop();
      last = msg.id;
      const controller = new AbortController();
      jobs.set(msg.id, controller);
      submit(() => run(msg.id, msg.data, controller.signal));
    }, stop);
    port.post(readyFrame(definition.name));
  };
}

function resultFrame(
  id: number,
  data: unknown,
  start: number | undefined,
  clock?: Clock
) {
  const executionMs =
    clock && start !== undefined ? clock.now() - start : undefined;
  return { kind: 'result', id, data, executionMs };
}

function failureFrame(id: number, error: unknown) {
  const data = error instanceof Error ? error.message : 'Actor failed';
  return { kind: 'failure', id, data };
}

function runner<I, O, E>({
  port,
  definition,
  handle,
  jobs,
  clock,
}: {
  port: ActorPort;
  definition: ActorDefinition<I, O, E>;
  handle: ReturnType<ActorDefinition<I, O, E>['create']>;
  jobs: Map<number, AbortController>;
  clock: Clock | undefined;
}) {
  return async function run(id: number, input: unknown, signal: AbortSignal) {
    const emit = (data: E) => {
      if (signal.aborted || !jobs.has(id)) return;
      if (!definition.event?.(data)) throw new Error('Invalid actor event');
      port.post({ kind: 'event', id, data });
    };
    try {
      signal.throwIfAborted();
      if (!definition.input(input)) throw new Error('Invalid actor input');
      const start = clock?.now();
      const data = await handle(input, { signal, emit });
      signal.throwIfAborted();
      if (!definition.output(data)) throw new Error('Invalid actor result');
      port.post(
        resultFrame(id, data, start, clock),
        definition.transferOutput?.(data)
      );
    } catch (error) {
      if (jobs.has(id)) port.post(failureFrame(id, error));
    } finally {
      jobs.delete(id);
    }
  };
}
