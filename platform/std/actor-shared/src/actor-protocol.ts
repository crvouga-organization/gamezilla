import type { Clock, Timers } from '@platform/clock-shared/types';

const ACTOR_PROTOCOL_VERSION = 1;

export function readyFrame(name: string) {
  return { kind: 'ready', id: ACTOR_PROTOCOL_VERSION, data: name };
}

export function isReadyFrame(
  msg: NonNullable<ReturnType<typeof envelope>>,
  name: string
) {
  return (
    msg.kind === 'ready' &&
    msg.id === ACTOR_PROTOCOL_VERSION &&
    msg.data === name
  );
}

export type ActorPort = {
  readonly post: (value: unknown, transfer?: readonly Transferable[]) => void;
  readonly listen: (
    receive: (value: unknown) => void,
    fail: (error: Error) => void
  ) => void;
  readonly close: () => void;
};

export type ActorHost = (name: string) => ActorPort | null;

export type ActorContext<E> = {
  readonly signal: AbortSignal;
  readonly emit: (event: E) => void;
};

export type ActorRuntime<E> = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly signal: AbortSignal;
  readonly publish: (event: E) => boolean;
};

export type ActorDefinition<I, O, E = never> = {
  readonly name: string;
  readonly input: (value: unknown) => value is I;
  readonly output: (value: unknown) => value is O;
  readonly concurrency?: number;
  readonly transferOutput?: (output: O) => readonly Transferable[];
  readonly event?: (value: unknown) => value is E;
  readonly create: (
    runtime?: ActorRuntime<E>
  ) => (input: I, context: ActorContext<E>) => O | Promise<O>;
};

export type ActorRef<I, O, E = never> = {
  readonly ask: (
    input: I,
    options?: {
      readonly signal?: AbortSignal;
      readonly onEvent?: (event: E) => void;
    }
  ) => Promise<O>;
  readonly subscribe: (listener: (event: E) => void) => () => void;
  readonly stop: () => void;
  readonly pending: () => number;
  readonly remote: boolean;
};

export type ActorEntry = (
  port: ActorPort,
  clock?: Clock,
  timers?: Timers
) => void;

export function envelope(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    value.id < 1 ||
    !('kind' in value) ||
    typeof value.kind !== 'string'
  )
    return null;
  return {
    id: value.id,
    kind: value.kind,
    data: 'data' in value ? value.data : undefined,
  };
}

export function localPorts(
  schedule?: (deliver: () => void) => void
): readonly [ActorPort, ActorPort] {
  type Inbox = {
    receive?: (value: unknown) => void;
    fail?: (error: Error) => void;
  };
  const client: Inbox = {};
  const server: Inbox = {};
  function endpoint(own: Inbox, other: Inbox): ActorPort {
    return {
      listen(receive, fail) {
        own.receive = receive;
        own.fail = fail;
      },
      post(value, transfer) {
        const copy = transfer
          ? structuredClone(value, { transfer: [...transfer] })
          : structuredClone(value);
        const deliver = () =>
          void Promise.resolve()
            .then(() => other.receive?.(copy))
            .catch(() => {
              own.fail?.(new Error('Local actor delivery failed'));
            });
        if (schedule) schedule(deliver);
        else deliver();
      },
      close() {
        delete own.receive;
        delete own.fail;
        other.fail?.(new Error('Actor port closed'));
      },
    };
  }
  return [endpoint(client, server), endpoint(server, client)];
}
