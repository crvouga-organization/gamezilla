import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { isMessageEnvelope } from '@platform/message-shared/message';
import { MAX_PENDING_OUTBOUND_COMMANDS } from '@platform/room-shared/bounds';
import type { ClientRoomStorage } from '@platform/room-shared/core-storage';
import { newCommandId } from '@platform/room-shared/ids';
import type { ClientTransport } from '@platform/room-shared/transport';
import type {
  RoomActor,
  RoomCommand,
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  type ServerToClientWire,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import type { ClientCore } from './room-client-core';
import {
  applyDispatch,
  commandsAtRisk,
  createClientCore,
} from './room-client-core';
import type { RoomClientPersist } from './room-client-persist';
import { createRoomClientPersist } from './room-client-persist';
import type { RoomClientConfig, RoomStateActor } from './room-client-protocol';
import {
  OFFLINE_STATUS,
  type RoomStatus,
  readable,
  waitForReady,
} from './room-readable';
import {
  type CommandReceipt,
  Receipts,
  refused,
  type WaitOptions,
} from './room-receipt';

export { OFFLINE_STATUS, type RoomStatus, readable } from './room-readable';
export type {
  CommandReceipt,
  CommandResult,
  WaitOptions,
} from './room-receipt';

import type { WireEnv } from './room-client-wire';
import {
  applyCommitted,
  applyRejected,
  applyWelcome,
  commandFrame,
  commandFrames,
  connectTransport,
  freeSpaceOnDevice,
  syncFrame,
} from './room-client-wire';
import { RoomInbox } from './room-inbox';
import { OptimisticEffectSession } from './room-optimistic-effects';
import type { createReadmission } from './room-readmission';
import { restoreRoom } from './room-replay.actor';
import { RoomSignalSubscriptions } from './room-signal-subscriptions';
import { createRoomRetries, type SyncRetry } from './room-sync-retry';

export type { RoomClientConfig } from './room-client-protocol';

const EMPTY_ROSTER: readonly RoomActor[] = Object.freeze([]);

export class RoomClient<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> {
  static async open<
    S2 extends RoomState,
    C2 extends RoomCommandPayload,
    E2 extends RoomEvent,
    I2,
  >(
    config: RoomClientConfig<S2, C2, E2, I2>
  ): Promise<RoomClient<S2, C2, E2, I2>> {
    const r = new RoomClient(config);
    await restoreRoom(r.core, config.storage, config.timers, r.inbox);
    r.captureStatus();
    r.attachTransport();
    connectTransport(config.transport, config.onError);
    freeSpaceOnDevice(config.storage, config.onError);
    return r;
  }

  whenReady(options?: WaitOptions): Promise<void> {
    return waitForReady(this.status, this.timers, options);
  }

  private readonly core: ClientCore<S, C, E, Identity>;
  private readonly inbox: RoomInbox | null;
  private readonly persist: RoomClientPersist;
  private readonly env: WireEnv<S, C, E, Identity>;
  private readonly storage: ClientRoomStorage;
  private transport: ClientTransport;
  private readmission: ReturnType<typeof createReadmission>;
  private syncRetry: SyncRetry;
  private readonly onError: ((err: RoomError | Error) => void) | undefined;
  private readonly clock: Clock;
  private readonly timers: Timers;
  private readonly createId: CreateId;
  private readonly random: Random | undefined;
  private readonly prepareCommand: RoomClientConfig<
    S,
    C,
    E,
    Identity
  >['prepareCommand'];
  private readonly prepareSignal: RoomClientConfig<
    S,
    C,
    E,
    Identity
  >['prepareSignal'];
  private currentStatus: RoomStatus = OFFLINE_STATUS;
  private readonly subscribers = new Set<() => void>();
  private readonly signals = new RoomSignalSubscriptions();
  private readonly receipts = new Receipts(() => this.sendWaiting());
  private actors: readonly RoomActor[] = EMPTY_ROSTER;
  private readonly listen = (fn: () => void) => {
    if (!this.destroyed) this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  };
  readonly state = readable(() => this.core.display, this.listen);
  readonly confirmed = readable(() => this.core.committed, this.listen);
  readonly roster = readable(() => this.actors, this.listen);
  readonly status = readable(() => this.currentStatus, this.listen);
  readonly unconfirmed = readable(() => [...this.core.queue], this.listen);
  readonly history = readable(() => {
    const core = this.core;
    if (core.logView === null) core.logView = core.entries.slice();
    return core.logView;
  }, this.listen);
  readonly diagnostics = {
    pendingIds: () => this.core.queue.map((command) => command.id),
    sequence: () => this.core.lastSeq,
  };
  readonly persistence = {
    flush: () => this.persist.flush(),
    load: () => this.loadRecovery(),
    save: (payload: RoomCommandPayload) => this.saveRecovery(payload),
  };
  readonly live = this.signals.channel((payload) => this.sendLive(payload));

  private hasRoster = false;
  private commandsPerFrame = 1;
  private lastError: RoomError | Error | null = null;
  private readonly onClose: (() => void) | undefined;
  private destroyed = false;
  private unsubTransport: (() => void) | null = null;
  private unsubHandlers: (() => void) | null = null;

  private constructor(config: RoomClientConfig<S, C, E, Identity>) {
    assert.defined(config.storage, 'RoomClient requires storage');
    assert.defined(config.transport, 'RoomClient requires transport');
    assert.defined(config.clock, 'RoomClient requires clock');
    assert.defined(config.timers, 'RoomClient requires timers');
    this.onClose = config.onClose;
    this.storage = config.storage;
    this.transport = config.transport;
    this.onError = config.onError;
    this.clock = config.clock;
    this.timers = config.timers;
    this.createId = config.createId;
    this.random = config.random;
    this.prepareCommand = config.prepareCommand;
    this.prepareSignal = config.prepareSignal;
    const retries = this.createRetries(config.transport);
    this.readmission = retries.readmission;
    this.syncRetry = retries.syncRetry;
    const handlers = config.effectHandlers ?? [];
    const effects =
      handlers.length === 0
        ? null
        : new OptimisticEffectSession(
            config.topic,
            config.clock,
            handlers,
            (args) => {
              this.submitCommand(args.payload);
            }
          );
    this.core = createClientCore({
      module: config.module,
      identity: config.identity,
      effects,
    });
    this.persist = createRoomClientPersist({
      storage: config.storage,
      readQueue: () => commandsAtRisk(this.core),
      onError: (err) => {
        this.reportError(err);
        this.notify();
      },
    });
    this.env = {
      core: this.core,
      receipts: this.receipts,
      persist: this.persist,
      sendSync: () => this.sendSync(),
      flushOutbound: () => this.flushOutbound(),
      readmit: () => this.readmission.ask(),
      reportError: (err) => this.reportError(err),
      notify: () => this.notify(),
    };
    this.inbox = this.createInbox(config.stateActor);
    this.captureStatus();
  }

  private createInbox(actor: RoomStateActor | undefined) {
    const { identity, effects } = this.core;
    if (!actor || typeof identity !== 'string') return null;
    if (typeof actor === 'string' && effects !== null) return null;
    return new RoomInbox({
      name: typeof actor === 'string' ? actor : actor.name,
      registry: typeof actor === 'string' ? null : actor.registry,
      seat: typeof actor === 'string' ? () => null : actor.seat,
      clock: this.clock,
      identity,
      env: this.env,
      timers: this.timers,
      local: (frame) => this.applyWire(frame),
      welcomed: (before) => this.afterWelcome(before),
    });
  }

  private loadRecovery() {
    return this.persist.run(async () => {
      const saved = await this.storage.loadLiveState();
      return saved !== null && saved.atSeq <= this.core.lastSeq ? saved : null;
    }, 'read');
  }

  private saveRecovery(payload: RoomCommandPayload): Promise<boolean> {
    const display = this.core.display;
    const atSeq = this.core.lastSeq;
    return this.persist.run(async () => {
      if (
        this.destroyed ||
        display !== this.core.display ||
        atSeq !== this.core.lastSeq
      )
        return false;
      return this.storage.replaceLiveState(atSeq, payload);
    }, 'write');
  }

  private captureStatus(): void {
    assert.defined(this.transport, 'RoomClient transport must be initialized');
    const prev = this.currentStatus;
    const isConnected = !this.destroyed && this.transport.isConnected;
    const isSynced = !this.destroyed && this.core.synced;
    const hasRoster = !this.destroyed && this.hasRoster;
    const hasSyncedState = this.core.hasSyncedState;
    if (
      prev.isConnected === isConnected &&
      prev.isSynced === isSynced &&
      prev.hasRoster === hasRoster &&
      prev.hasSyncedState === hasSyncedState &&
      prev.lastError === this.lastError &&
      prev.closed === this.destroyed
    )
      return;
    this.currentStatus = {
      isConnected,
      isSynced,
      hasRoster,
      hasSyncedState,
      lastError: this.lastError,
      closed: this.destroyed,
    };
  }

  private notify(): void {
    this.captureStatus();
    for (const fn of [...this.subscribers]) {
      if (this.subscribers.has(fn)) fn();
    }
  }

  private reportError(err: RoomError | Error): void {
    assert.defined(err, 'RoomClient.reportError requires an error');
    this.lastError = err;
    this.onError?.(err);
  }

  private createRetries(transport: ClientTransport) {
    return createRoomRetries({
      clock: this.clock,
      timers: this.timers,
      isPending: () =>
        !this.destroyed && !this.core.synced && this.transport.isConnected,
      sendSync: () => this.sendSync(),
      reconnect: transport.reconnect?.bind(transport),
      random: this.random,
    });
  }

  reconnect(): void {
    if (this.destroyed) return;
    this.syncRetry.cancel();
    this.transport.reconnect?.();
  }

  replaceTransport(transport: ClientTransport): void {
    assert.defined(transport, 'replaceTransport requires transport');
    if (this.destroyed) throw new Error('RoomClient is destroyed');
    if (transport === this.transport) return;
    this.syncRetry.cancel();
    this.inbox?.reset();
    this.unsubTransport?.();
    this.unsubHandlers?.();
    this.transport.destroy();
    this.transport = transport;
    this.core.hasSyncedState = this.core.synced && this.core.hasSyncedState;
    this.core.synced = false;
    this.actors = EMPTY_ROSTER;
    this.hasRoster = false;
    this.lastError = null;
    const retries = this.createRetries(transport);
    this.readmission = retries.readmission;
    this.syncRetry = retries.syncRetry;
    this.attachTransport();
    this.notify();
    connectTransport(transport, this.onError);
  }

  private attachTransport(): void {
    assert.defined(this.transport, 'attachTransport requires transport');
    this.unsubTransport = this.transport.subscribe((raw) => {
      this.onWire(raw);
    });
    this.unsubHandlers = this.transport.onHandlers({
      onOpen: () => {
        this.hasRoster = false;
        this.syncRetry.pause();
        this.sendSync();
        this.notify();
      },
      onClose: () => {
        this.inbox?.reset();
        this.syncRetry.connectionClosed();
        this.hasRoster = false;
        this.core.synced = false;
        this.notify();
      },
      onError: (err) => {
        this.reportError(err instanceof Error ? err : new Error(String(err)));
        this.notify();
      },
    });
  }

  private sendSync(): void {
    this.transport.sendJson(syncFrame(this.core));
    this.syncRetry.arm();
  }

  private flushOutbound(): void {
    if (!this.transport.isConnected || !this.core.synced) return;
    for (const frame of commandFrames(
      this.core.queue,
      this.commandsPerFrame,
      this.clock.now()
    ))
      this.transport.sendJson(frame);
    if (this.receipts.areAwaited()) this.sendWaiting();
  }

  sendWaiting(): void {
    this.transport.sendWaiting?.();
  }

  private onWire(raw: unknown): void {
    assert.defined(this.core, 'RoomClient.onWire requires an initialized core');
    if (this.destroyed) return;
    const msg = parseServerToClientWire(raw);
    if (msg === null) return;
    if (msg.kind === ROOM_WIRE_KIND.welcome)
      this.commandsPerFrame = msg.commandsPerFrame ?? 1;
    if (this.inbox) this.inbox.receive(msg);
    else this.applyWire(msg);
  }

  private applyWire(msg: ServerToClientWire): void {
    assert.ok(!this.destroyed, 'closed rooms cannot apply frames');
    switch (msg.kind) {
      case ROOM_WIRE_KIND.signal:
        if (this.core.synced) this.signals.publish(msg.payload);
        return;
      case ROOM_WIRE_KIND.roster:
        this.actors = msg.clients;
        this.hasRoster = true;
        this.notify();
        return;
      case ROOM_WIRE_KIND.welcome:
        return this.onWelcomeWire(msg);
      case ROOM_WIRE_KIND.committed:
        applyCommitted(this.env, msg);
        return;
      case ROOM_WIRE_KIND.rejected:
        return this.onRejectedWire(msg);
      default:
        return;
    }
  }

  private onWelcomeWire(
    msg: Extract<ServerToClientWire, { kind: typeof ROOM_WIRE_KIND.welcome }>
  ): void {
    const beforeSeq = this.core.lastSeq;
    applyWelcome(this.env, msg);
    this.afterWelcome(beforeSeq);
  }

  private afterWelcome(beforeSeq: number): void {
    if (this.core.synced) {
      this.syncRetry.cancel();
      this.readmission.admitted();
    } else if (this.core.lastSeq > beforeSeq) {
      this.syncRetry.noteProgress();
    }
  }

  private onRejectedWire(
    msg: Extract<ServerToClientWire, { kind: typeof ROOM_WIRE_KIND.rejected }>
  ): void {
    if (!applyRejected(this.env, msg)) return;
    if (msg.commandId === '__welcome__' && !this.core.synced) {
      this.syncRetry.arm();
    } else if (msg.commandId.startsWith('signal:')) {
      this.signals.reject(msg.commandId, msg.error);
    }
  }

  command(payload: C): CommandReceipt {
    if (this.destroyed)
      return refused({ type: ROOM_ERROR_TYPE.conflict, reason: 'room closed' });
    const prepared =
      this.prepareCommand === undefined
        ? payload
        : this.prepareCommand(this.state.read(), payload, this.currentStatus);
    return prepared === null
      ? refused({
          type: ROOM_ERROR_TYPE.conflict,
          reason: 'command unavailable',
        })
      : this.submitCommand(prepared);
  }

  private submitCommand(payload: RoomCommandPayload): CommandReceipt {
    if (this.destroyed)
      return refused({ type: ROOM_ERROR_TYPE.conflict, reason: 'room closed' });
    if (this.core.queue.length >= MAX_PENDING_OUTBOUND_COMMANDS) {
      const error = { type: ROOM_ERROR_TYPE.rateLimited } as const;
      this.reportError(error);
      this.notify();
      return refused(error);
    }
    const cmd: RoomCommand = {
      id: newCommandId(this.createId),
      ts: this.clock.now(),
      payload,
    };
    const res = applyDispatch(this.core, cmd);
    if (!res.ok) {
      this.reportError(res.error);
      this.notify();
      return refused(res.error);
    }
    const receipt = this.receipts.begin(cmd.id, this.timers);
    this.persist.queueChanged();
    this.notify();
    if (this.transport.isConnected && this.core.synced) {
      this.transport.sendJson(commandFrame(cmd));
    }
    return receipt;
  }

  private sendLive(payload: RoomCommandPayload): string | null {
    if (this.destroyed || !this.transport.isConnected || !this.core.synced)
      return null;
    if (!isMessageEnvelope(payload))
      throw new Error('room signal must be a Message envelope');
    const prepared =
      this.prepareSignal === undefined
        ? payload
        : this.prepareSignal(this.state.read(), payload, this.currentStatus);
    if (prepared === null) return null;
    const id = `signal:${newCommandId(this.createId)}`;
    this.transport.sendJson({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.signal,
      id,
      ts: this.clock.now(),
      payload: prepared,
    });
    return id;
  }

  close(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.syncRetry.cancel();
    this.receipts.end('closed');
    this.notify();
    this.onClose?.();
    this.inbox?.reset();
    this.unsubTransport?.();
    this.unsubTransport = null;
    this.unsubHandlers?.();
    this.unsubHandlers = null;
    this.subscribers.clear();
    this.signals.clear();
    this.transport.destroy();
    assert.equals(this.subscribers.size, 0, 'close must clear subscribers');
  }
}
