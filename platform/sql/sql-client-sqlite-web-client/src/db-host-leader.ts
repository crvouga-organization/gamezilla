// @io-wall-ok random
import { assert } from '@platform/assert-shared/singleton';
import { webTabChannels } from '@platform/browser-client/web-tab-channels';
import { webTabLocks } from '@platform/browser-client/web-tab-locks';
import type { TabChannel } from '@platform/browser-shared/tab-channels';
import type { TabLockOptions } from '@platform/browser-shared/tab-locks';
import type { Timers } from '@platform/clock-shared/types';
import {
  isDbChanged,
  isOwnerChanged,
  isOwnerLeft,
  isOwnerReady,
  isRpcRequest,
  isRpcResponse,
} from '@platform/sql-client-sqlite-web-shared/broker-message-guards';
import type {
  ConnectResult,
  DbChangedNotify,
  RpcOp,
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  createRpcIdFactory,
  leaderLostError,
  responseTxId,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import { type HeldLock, holdLivenessLock } from './broker-liveness';
import { createGuestRequests, type GuestRequests } from './guest-requests';
import { createGuestWatch, type GuestWatch } from './guest-watch';
import { createOwnerMail, type OwnerMail } from './owner-mail';
import type {
  OwnerRuntime,
  TransportOwnerRuntimeFactory,
} from './owner-runtime';
import {
  unwrapOwnerResponse,
  type WebSqlTransport,
} from './shared-worker-transport';

const VALID_GENERATION = 'leader generation must be a non-negative integer';
const ASK_AGAIN_MS = 1_000;
const MOST_ASKS = 60;
const ASK_AGAIN = new Error('no owner answered, so ask for the lock again');

type LeaderTransportArgs = {
  readonly dbName: string;
  readonly timers: Timers;
  readonly tabId: string;
  readonly createOwnerRuntime: TransportOwnerRuntimeFactory;
  readonly onLost?: (error: unknown) => void;
};

type Ownership = {
  readonly name: string;
  readonly runtime: OwnerRuntime;
  readonly guests: GuestRequests;
  readonly watch: GuestWatch;
  isReady: boolean;
};

class LeaderTransportImpl implements WebSqlTransport {
  private generation = 0;
  pageReleased = false;
  private readonly nextId: () => string;
  private readonly mail: OwnerMail;
  private readonly changeListeners = new Set<
    (notify: DbChangedNotify) => void
  >();
  private joining: Promise<ConnectResult> | null = null;
  private inLine: AbortController | null = null;
  private own: Ownership | null = null;
  private question: string | null = null;
  private rpcChannel: TabChannel | null = null;
  private changedChannel: TabChannel | null = null;
  private releaseLock: (() => void) | null = null;
  private liveness: HeldLock | null = null;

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
    this.mail = createOwnerMail(args.timers);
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
    const name = crypto.randomUUID();
    const own: Ownership = {
      name,
      runtime,
      guests: createGuestRequests(runtime),
      watch: createGuestWatch({ locks: webTabLocks(), timers, runtime }),
      isReady: false,
    };
    this.own = own;
    runtime.onChanged((notify) => this.announce(notify));
    await runtime.open();
    this.mustBeCurrent(generation);
    own.isReady = true;
    this.mail.ownerIs({
      name,
      deliver: (request) => void this.askMyself(runtime, request),
    });
    this.rpcChannel?.post({ type: 'owner-ready', dbName, owner: name });
  }

  private async askMyself(
    runtime: OwnerRuntime,
    request: RpcRequest
  ): Promise<void> {
    this.hearAnswer(await runtime.handleRequest(request));
  }

  private async askInLine(
    generation: number,
    mayAskAgain: boolean
  ): Promise<boolean> {
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    this.mustBeCurrent(generation);
    const { timers } = this.args;
    const inLine = new AbortController();
    this.inLine = inLine;
    const askAgain = mayAskAgain
      ? timers.setTimeout(() => {
          if (!this.mail.hasOwner()) inLine.abort(ASK_AGAIN);
        }, ASK_AGAIN_MS)
      : null;
    try {
      await this.holdLock({ signal: inLine.signal });
      return true;
    } catch (error: unknown) {
      if (inLine.signal.reason !== ASK_AGAIN) throw error;
      return false;
    } finally {
      if (askAgain !== null) timers.clearTimeout(askAgain);
    }
  }

  private async waitInLine(generation: number): Promise<void> {
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    for (let asks = 1; asks < MOST_ASKS; asks += 1)
      if (await this.askInLine(generation, true)) return;
    await this.askInLine(generation, false);
  }

  private async succeedOwner(): Promise<void> {
    const { generation } = this;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    try {
      await this.waitInLine(generation);
      this.mustBeCurrent(generation);
      const { dbName } = this.args;
      this.rpcChannel?.post({ type: 'owner-changed', dbName });
      await this.becomeOwner();
      this.announce({ type: 'db-changed', dbName });
    } catch (error: unknown) {
      if (generation !== this.generation) return;
      this.cancelConnection(error);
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
    if (this.own !== null) {
      void this.own.runtime.handleRequest(message);
      return;
    }
    this.rpcChannel?.post({ ...message, from: tabId });
  }

  private lookForOwner(): void {
    const { dbName, tabId } = this.args;
    this.question = this.nextId();
    assert.nonEmptyString(this.question, 'a search for the owner has an id');
    this.rpcChannel?.post({
      id: this.question,
      dbName,
      op: 'heartbeat',
      payload: {},
      from: tabId,
    });
  }

  private ownerIs(owner: string): void {
    assert.nonEmptyString(owner, 'an owner has a name');
    this.question = null;
    this.mail.ownerIs({
      name: owner,
      deliver: (request) => this.rpcChannel?.post({ ...request, to: owner }),
    });
  }

  private hearAnswer(response: RpcResponse): void {
    const { id, from } = response;
    if (id === this.question && from !== undefined) this.ownerIs(from);
    if (this.mail.hear(response) || !this.isOwnRequestId(id)) return;
    const txId = responseTxId(response);
    if (txId !== undefined) this.abandonLateTx(txId);
  }

  private async serveGuest(own: Ownership, request: RpcRequest): Promise<void> {
    const { dbName, tabId } = this.args;
    if (request.from === tabId || request.dbName !== dbName) return;
    const isForMe =
      request.to === undefined
        ? own.isReady || request.op !== 'heartbeat'
        : request.to === own.name;
    if (!isForMe) return;
    await own.guests.serve(request, (response) => {
      this.rpcChannel?.post({ ...response, from: own.name });
      own.watch.answered(request, response);
    });
  }

  private async onRpcMessage(message: unknown): Promise<void> {
    const { own } = this;
    if (isRpcResponse(message)) this.hearAnswer(message);
    else if (isOwnerLeft(message))
      this.mail.ownerLeft(message.owner, message.unsettled);
    else if (own !== null) {
      if (isRpcRequest(message)) await this.serveGuest(own, message);
    } else if (isOwnerReady(message)) this.ownerIs(message.owner);
    else if (isOwnerChanged(message)) {
      this.mail.ownerGone();
      this.lookForOwner();
    }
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
    this.rpcChannel.listen((message: unknown) => {
      void this.onRpcMessage(message);
    });
    this.changedChannel = channels.open(`db-changed:${dbName}`);
    this.changedChannel.listen((message: unknown) => {
      if (!isDbChanged(message)) return;
      if (this.own === null && !this.mail.hasOwner()) this.lookForOwner();
      this.hear(message);
    });
  }

  private async showLife(): Promise<void> {
    const { generation } = this;
    assert.nonNegativeInteger(generation, VALID_GENERATION);
    const liveness = await holdLivenessLock(
      webTabLocks(),
      `db-guest:${this.args.dbName}`
    );
    if (generation !== this.generation) liveness?.release();
    this.mustBeCurrent(generation);
    this.liveness = liveness;
  }

  private async join(): Promise<ConnectResult> {
    const { generation } = this;
    try {
      this.ensureChannels();
      const isOwner = await this.holdLock({ ifAvailable: true });
      this.mustBeCurrent(generation);
      if (isOwner) await this.becomeOwner();
      else {
        await this.showLife();
        this.lookForOwner();
        void this.succeedOwner();
      }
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

  async handOver(): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { generation } = this;
    await this.own?.guests.finish();
    if (generation === this.generation) await this.disconnect();
  }

  async disconnect(): Promise<void> {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    const { generation } = this;
    this.own?.guests.turnAway();
    await this.own?.runtime.close();
    if (generation === this.generation) this.cancelConnection();
  }

  async request<O extends RpcOp>(
    op: O,
    payload: RpcRequest<O>['payload']
  ): Promise<unknown> {
    assert.nonEmptyString(op, 'leader RPC operation must be non-empty');
    if (this.pageReleased || this.joining === null)
      throw new Error('SQLite page released');
    const { dbName, tabId } = this.args;
    const id = this.nextId();
    const message = {
      ...{ id, dbName, op, payload, origin: tabId, from: tabId },
      ...(this.liveness !== null ? { liveness: this.liveness.name } : {}),
    };
    if (this.own?.isReady === true) {
      const response = await this.own.runtime.handleRequest(message);
      return unwrapOwnerResponse(this, op, response);
    }
    return this.mail.ask(message);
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

  private sayGoodbye(): void {
    if (this.own?.isReady !== true) return;
    const { name, guests } = this.own;
    this.rpcChannel?.post({
      type: 'owner-left',
      dbName: this.args.dbName,
      owner: name,
      unsettled: guests.unsettled(),
    });
  }

  private cancelConnection(
    reason: unknown = leaderLostError('Page released')
  ): void {
    assert.nonNegativeInteger(this.generation, VALID_GENERATION);
    this.generation += 1;
    this.joining = null;
    this.inLine?.abort();
    this.sayGoodbye();
    this.rpcChannel?.close();
    this.rpcChannel = null;
    this.changedChannel?.close();
    this.changedChannel = null;
    this.question = null;
    this.mail.giveUp(reason);
    this.own?.watch.stop();
    this.own?.runtime.release();
    this.own = null;
    this.liveness?.release();
    this.liveness = null;
    this.releaseLock?.();
    this.releaseLock = null;
  }

  isOwner(): boolean {
    return this.own !== null;
  }
}

export function createLeaderTransport(
  args: LeaderTransportArgs
): WebSqlTransport {
  return new LeaderTransportImpl(args);
}
