import { transactionPrograms } from '@platform/sql-client-shared/statements';
import { txPreemptedError } from '@platform/sql-client-sqlite-shared/preemption';
import type { SqlLane } from '@platform/sql-client-sqlite-shared/sql-lanes';
import type { ActiveTx, OwnerHandlerDeps } from './owner-handlers';
import type { BeginTxResult, RpcRequest, RpcResponse } from './rpc';
import { sqlFromWire } from './sql-wire';

function hasField<K extends string>(
  value: unknown,
  key: K
): value is Record<K, unknown> {
  return typeof value === 'object' && value !== null && key in value;
}

function requestOrigin(request: RpcRequest): string | undefined {
  return request.origin ?? request.from;
}

function beginTxLane(payload: unknown): SqlLane {
  if (!hasField(payload, 'priority')) return 'transaction';
  if (payload.priority === 'foreground') return 'foreground-transaction';
  if (payload.priority === 'read') return 'read';
  return 'transaction';
}

function backgroundTxActive(deps: OwnerHandlerDeps): boolean {
  const active = deps.getActiveTx();
  return active !== null && active.lane !== 'foreground-transaction';
}

async function preemptBackgroundTx(deps: OwnerHandlerDeps): Promise<void> {
  if (!backgroundTxActive(deps)) return;
  await deps.abortActiveTx(txPreemptedError());
}

function queueBeginTx(
  deps: OwnerHandlerDeps,
  request: RpcRequest,
  lane: SqlLane
): Promise<BeginTxResult> {
  return new Promise<BeginTxResult>((resolveBegin, rejectBegin) => {
    void deps
      .runExclusive(async () => {
        try {
          const c = await deps.ensureOpen();
          const id = deps.nextTxId();
          const gate = Promise.withResolvers<void>();
          deps.setTxGate(gate.promise);
          const bypass = deps.createBypassClient(c);
          let begin: Promise<unknown> | undefined;
          if (bypass !== c) {
            begin = bypass.run(sqlFromWire({ sql: 'BEGIN', values: [] }));
            void begin.catch(() => undefined);
          } else {
            await c.run(sqlFromWire({ sql: 'BEGIN', values: [] }));
          }
          const origin = requestOrigin(request);
          const activeTx: ActiveTx = {
            txId: id,
            client: bypass,
            lane,
            ...(begin !== undefined ? { begin } : {}),
            ...(origin !== undefined ? { origin } : {}),
            idleTimerId: null,
            resolveGate: gate.resolve,
            rejectGate: gate.reject,
          };
          deps.setActiveTx(activeTx);
          deps.touchTxIdle(activeTx);
          resolveBegin({
            txId: id,
            ...(transactionPrograms.has(bypass) && { supportsProgram: true }),
            ...(activeTx.client.runBatch && { supportsRunBatch: true }),
          });
          await deps.getTxGate();
        } catch (error: unknown) {
          rejectBegin(error);
          throw error;
        }
      }, lane)
      .catch(rejectBegin);
  });
}

export async function handleBeginTx(
  deps: OwnerHandlerDeps,
  request: RpcRequest
): Promise<RpcResponse> {
  const lane: SqlLane = beginTxLane(request.payload);
  if (lane === 'foreground-transaction') {
    deps.beginForegroundTxWait();
    try {
      const pending = queueBeginTx(deps, request, lane);
      if (backgroundTxActive(deps)) await preemptBackgroundTx(deps);
      const result = await pending;
      return { id: request.id, ok: true, result };
    } finally {
      deps.endForegroundTxWait();
    }
  }
  if (deps.getForegroundTxWaiting() > 0) await deps.waitForForegroundTxIdle();
  const result = await queueBeginTx(deps, request, lane);
  return { id: request.id, ok: true, result };
}
