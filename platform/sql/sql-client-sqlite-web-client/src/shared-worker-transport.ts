// @io-wall-ok random
import { assert } from '@platform/assert-shared/singleton';
import { joinSharedWorker } from '@platform/browser-client/web-tab-workers';
import type { TabLocks } from '@platform/browser-shared/tab-locks';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import {
  isDbChanged,
  isRpcRequest,
  isRpcResponse,
} from '@platform/sql-client-sqlite-web-shared/broker-message-guards';
import type {
  BrokerToTabMessage,
  ConnectResult,
  DbChangedNotify,
  PendingRpc,
  RpcOp,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  awaitRpcResponse,
  CONNECT_HANDSHAKE_ATTEMPTS,
  CONNECT_HANDSHAKE_TIMEOUT_MS,
  createRpcIdFactory,
  HEARTBEAT_INTERVAL_MS,
  isLeaderLostError,
  isRpcTimeoutError,
  leaderLostError,
  responseTxId,
  settleRpcResponse,
  unwrapRpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  SQL_DB_HOST_PROTOCOL_VERSION,
  sqlDbHostPageLockPrefix,
  sqlDbHostSharedWorkerName,
} from '@platform/sql-client-sqlite-web-shared/sql-db-host-protocol';
import { workerScriptLoadError } from '@platform/sql-client-sqlite-web-shared/worker-script-load-error';
import {
  defaultLocks,
  type HeldLock,
  holdLivenessLock,
  liveBrokerSuccessor,
} from './broker-liveness';
import { createGuestRequests, type GuestRequests } from './guest-requests';
import type {
  OwnerRuntime,
  TransportOwnerRuntimeFactory,
} from './owner-runtime';

export type WebSqlTransport = {
  readonly pageReleased: boolean;
  connect: () => Promise<ConnectResult>;
  handOver: () => Promise<void>;
  disconnect: () => Promise<void>;
  leaveOnUnload: () => void;
  request: <O extends RpcOp>(
    op: O,
    payload: RpcRequest<O>['payload']
  ) => Promise<unknown>;
  onChanged: (listener: (notify: DbChangedNotify) => void) => () => void;
  isOwner: () => boolean;
};

const VALID_GENERATION = 'transport generation must be valid';
const UNANSWERED_BEATS = 2;

export function unwrapOwnerResponse(
  transport: Pick<WebSqlTransport, 'pageReleased'>,
  op: RpcOp,
  response: RpcResponse
): unknown {
  try {
    return unwrapRpcResponse(response);
  } catch (error) {
    if (transport.pageReleased && op === 'query' && isLeaderLostError(error))
      throw new Error('SQLite page released', { cause: error });
    throw error;
  }
}

type SharedWorkerTransportArgs = {
  readonly dbName: string;
  readonly logger: Logger;
  readonly timers: Timers;
  readonly workerUrl: string;
  readonly createOwnerRuntimeFn: TransportOwnerRuntimeFactory;
  readonly protocolVersion?: number;
  readonly locks?: TabLocks | null;
  readonly onLost?: (error: unknown) => void;
};

type Ownership = {
  readonly runtime: OwnerRuntime;
  readonly guests: GuestRequests;
};

class SharedWorkerTransport implements WebSqlTransport {
  private generation = 0;
  pageReleased = false;
  private readonly originId = crypto.randomUUID();
  private readonly protocolVersion: number;
  private readonly locks: TabLocks | null;
  private readonly nextId = createRpcIdFactory('sw');
  private readonly pending = new Map<string, PendingRpc>();
  private readonly changeListeners = new Set<
    (notify: DbChangedNotify) => void
  >();
  private joining: Promise<ConnectResult> | null = null;
  private worker: SharedWorker | null = null;
  private port: MessagePort | null = null;
  private own: Ownership | null = null;
  private readonly closing = new Set<Ownership>();
  private heartbeatTimer: unknown = null;
  private unansweredBeats = 0;
  private ownWork = 0;
  private successor = 0;
  private liveness: HeldLock | null = null;

  constructor(private readonly args: SharedWorkerTransportArgs) {
    assert.nonEmptyString(
      args.dbName,
      'shared worker dbName must be non-empty'
    );
    assert.nonEmptyString(
      args.workerUrl,
      'shared worker URL must be non-empty'
    );
    this.locks = args.locks === undefined ? defaultLocks() : args.locks;
    this.protocolVersion = args.protocolVersion ?? SQL_DB_HOST_PROTOCOL_VERSION;
  }

  private post(message: BrokerToTabMessage): void {
    this.port?.postMessage(message);
  }

