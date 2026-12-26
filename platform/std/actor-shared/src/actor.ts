import { assert } from '@platform/assert-shared/singleton';
import { actorEntry, MAX_ACTOR_PENDING } from './actor-entry';
import {
  type ActorDefinition,
  type ActorHost,
  type ActorPort,
  type ActorRef,
  envelope,
  isReadyFrame,
  localPorts,
} from './actor-protocol';

export { actorEntry, MAX_ACTOR_PENDING } from './actor-entry';
export type {
  ActorContext,
  ActorDefinition,
  ActorEntry,
  ActorHost,
  ActorPort,
  ActorRef,
  ActorRuntime,
} from './actor-protocol';

type Prepare = (name: string) => void;
const runtime: { host?: ActorHost; prepare?: Prepare } = {};

export function prepareActor(name: string): void {
  runtime.prepare?.(name);
}

export function installActorHost(
  host: ActorHost,
  prepare?: Prepare
): () => void {
  if (runtime.host) throw new Error('Actor host already installed');
  runtime.host = host;
  if (prepare) runtime.prepare = prepare;
  return () => {
    if (runtime.host !== host) return;
    delete runtime.host;
    delete runtime.prepare;
  };
}

type Job<O, E> = {
  readonly resolve: (output: O) => void;
  readonly reject: (error: Error) => void;
  readonly detach: () => void;
  readonly onEvent: ((event: E) => void) | undefined;
  cancelled: boolean;
};

export type ActorOptions = {
  readonly capacity?: number;
  readonly host?: ActorHost;
};

function local<I, O, E>(definition: ActorDefinition<I, O, E>): ActorPort {
  const [caller, worker] = localPorts();
  actorEntry(definition)(worker);
  return caller;
}

class Reference<I, O, E> implements ActorRef<I, O, E> {
  private sequence = 0;
  private ready = false;
  private stopped = false;
  private readonly jobs = new Map<number, Job<O, E>>();
  private readonly listeners = new Set<(event: E) => void>();
  constructor(
    private readonly definition: Omit<ActorDefinition<I, O, E>, 'create'>,
    private readonly port: ActorPort,
    private readonly capacity: number,
    readonly remote: boolean
  ) {
    port.listen(this.receive, this.fail);
  }
  readonly pending = () => this.jobs.size;
  readonly stop = () => this.fail(new Error('Actor stopped'));
  private readonly fail = (error: Error) => {
    if (this.stopped) return;
    this.stopped = true;
    for (const job of this.jobs.values()) {
      job.detach();
      job.reject(error);
    }
    this.jobs.clear();
    this.listeners.clear();
    this.port.close();
  };
  readonly subscribe = (listener: (event: E) => void) => {
    if (this.stopped) throw new Error('Actor stopped');
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private readonly receive = (raw: unknown) => {
    if (this.stopped) return;
    try {
      const msg = envelope(raw);
      if (!msg) throw new Error('Invalid actor frame');
      if (!this.ready && isReadyFrame(msg, this.definition.name)) {
        this.ready = true;
        return;
      }
      if (!this.ready) throw new Error('Unexpected actor reply');
      this.route(msg);
    } catch (error) {
      this.fail(
        error instanceof Error ? error : new Error('Actor protocol failure')
      );
    }
  };
  private route(msg: NonNullable<ReturnType<typeof envelope>>) {
    if (msg.kind === 'publication') {
      this.publish(undefined, msg.data);
      if (!this.stopped) this.port.post({ kind: 'ack', id: msg.id });
      return;
    }
    const job = this.jobs.get(msg.id);
    if (!job) throw new Error('Unexpected actor reply');
    this.deliver(job, msg);
  }
  private deliver(
    job: Job<O, E>,
    msg: NonNullable<ReturnType<typeof envelope>>
  ) {
    if (msg.kind === 'event') return this.publish(job, msg.data);
    if (msg.kind === 'failure' && typeof msg.data === 'string')
      job.reject(new Error(msg.data));
    else if (msg.kind === 'result' && this.definition.output(msg.data))
      job.resolve(msg.data);
    else throw new Error('Invalid actor reply');
    job.detach();
    this.jobs.delete(msg.id);
  }
  private publish(job: Job<O, E> | undefined, data: unknown) {
    if (job?.cancelled) return;
    if (!this.definition.event?.(data)) throw new Error('Invalid actor event');
    job?.onEvent?.(data);
    for (const listener of this.listeners) listener(data);
  }
  readonly ask: ActorRef<I, O, E>['ask'] = (input, options) =>
    new Promise<O>((resolve, reject) => {
      if (this.stopped) throw new Error('Actor stopped');
      if (this.jobs.size >= this.capacity)
        throw new Error('Actor mailbox full');
      const signal = options?.signal;
      signal?.throwIfAborted();
      const id = ++this.sequence;
      const cancel = () => {
        job.cancelled = true;
        reject(signal?.reason);
        try {
          this.port.post({ kind: 'cancel', id });
        } catch {
          this.stop();
        }
      };
      const job: Job<O, E> = {
        resolve,
        reject,
        cancelled: false,
        onEvent: options?.onEvent,
        detach: () => signal?.removeEventListener('abort', cancel),
      };
      this.jobs.set(id, job);
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        this.port.post({ kind: 'ask', id, data: input });
      } catch (error) {
        job.detach();
        this.jobs.delete(id);
        reject(error);
      }
    });
}

export function openActor<I, O, E = never>(
  definition: ActorDefinition<I, O, E>,
  options: ActorOptions = {}
): ActorRef<I, O, E> {
  assert.nonEmptyString(definition.name, 'actor name required');
  const capacity = options.capacity ?? MAX_ACTOR_PENDING;
  if (
    !Number.isSafeInteger(capacity) ||
    capacity < 1 ||
    capacity > MAX_ACTOR_PENDING
  )
    throw new RangeError('Invalid actor capacity');
  const port = (options.host ?? runtime.host)?.(definition.name);
  return new Reference(
    definition,
    port ?? local(definition),
    capacity,
    port != null
  );
}

export function openRemoteActor<I, O, E = never>(
  contract: Omit<ActorDefinition<I, O, E>, 'create'>
): ActorRef<I, O, E> | null {
  assert.nonEmptyString(contract.name, 'actor name required');
  try {
    const port = runtime.host?.(contract.name);
    return port ? new Reference(contract, port, MAX_ACTOR_PENDING, true) : null;
  } catch {
    return null;
  }
}
