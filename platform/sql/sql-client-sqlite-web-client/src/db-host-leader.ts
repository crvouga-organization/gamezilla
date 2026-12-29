import { assert } from '@platform/assert-shared/singleton';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { TabChannel } from '@platform/browser-shared/tab-channels';
import type { TabLockOptions } from '@platform/browser-shared/tab-locks';
import type { Timers } from '@platform/clock-shared/types';
import {
  isDbChanged,
  isOwnerChanged,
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
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  awaitRpcResponse,
  createRpcIdFactory,
  leaderLostError,
  responseTxId,
  settleRpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type {
  OwnerRuntime,
  TransportOwnerRuntimeFactory,
} from './owner-runtime';
import {
  unwrapOwnerResponse,
  type WebSqlTransport,
} from './shared-worker-transport';

const VALID_GENERATION = 'leader generation must be a non-negative integer';
const OWNER_GONE = 'Database owner disconnected';

type LeaderTransportArgs = {
  readonly dbName: string;
  readonly timers: Timers;
  readonly tabId: string;
  readonly createOwnerRuntime: TransportOwnerRuntimeFactory;
  readonly onLost?: (error: unknown) => void;
};

class LeaderTransportImpl implements WebSqlTransport {
  private generation = 0;
  pageReleased = false;
  private readonly nextId: () => string;
  private readonly pending = new Map<string, PendingRpc>();
  private readonly changeListeners = new Set<
    (notify: DbChangedNotify) => void
  >();
  private joining: Promise<ConnectResult> | null = null;
  private inLine: AbortController | null = null;
  private ownerRuntime: OwnerRuntime | null = null;
  private rpcChannel: TabChannel | null = null;
  private changedChannel: TabChannel | null = null;
  private releaseLock: (() => void) | null = null;

  constructor(private readonly args: LeaderTransportArgs) {
    assert.nonEmptyString(
      args.dbName,
      'leader transport dbName must be non-empty'
    );
    assert.nonEmptyString(
      args.tabId,
      'leader transport tabId must be non-empty'
    );
    this.nextId = createRpcIdFactory(`lead_${args.tabId}`);
  }

  private mustBeCurrent(generation: number): void {
    if (generation !== this.generation) throw new Error('SQLite page released');
  }

  private async holdLock(options: TabLockOptions): Promise<boolean> {
    const { generation } = this;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    const locks = webTabLocks();
    if (locks === null) return true;
    return new Promise<boolean>((resolve, reject) => {
      locks
        .hold(`db-owner:${this.args.dbName}`, options, (granted) => {
          const isMine = granted && generation === this.generation;
          resolve(isMine);
          if (!isMine) return;
          return new Promise<void>((release) => {
            this.releaseLock = release;
          });
        })
        .catch(reject);
    });
  }

  private hear(notify: DbChangedNotify): void {
    if (notify.origin === this.args.tabId) return;
    for (const listener of this.changeListeners) listener(notify);
  }

  private announce(notify: DbChangedNotify): void {
    this.changedChannel?.post(notify);
    this.hear(notify);
  }

  private async becomeOwner(): Promise<void> {
    const generation = this.generation;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    const { dbName, timers, createOwnerRuntime } = this.args;
    const runtime = createOwnerRuntime({ dbName, timers });
    this.ownerRuntime = runtime;
    runtime.onChanged((notify) => this.announce(notify));
    await runtime.open();
    this.mustBeCurrent(generation);
  }

  private async succeedOwner(): Promise<void> {
    const { generation } = this;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    const inLine = new AbortController();
    this.inLine = inLine;
    try {
      await this.holdLock({ signal: inLine.signal });
      this.mustBeCurrent(generation);
      this.rejectPending(OWNER_GONE);
      const { dbName } = this.args;
      this.rpcChannel?.post({ type: 'owner-changed', dbName });
      await this.becomeOwner();
      this.announce({ type: 'db-changed', dbName: this.args.dbName });
    } catch (error: unknown) {
      if (generation !== this.generation) return;
      this.cancelConnection();
      this.args.onLost?.(error);
    }
  }

  private isOwnRequestId(id: string): boolean {
    const prefix = `lead_${this.args.tabId}_`;
    return id.startsWith(prefix) && /^\d+$/.test(id.slice(prefix.length));
  }

  private abandonLateTx(txId: string): void {
    const { dbName, tabId } = this.args;
    const message: RpcRequest<'rollbackTx'> = {
      id: this.nextId(),
      dbName,
      op: 'rollbackTx',
      payload: { txId },
      origin: tabId,
    };
    if (this.ownerRuntime !== null) {
      void this.ownerRuntime.handleRequest(message);
      return;
    }
    this.rpcChannel?.post({ ...message, from: tabId });
  }

  private async onRpcMessage(message: BrokerToTabMessage): Promise<void> {
    if (isOwnerChanged(message)) {
      this.rejectPending(OWNER_GONE);
      return;
    }
    if (isRpcResponse(message)) {
      if (
        !settleRpcResponse(this.pending, message, this.args.timers) &&
        this.isOwnRequestId(message.id)
      ) {
        const txId = responseTxId(message);
        if (txId !== undefined) this.abandonLateTx(txId);
      }
      return;
    }
    const { dbName, tabId } = this.args;
    const runtime = this.ownerRuntime;
    if (runtime === null || !isRpcRequest(message)) return;
    if (message.from === tabId || message.dbName !== dbName) return;
    const response = await runtime.handleRequest(message);
    this.rpcChannel?.post({ ...response, from: tabId });
  }

  private ensureChannels(): void {
    const { dbName } = this.args;
    assert.nonEmptyString(
      this.args.dbName,
      'leader transport dbName must be non-empty before opening channels'
    );
    const channels = webTabChannels();
    if (channels === null) return;
    this.rpcChannel = channels.open(`db-rpc:${dbName}`);
    this.rpcChannel.listen((message: BrokerToTabMessage) => {
      void this.onRpcMessage(message);
    });
    this.changedChannel = channels.open(`db-changed:${dbName}`);
    this.changedChannel.listen((message: BrokerToTabMessage) => {
      if (isDbChanged(message)) this.hear(message);
    });
  }

  private async join(): Promise<ConnectResult> {
    const { generation } = this;
    try {
      this.ensureChannels();
      const isOwner = await this.holdLock({ ifAvailable: true });
      this.mustBeCurrent(generation);
      if (isOwner) await this.becomeOwner();
      else void this.succeedOwner();
      return { role: isOwner ? 'owner' : 'proxy' };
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

  async disconnect(): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { generation } = this;
    await this.ownerRuntime?.close();
    if (generation === this.generation) this.cancelConnection();
  }

  async request<O extends RpcOp>(
    op: O,
    payload: RpcRequest<O>['payload']
  ): Promise<unknown> {
    assert.nonEmptyString(op, 'leader RPC operation must be non-empty');
    if (this.pageReleased || this.joining === null)
      throw new Error('SQLite page released');
    const { dbName, tabId, timers } = this.args;
    const id = this.nextId();
    const message = { id, dbName, op, payload, origin: tabId };
    if (this.ownerRuntime !== null) {
      const response = await this.ownerRuntime.handleRequest(message);
      return unwrapOwnerResponse(this, op, response);
    }
    return awaitRpcResponse({
      id,
      op,
      pending: this.pending,
      timers,
      send: () => this.rpcChannel?.post({ ...message, from: tabId }),
    });
  }

  onChanged(listener: (notify: DbChangedNotify) => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  leaveOnUnload(): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.pageReleased = true;
    this.cancelConnection();
  }

  private rejectPending(reason: string): void {
    for (const entry of this.pending.values()) {
      this.args.timers.clearTimeout(entry.timerId);
      entry.reject(leaderLostError(reason));
    }
    this.pending.clear();
  }

  private cancelConnection(): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.generation += 1;
    this.joining = null;
    this.inLine?.abort();
    this.rpcChannel?.close();
    this.rpcChannel = null;
    this.changedChannel?.close();
    this.changedChannel = null;
    this.rejectPending('Page released');
    this.ownerRuntime?.release();
    this.ownerRuntime = null;
    this.releaseLock?.();
    this.releaseLock = null;
  }

  isOwner(): boolean {
    return this.ownerRuntime !== null;
  }
}

export function createLeaderTransport(
  args: LeaderTransportArgs
): WebSqlTransport {
  return new LeaderTransportImpl(args);
}
