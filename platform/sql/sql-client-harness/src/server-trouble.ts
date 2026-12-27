import { AsyncLocalStorage } from 'node:async_hooks';
import { assert } from '@platform/assert-shared/singleton';
import { interceptSql } from '@platform/sql-client-shared/fault-injecting-sql-client';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Turnstile } from './turnstile';

export type Serve = (url: string, init?: RequestInit) => Promise<Response>;

export type ServerStop =
  | [statement: number]
  | [commit: number, phase: 'after-commit'];

export function isServerStop(args: readonly unknown[]): boolean {
  const [at, phase] = args;
  return (
    typeof at === 'number' &&
    Number.isSafeInteger(at) &&
    at > 0 &&
    (args.length === 1 || (args.length === 2 && phase === 'after-commit'))
  );
}

export type ServerTrouble = {
  readonly watch: (sql: SqlClient) => SqlClient;
  readonly over: (serve: Serve) => Serve;
  readonly during: <T>(work: () => Promise<T>) => Promise<T>;
  readonly stopAt: (...args: ServerStop) => void;
  readonly calm: () => void;
  readonly isExpected: () => boolean;
};

class ServerStopped extends Error {
  getResponse(): Response {
    return new Response(null, { status: 500 });
  }
}

const STOPS = {
  statement: { action: 'serverStops', args: (at: number) => [at] },
  'after-commit': {
    action: 'serverStops',
    phase: 'after-commit',
    args: (at: number) => [at, 'after-commit'],
  },
} as const;

export function createServerTrouble(args: {
  readonly turnstile: Turnstile;
  readonly faults: FaultRecorder;
  readonly struck: () => void;
  readonly restart: () => Promise<void>;
}): ServerTrouble {
  const { turnstile } = args;
  const stops = createFaultSlot<keyof typeof STOPS>(args.faults);
  const transaction = new AsyncLocalStorage<true>();
  const calls = new AsyncLocalStorage<{ stopped: boolean }>();
  const visit = (point: keyof typeof STOPS): void => {
    const call = calls.getStore();
    if (call?.stopped === true)
      throw new ServerStopped('the server has stopped');
    stops.offer(`serverStops:${point}`, [STOPS[point]]);
    const stop = stops.take(stops.pending() === point);
    if (stop === null) return;
    stop.fire();
    if (call !== undefined) call.stopped = true;
    args.struck();
    throw new ServerStopped('the server stopped');
  };
  const during = async <T>(work: () => Promise<T>): Promise<T> => {
    const call = { stopped: false };
    const settled = await calls.run(call, () => Promise.allSettled([work()]));
    if (call.stopped) {
      await args.restart();
      throw new TypeError('the server closed the connection');
    }
    const [outcome] = settled;
    if (outcome.status === 'rejected') throw outcome.reason;
    return outcome.value;
  };
  return {
    watch: (sql) =>
      interceptSql(
        sql,
        async (batch, run, operation) => {
          if (operation !== 'connect' && !transaction.getStore())
            await turnstile.pause();
          for (const _query of batch) visit('statement');
          return operation === 'transaction'
            ? transaction.run(true, run)
            : run();
        },
        () => visit('after-commit')
      ),
    over: (serve) => (url, init) => during(() => serve(url, init)),
    during,
    stopAt: (...stop) => {
      assert.ok(isServerStop(stop), 'valid statement or commit position');
      const [at, point = 'statement'] = stop;
      assert.positiveInteger(at, 'statements are counted from one');
      stops.expect(point, STOPS[point], at);
    },
    calm: stops.calm,
    isExpected: () => stops.pending() !== null,
  };
}

type RequestFailure = 'refused' | 'never-arrives' | 'answer-is-lost';
type RequestFault = { readonly kind: RequestFailure; readonly at: number };

const BEFORE_ACK = { phase: 'before-ack' } as const;

export function createRequestTrouble(args: {
  readonly faults: FaultRecorder;
  readonly action: string;
  readonly device?: string;
  readonly struck: () => void;
  readonly refuse?: () => Response;
}) {
  const { faults, action, device, refuse } = args;
  const slot = createFaultSlot<RequestFailure>(faults);
  const choice = (kind: RequestFailure, at: number) => [
    device === undefined ? { kind, at } : { device, kind, at },
  ];
  return {
    expect({ kind, at }: RequestFault) {
      assert.positiveInteger(at, 'requests are counted from one');
      assert.ok(
        kind !== 'refused' || refuse !== undefined,
        'request can be refused'
      );
      slot.expect(
        kind,
        {
          action,
          args: (position) => choice(kind, position),
          ...(kind === 'answer-is-lost' && BEFORE_ACK),
        },
        at
      );
    },
    calm: slot.calm,
    isExpected: () => slot.pending() !== null,
    async send(serve: () => Promise<Response>): Promise<Response> {
      const at = faults.count(device ?? action);
      if (at !== undefined) {
        faults.visit(action, choice('never-arrives', at), false);
        if (refuse) faults.visit(action, choice('refused', at), false);
      }
      const failure = slot.take();
      if (failure !== null && failure.value !== 'answer-is-lost') {
        failure.fire();
        args.struck();
        if (failure.value === 'refused' && refuse) return refuse();
        throw new TypeError('the request never arrived');
      }
      const answer = await serve();
      if (at !== undefined)
        faults.visit(action, choice('answer-is-lost', at), false, BEFORE_ACK);
      if (failure !== null) {
        failure.fire();
        args.struck();
        throw new TypeError('the answer was lost');
      }
      return answer;
    },
  };
}
