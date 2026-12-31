import { expect, test } from 'bun:test';
import { createGuestRequests } from '@platform/sql-client-sqlite-web-client/guest-requests';
import type {
  RpcOp,
  RpcRequest,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  leaderLostError,
  serializeError,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import { settle } from './fake-browser';

function openDesk() {
  const works = new Map<string, () => void>();
  const refusals = new Map<string, (reason: Error) => void>();
  const beginnings = new Map<string, () => void>();
  const transaction = { end: (): void => undefined };
  const answered: string[] = [];
  let whenQuiet: Promise<void> = Promise.resolve();
  const desk = createGuestRequests({
    handleRequest: ({ id }, onBegin = () => undefined) =>
      new Promise((resolve) => {
        works.set(id, () => resolve({ id, ok: true, result: null }));
        refusals.set(id, (reason) =>
          resolve({ id, ok: false, error: serializeError(reason) })
        );
        beginnings.set(id, onBegin);
      }),
    settled: () => whenQuiet,
  });
  return {
    desk,
    answered,
    ask: (op: RpcOp, id: string = op): void => {
      const request: RpcRequest = { id, dbName: 'app', op, payload: {} };
      void desk.serve(request, (response) => answered.push(response.id));
    },
    carryOut: async (id: string): Promise<void> => {
      works.get(id)?.();
      await settle();
    },
    begin: (id: string): void => beginnings.get(id)?.(),
    refuse: async (id: string, reason: Error): Promise<void> => {
      refusals.get(id)?.(reason);
      await settle();
    },
    begun: () => [...works.keys()],
    openTransaction: (): void => {
      whenQuiet = new Promise((resolve) => {
        transaction.end = resolve;
      });
    },
    endTransaction: async (): Promise<void> => {
      whenQuiet = Promise.resolve();
      transaction.end();
      await settle();
    },
  };
}

function leaving(desk: ReturnType<typeof openDesk>['desk']) {
  const state = { isOver: false };
  void desk.finish().then(() => {
    state.isOver = true;
  });
  return state;
}

test('a page that hands over finishes what it accepted and begins nothing new', async () => {
  const { desk, answered, ask, begin, carryOut, begun } = openDesk();
  ask('run', 'accepted');
  begin('accepted');
  const left = leaving(desk);
  ask('run', 'late');
  await settle();
  expect(begun()).toEqual(['accepted']);
  expect(left.isOver).toBe(false);
  expect(desk.unsettled()).toEqual(['accepted']);

  await carryOut('accepted');
  expect(answered).toEqual(['accepted']);
  expect(left.isOver).toBe(true);
  expect(desk.unsettled()).toEqual([]);
});

test('a page that hands over lets the transaction of another page end', async () => {
  const { desk, answered, ask, carryOut, openTransaction, endTransaction } =
    openDesk();
  openTransaction();
  const left = leaving(desk);
  await settle();
  ask('txRun');
  await carryOut('txRun');
  expect(answered).toEqual(['txRun']);
  expect(left.isOver).toBe(false);

  ask('commitTx');
  await endTransaction();
  expect(left.isOver).toBe(false);
  await carryOut('commitTx');
  expect(answered).toEqual(['txRun', 'commitTx']);
  expect(left.isOver).toBe(true);
});

test('a page that is turned away leaves no answer', async () => {
  const { desk, answered, ask, begun } = openDesk();
  desk.turnAway();
  ask('query');
  await settle();
  expect(begun()).toEqual([]);
  expect(answered).toEqual([]);
  expect(desk.unsettled()).toEqual([]);
});

// regression: a-leaving-tab-called-waiting-saves-begun
test('a page that leaves names only what it may have carried out', async () => {
  const { desk, ask, begin } = openDesk();
  ask('run', 'begun');
  ask('run', 'in line');
  ask('resetDatabase', 'reset');
  begin('begun');
  await settle();
  expect(desk.unsettled()).toEqual(['begun', 'reset']);
});

test('a save that was never begun gets no answer from an owner that is gone', async () => {
  const { desk, answered, ask, begin, refuse } = openDesk();
  ask('run', 'begun');
  ask('run', 'in line');
  ask('run', 'wrong');
  begin('begun');
  await refuse('begun', leaderLostError());
  await refuse('in line', leaderLostError());
  await refuse('wrong', new Error('no such table'));
  expect(answered).toEqual(['begun', 'wrong']);
  expect(desk.unsettled()).toEqual([]);
});
