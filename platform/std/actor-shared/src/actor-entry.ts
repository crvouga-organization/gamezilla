import type { Clock } from '@platform/clock-shared/types';
import {
  type ActorDefinition,
  type ActorEntry,
  envelope,
  readyFrame,
} from './actor-protocol';

export const MAX_ACTOR_PENDING = 128;

export function actorEntry<I, O, E>(
  definition: ActorDefinition<I, O, E>
): ActorEntry {
  return (port, clock) => {
    const handle = definition.create();
    const jobs = new Map<number, AbortController>();
    let chain = Promise.resolve();
    let last = 0;
    function stop() {
      for (const controller of jobs.values()) controller.abort();
      jobs.clear();
      port.close();
    }
    async function run(id: number, input: unknown, signal: AbortSignal) {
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
    }
    port.listen((raw) => {
      const msg = envelope(raw);
      if (!msg) return stop();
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
      chain = chain
        .then(() => run(msg.id, msg.data, controller.signal))
        .catch(stop);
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