  private tellBroker<O extends 'disconnect' | 'heartbeat'>(
    op: O,
    payload: RpcRequest<O>['payload']
  ): void {
    const { dbName } = this.args;
    this.post({ id: this.nextId(), dbName, op, payload });
  }

  private mustBeCurrent(generation: number): void {
    if (generation !== this.generation) throw new Error('SQLite page released');
  }

  private hear(notify: DbChangedNotify): void {
    if (notify.origin === this.originId) return;
    for (const listener of this.changeListeners) listener(notify);
  }

  private announce(notify: DbChangedNotify): void {
    this.post(notify);
    this.hear(notify);
  }

  private takeOwnership(): OwnerRuntime {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { dbName, timers, createOwnerRuntimeFn } = this.args;
    if (this.own !== null) return this.own.runtime;
    const runtime = createOwnerRuntimeFn({ dbName, timers });
    runtime.onChanged((notify) => this.announce(notify));
    this.own = { runtime, guests: createGuestRequests(runtime) };
    return runtime;
  }

  private async dropOwnership(): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { own } = this;
    if (own === null) return;
    own.guests.turnAway();
    this.own = null;
    this.closing.add(own);
    await own.runtime.close();
  }

  private async succeedOwner(): Promise<void> {
    const { dbName, logger } = this.args;
    const runtime = this.takeOwnership();
    try {
      await runtime.open();
    } catch (error: unknown) {
      if (this.own?.runtime === runtime)
        logger.warn('failed to take over the database', { dbName, error });
    }
  }

  private abandonLateTx(txId: string): void {
    const { dbName } = this.args;
    this.post({
      id: this.nextId(),
      dbName,
      op: 'rollbackTx',
      payload: { txId },
      origin: this.originId,
    });
  }

  private async onMessage(message: BrokerToTabMessage): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.unansweredBeats = 0;
    if (isDbChanged(message)) this.hear(message);
    else if (isRpcResponse(message)) {
      if (!settleRpcResponse(this.pending, message, this.args.timers)) {
        const txId = responseTxId(message);
        if (txId !== undefined) this.abandonLateTx(txId);
      }
    } else if (isRpcRequest(message)) await this.onRpcRequest(message);
  }

  private async onRpcRequest(request: RpcRequest): Promise<void> {
    const { id, op, dbName } = request;
    if (dbName !== this.args.dbName) return;
    if (op === 'becomeOwner') await this.succeedOwner();
    else if (op === 'releaseOwner') await this.dropOwnership();
    else {
      await this.own?.guests.serve(request, (response) => this.post(response));
      return;
    }
    this.post({ id, ok: true, result: null });
  }

  private rejectAllPending(error: Error): void {
    for (const [, entry] of this.pending) {
      this.args.timers.clearTimeout(entry.timerId);
      entry.reject(error);
    }
    this.pending.clear();
  }

  private releaseLiveness(): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.liveness?.release();
    this.liveness = null;
  }

  private ask<T>(
    op: RpcOp,
    payload: RpcRequest['payload'],
    timeoutMs?: number
  ): Promise<T> {
    const { dbName, timers } = this.args;
    const id = this.nextId();
    return awaitRpcResponse<T>({
      id,
      op,
      pending: this.pending,
      timers,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      send: () => this.post({ id, dbName, op, payload, origin: this.originId }),
    });
  }

  private async openBrokerPort(
    generation: number,
    successor: number
  ): Promise<ConnectResult> {
    assert.nonNegativeInteger(
      generation,
      'handshake generation must be non-negative'
    );
    assert.nonNegativeInteger(
      successor,
      'broker successor must be non-negative'
    );
    this.releaseLiveness();
    const name = sqlDbHostSharedWorkerName(this.protocolVersion, successor);
    const liveness = await holdLivenessLock(
      this.locks,
      sqlDbHostPageLockPrefix(name)
    );
    if (generation !== this.generation) liveness?.release();
    this.mustBeCurrent(generation);
    this.liveness = liveness;
    this.successor = successor;
    this.worker = joinSharedWorker(this.args.workerUrl, name);
    this.worker.onerror = (event) => {
      this.rejectAllPending(workerScriptLoadError(event));
    };
    this.port = this.worker.port;
    this.port.onmessage = (event: MessageEvent<BrokerToTabMessage>) => {
      if (generation === this.generation) void this.onMessage(event.data);
    };
    this.port.start();
    return this.ask(
      'connect',
      liveness === null ? {} : { liveness: liveness.name },
      CONNECT_HANDSHAKE_TIMEOUT_MS
    );
  }

  private abandonBrokerPort(): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.port?.close();
    this.port = null;
    if (this.worker !== null) this.worker.onerror = null;
    this.worker = null;
    this.releaseLiveness();
  }

  private async attemptBrokerHandshake(
    generation: number,
    successor: number
  ): Promise<
    { ok: true; result: ConnectResult } | { ok: false; error: unknown }
  > {
    try {
      return {
        ok: true,
        result: await this.openBrokerPort(generation, successor),
      };
    } catch (error: unknown) {
      const { dbName, logger } = this.args;
      logger.warn('no answer from the database broker', {
        dbName,
        successor,
        error,
      });
      if (generation === this.generation) this.abandonBrokerPort();
      return { ok: false, error };
    }
  }

  private async handshakeWithBroker(
    generation: number
  ): Promise<ConnectResult> {
    const first = await liveBrokerSuccessor(this.locks, this.protocolVersion);
    for (let attempt = 1; attempt < CONNECT_HANDSHAKE_ATTEMPTS; attempt++) {
      const outcome = await this.attemptBrokerHandshake(
        generation,
        first + attempt - 1
      );
      if (outcome.ok) return outcome.result;
      const retryable =
        isRpcTimeoutError(outcome.error) && generation === this.generation;
      if (!retryable) throw outcome.error;
    }
    const finalOutcome = await this.attemptBrokerHandshake(
      generation,
      first + CONNECT_HANDSHAKE_ATTEMPTS - 1
    );
    if (finalOutcome.ok) return finalOutcome.result;
    throw finalOutcome.error;
  }

  private async beat(): Promise<void> {
    const { generation } = this;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    this.unansweredBeats += 1;
    const newest = await liveBrokerSuccessor(this.locks, this.protocolVersion);
    if (generation !== this.generation) return;
    if (this.unansweredBeats > UNANSWERED_BEATS || newest > this.successor) {
      const lost = leaderLostError('Database broker gone');
      this.cancelConnection(lost);
      this.args.onLost?.(lost);
    } else this.tellBroker('heartbeat', {});
  }

  private async join(): Promise<ConnectResult> {
    const { generation } = this;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    try {
      const result = await this.handshakeWithBroker(generation);
      this.mustBeCurrent(generation);
      if (result.role === 'owner') await this.takeOwnership().open();
      this.mustBeCurrent(generation);
      this.heartbeatTimer = this.args.timers.setInterval(
        () => void this.beat(),
        HEARTBEAT_INTERVAL_MS
      );
      return result;
    } catch (error: unknown) {
      if (generation === this.generation) this.cancelConnection();
      throw error;
    }
  }

  async connect(): Promise<ConnectResult> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    if (this.pageReleased) throw new Error('SQLite page released');
    this.joining ??= this.join();
    return this.joining;
  }

  async handOver(): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { generation } = this;
    await this.own?.guests.finish();
    if (generation === this.generation) await this.disconnect();
  }

  async disconnect(): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { generation } = this;
    await this.dropOwnership();
    if (generation === this.generation) this.cancelConnection();
  }

  leaveOnUnload(): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.pageReleased = true;
    this.cancelConnection();
  }

  private cancelConnection(reason = new Error('SQLite page released')): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.generation += 1;
    this.joining = null;
    this.args.timers.clearInterval(this.heartbeatTimer);
    this.rejectAllPending(reason);
    if (this.own !== null) this.closing.add(this.own);
    this.own = null;
    const left = [...this.closing];
    this.closing.clear();
    for (const { runtime } of left) runtime.release();
    const { dbName } = this.args;
    const goodbye = {
      unsettled: left.flatMap(({ guests }) => guests.unsettled()),
    };
    if (this.ownWork > 0) this.post({ type: 'db-changed', dbName, goodbye });
    this.tellBroker('disconnect', goodbye);
    this.abandonBrokerPort();
  }

  async request<O extends RpcOp>(
    op: O,
    payload: RpcRequest<O>['payload']
  ): Promise<unknown> {
    if (this.pageReleased || this.joining === null)
      throw new Error('SQLite page released');
    if (this.own === null || this.pending.size > 0)
      return this.ask(op, payload);
    this.ownWork += 1;
    const response = await this.own.runtime.handleRequest({
      id: this.nextId(),
      dbName: this.args.dbName,
      op,
      payload,
      origin: this.originId,
    });
    this.ownWork -= 1;
    assert.nonNegativeInteger(this.ownWork, 'own work must be counted');
    return unwrapOwnerResponse(this, op, response);
  }

  onChanged(listener: (notify: DbChangedNotify) => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  isOwner(): boolean {
    return this.own !== null;
  }
}

export function createSharedWorkerTransport(
  args: SharedWorkerTransportArgs
): WebSqlTransport {
  return new SharedWorkerTransport(args);
}

export { canUseSharedWorker } from './warm-web-sql-client';
