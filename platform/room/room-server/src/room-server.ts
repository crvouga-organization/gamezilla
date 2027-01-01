import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import {
  NO_GRANTS,
  type RoomAttachment,
  type RoomConnection,
  type RoomPeer,
  type RoomServerConfig,
  type RoomTamperSink,
} from '@platform/room-shared/room-server-types';
import type {
  RoomIdentityErasure,
  RoomServiceReceipt,
} from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  LogEntry,
  RoomActor,
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import {
  ROOM_WIRE_KIND,
  type SyncFrame,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import {
  type Attached,
  addRoomConnection,
  attachedConnection,
  registeredPeer,
} from './attached-connection';
import { MissingEntries } from './missing-entries';
import { planAvailabilityCommit } from './room-server-availability';
import { commandRefusals } from './room-server-command';
import {
  connectionIdsForActor,
  hasAuthority,
  liveRoster,
  participatingRoster,
  readsHistory,
} from './room-server-connections';
import { RoomDecisions } from './room-server-decisions';
import {
  type CommandAuthorizer,
  commandAuthorizer,
  type RoomDispatch,
} from './room-server-dispatch';
import { createRoomEffectDelivery } from './room-server-effects';
import { eraseRoomIdentity } from './room-server-erasure';
import { broadcastFrame, sendCommitted, viewOf } from './room-server-fanout';
import { answerService, type RoomServiceMessage } from './room-server-farewell';
import { loadRoomSnapshot, restoreRoomLiveState } from './room-server-hydrate';
import { type RoomCommit, RoomLedger } from './room-server-ledger';
import { routeRoomMessage } from './room-server-message';
import {
  openRoomPresence,
  type RoomPresenceSync,
  withConnectedAt,
} from './room-server-presence';
import { RoomServerRuntime, roomRuntimePorts } from './room-server-runtime';
import {
  closeExpiredConnections,
  syncRoomConnection,
} from './room-server-session';
import { publishRoomSignal, receiveRoomSignal } from './room-server-signals';
import { keepersOf, mayWaitToBeSaved, unsavedIn } from './room-server-unsaved';
import {
  type WelcomePorts,
  welcomeDependentConnections,
} from './room-server-welcome';

export class RoomServer<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> {
  readonly topic: string;
  readonly ready: Promise<void>;

  private readonly dispatch: RoomDispatch<S, Identity>;
  private readonly storage: RoomStorage;
  private readonly authorizeCommand: CommandAuthorizer<Identity>;
  private readonly clock: Clock;
  private readonly applyCommittedEffects;
  private readonly runtime: RoomServerRuntime<S, C, E, Identity>;
  private readonly presence: RoomPresenceSync<S, Identity>;
  private readonly connections = new Map<string, Attached>();
  private authorityAvailable = false;
  private readonly startup: Promise<void>;
  private initialized = false;
  private chain: Promise<void>;
  private readonly ledger: RoomLedger<S>;
  private readonly missing: MissingEntries;
  private readonly decisions: RoomDecisions<S, Identity>;
  private readonly onKeepsEntries;
  private readonly onForgotten;
  private readonly onTamper: RoomTamperSink | undefined;

  constructor(config: RoomServerConfig<S, C, E, Identity>) {
    assert.nonEmptyString(config.topic, 'room server topic must be non-empty');
    this.topic = config.topic;

    this.dispatch = config.module;
    this.storage = config.storage;
    this.authorizeCommand = commandAuthorizer(this.topic, config.authorize);
    this.clock = config.clock;
    this.applyCommittedEffects = createRoomEffectDelivery(config, (args) =>
      this.injectCommand(args)
    );
    this.onKeepsEntries = config.onKeepsEntries;
    this.onForgotten = config.onForgotten;
    this.onTamper = config.onTamper;
    this.ledger = this.openLedger();
    this.missing = this.watchMissing(config.timers);
    this.runtime = this.openRuntime(config);
    this.decisions = this.openDecisions(config);
    this.presence = this.watchPresence();
    this.startup = this.restore();
    this.chain = this.startup;
    this.ready = this.startup.then(() => this.chain);
  }

  private openLedger(): RoomLedger<S> {
    return new RoomLedger(this.dispatch.initial(), {
      storage: this.storage,
      topic: this.topic,
      now: () => this.clock.now(),
      module: this.dispatch,
      mayWait: (commits) =>
        mayWaitToBeSaved(
          this.dispatch,
          { state: this.ledger.state, connections: this.connections },
          commits
        ),
      saved: (commits) => this.publish(commits),
    });
  }

  private watchMissing(timers: Timers | undefined): MissingEntries {
    return new MissingEntries({
      store: this.storage.unsaved,
      topic: this.topic,
      keepers: () => keepersOf(this.dispatch, this.ledger.state),
      now: this.clock.now,
      timers,
      outOfPatience: () => void this.enqueue(() => this.settle()).catch(noop),
      ...this.tamperOption(),
    });
  }

  private openRuntime(
    config: RoomServerConfig<S, C, E, Identity>
  ): RoomServerRuntime<S, C, E, Identity> {
    const ports = roomRuntimePorts({
      storage: this.storage,
      topic: this.topic,
      broadcast: (payload, audience) => this.publishSignal(payload, audience),
      enqueue: (work) => this.enqueue(work),
      tip: () => this.ledger.lastSeq,
      acceptsLiveState: (p) =>
        this.runtime.recover(this.ledger.state, p) !== null,
      inject: (id, payload) => this.decisions.commitLive(id, payload),
      onError: (error) => this.runtime.report(error),
    });
    return new RoomServerRuntime(config, ports);
  }

  private tamperOption(): { readonly onTamper?: RoomTamperSink } {
    return this.onTamper === undefined ? {} : { onTamper: this.onTamper };
  }

  private openDecisions(
    config: RoomServerConfig<S, C, E, Identity>
  ): RoomDecisions<S, Identity> {
    const { topic, connections, storage, runtime, ledger, onTamper } = this;
    const refuse = commandRefusals(storage, topic, ledger, onTamper);
    return new RoomDecisions({
      topic,
      module: this.dispatch,
      connections,
      storage,
      now: this.clock.now,
      authorize: this.authorizeCommand,
      refuse,
      ledger,
      runtime,
      ...(config.readRoom === undefined ? {} : { readRoom: config.readRoom }),
      ...(config.timers === undefined ? {} : { timers: config.timers }),
      applyEffects: this.applyCommittedEffects,
      ...this.tamperOption(),
    });
  }

  private watchPresence(): RoomPresenceSync<S, Identity> {
    return openRoomPresence(this.dispatch.connections, this.connections, {
      state: () => this.ledger.state,
      roster: () => this.getRoster(),
      now: () => this.clock.now(),
      missing: () => this.missing.areExpected,
      enqueue: (work) => this.enqueue(work),
      inject: (args, grants) => this.decisions.inject(args, grants),
    });
  }

  get missesEntries(): boolean {
    return this.missing.areExpected;
  }

  getCommittedState(): S {
    return this.ledger.state;
  }

  publishSignal(
    payload: RoomCommandPayload,
    audience?: readonly string[]
  ): void {
    const { connections, clock } = this;
    publishRoomSignal({ connections, payload, now: clock.now(), audience });
  }

  readCommittedState(): Promise<S> {
    return this.judge(async () => structuredClone(this.ledger.state));
  }

  readState(): Promise<S> {
    const read = () => this.runtime.commandState(this.ledger.state);
    return this.judge(async () => structuredClone(read()));
  }

  eraseIdentity(erasure: RoomIdentityErasure): Promise<void> {
    return this.enqueue(() =>
      eraseRoomIdentity({
        storage: this.storage,
        topic: this.topic,
        erasure,
        now: this.clock.now(),
        tip: async () => this.ledger.lastSeq,
        committed: async (entry) => {
          await this.restoreWith([entry]);
          this.disconnectActor(erasure.identity);
        },
      })
    );
  }

  reload(): Promise<void> {
    return this.enqueue(() => this.restore());
  }

  private async restoreWith(entries: readonly LogEntry[]): Promise<void> {
    await this.restore();
    broadcastFrame(this.connections, {
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      entries,
    });
  }

  private async restore(): Promise<void> {
    assert.nonEmptyString(this.topic, 'room topic must be non-empty');
    this.runtime.reset();
    const snapshot = await loadRoomSnapshot(
      this.dispatch,
      this.storage,
      this.topic
    );
    this.ledger.place(snapshot.state, snapshot.lastSeq);
    await this.missing.look();
    if (!this.missing.areExpected) await this.resume();
    this.initialized = true;
  }

  private async resume(): Promise<void> {
    if (this.dispatch.live !== undefined)
      await restoreRoomLiveState({
        storage: this.storage,
        topic: this.topic,
        state: this.ledger.state,
        lastSeq: this.ledger.lastSeq,
        recover: (state, payload) => this.runtime.recover(state, payload),
        inject: (id, payload) => this.decisions.commitLive(id, payload),
      });
    await this.applyCommittedEffects(
      this.dispatch.effects.recover(this.ledger.state)
    );
    await this.availabilitySerial(true);
    this.runtime.start(this.ledger.state);
  }

  private async settle(): Promise<void> {
    if (!this.missing.areExpected) return;
    await this.storage.unsaved?.settle(this.topic);
    await this.restore();
    this.presence.note();
  }

  setAvailability(available: boolean): Promise<void> {
    return this.judge(() => this.availabilitySerial(available));
  }

  private async availabilitySerial(available: boolean): Promise<void> {
    const change = await planAvailabilityCommit({
      module: this.dispatch.connections,
      storage: this.storage,
      topic: this.topic,
      state: this.ledger.state,
      available,
      now: this.clock.now(),
      lastSeq: this.ledger.lastSeq,
    });
    if (change !== null) await this.ledger.commit(change);
  }

  attach(attachment: RoomAttachment<Identity>): RoomPeer {
    const connection = attachedConnection(
      withConnectedAt(attachment, this.clock.now()),
      {
        view: (grants) =>
          this.dispatch.connections.view?.(grants) ?? { mode: 'full' },
        receive: (from, raw) => this.receive(from, attachment.actor.id, raw),
        leave: (leaving) => {
          if (this.connections.get(leaving.id) === leaving)
            this.detach(leaving.id);
        },
        onKeepsEntries: this.onKeepsEntries,
      }
    );
    addRoomConnection(this.connections, connection);
    if (!attachment.silent) this.broadcastRoster();
    return connection.peer;
  }

  peer(id: string, identity: Identity): RoomPeer {
    return registeredPeer(this.connections, id, identity);
  }

  hasConnection(id: string): boolean {
    return this.connections.has(id);
  }

  connectionIdsForActor(actorId: string, clientId: string): readonly string[] {
    return connectionIdsForActor(this.connections, actorId, clientId);
  }

  noteDepartedIfParticipating(
    id: string,
    clientId: string,
    g: readonly string[]
  ): void {
    this.presence.noteActorDeparted({ id, clientId }, g);
  }

  detach(id: string): void {
    if (this.presence.detach(id)) this.broadcastRoster();
  }

  disconnectActor(identity: string | null): void {
    if (this.presence.disconnect(identity)) this.broadcastRoster();
  }

  getRoster(): readonly RoomActor[] {
    return participatingRoster(this.connections);
  }

  hasAuthority(): boolean {
    return hasAuthority(this.connections);
  }

  dispose(): void {
    this.runtime.dispose();
    this.connections.clear();
  }

  broadcastRoster(): void {
    assert.nonEmptyString(this.topic, 'room topic must be non-empty');
    const authority = hasAuthority(this.connections);
    const returned = authority && !this.authorityAvailable;
    this.authorityAvailable = authority;
    broadcastFrame(this.connections, {
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.roster,
      clients: this.getRoster(),
    });
    this.presence.note();
    const actors = liveRoster(this.connections);
    this.enqueue(async () => {
      this.runtime.presence(actors);
    }).catch((error: unknown) => this.runtime.report(error));
    if (returned)
      this.enqueue(() =>
        welcomeDependentConnections(this.welcomePorts())
      ).catch(noop);
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    assert.ok(
      typeof work === 'function',
      'enqueued room work must be callable'
    );
    const run = this.chain.then(() => this.runSerial(work));
    this.chain = run.then(noop, noop);
    return run;
  }

  private judge<T>(work: () => Promise<T>): Promise<T> {
    return this.whenComplete('untilJudgeable', async () => {
      await this.settle();
      return work();
    });
  }

  private play(work: () => Promise<void>): Promise<void> {
    return this.whenComplete('untilBack', work);
  }

  private whenComplete<T>(
    ready: 'untilBack' | 'untilJudgeable',
    work: () => Promise<T>
  ): Promise<T> {
    if (this.initialized && !this.missing.areExpected)
      return this.enqueue(work);
    return this.startup
      .then(() => this.missing[ready]())
      .then(() => this.enqueue(work));
  }

  private async runSerial<T>(work: () => Promise<T>): Promise<T> {
    assert.ok(typeof work === 'function', 'serial room work must be callable');
    if (!this.initialized) await this.startup;
    this.ledger.begin();
    try {
      return await work();
    } catch (error) {
      if (this.ledger.needsRestore) await this.restore();
      throw error;
    }
  }

  private welcomePorts(): WelcomePorts {
    const { connections, storage, topic, clock } = this;
    return {
      connections,
      storage,
      topic,
      getRoster: () => this.getRoster(),
      tip: async () => this.ledger.lastSeq,
      view: (conn) => viewOf(this.dispatch, conn),
      now: clock.now,
      ...this.tamperOption(),
    };
  }

  private syncSerial(conn: Attached, frame: SyncFrame): Promise<void> {
    return syncRoomConnection(conn, frame, {
      connections: this.connections,
      storage: this.storage,
      topic: this.topic,
      now: this.clock.now(),
      lastSeq: this.ledger.lastSeq,
      missing: this.missing,
      welcomePorts: () => this.welcomePorts(),
      restoreWith: (entries) => this.restoreWith(entries),
      settle: () => this.settle(),
      onDeparted: this.presence.departed,
      onRosterChanged: () => this.broadcastRoster(),
      ...this.tamperOption(),
    });
  }

  private async publish(commits: readonly RoomCommit[]): Promise<void> {
    const { connections, dispatch: module } = this;
    const opts = { ...this.tamperOption(), onDeparted: this.presence.departed };
    if (closeExpiredConnections(connections, this.clock.now(), opts))
      this.broadcastRoster();
    this.runtime.update(this.ledger.state);
    this.presence.noteIfOwed();
    const authority = hasAuthority(connections);
    const waiting = await unsavedIn(this.storage.unsaved, this.topic);
    const reads = (conn: RoomConnection) => readsHistory(conn, authority);
    sendCommitted({ waiting, connections, module, commits, reads });
    await this.applyCommittedEffects(commits.flatMap(({ effects }) => effects));
  }

  injectCommand(args: {
    readonly id: string;
    readonly payload: RoomCommandPayload;
    readonly identity: Identity | string;
  }): Promise<void> {
    return this.judge(() => this.decisions.inject(args, NO_GRANTS)).then(noop);
  }

  injectServiceCommand(
    message: RoomServiceMessage<Identity>
  ): Promise<RoomServiceReceipt> {
    const { decisions, ledger, storage, topic } = this;
    const startOver = () => this.startOver();
    return this.judge(() =>
      answerService(message, { storage, topic, ledger, decisions, startOver })
    );
  }

  private async startOver(): Promise<void> {
    await this.onForgotten?.();
    await this.restore();
    this.presence.startOver();
  }

  private receive(conn: Attached, identity: Identity, raw: unknown) {
    const isHere = () => this.connections.get(conn.id) === conn;
    const whileHere = (work: () => Promise<void>) => async () => {
      if (isHere()) await work();
    };
    if (!isHere()) return Promise.resolve();
    const { connections, clock, dispatch, runtime, decisions } = this;
    const runCommand = (p: Parameters<typeof decisions.command>[2]) =>
      this.play(whileHere(() => decisions.command(conn.id, identity, p)));
    return routeRoomMessage(conn, raw, {
      sync: (f) => this.enqueue(whileHere(() => this.syncSerial(conn, f))),
      signal: (p) =>
        this.enqueue(() =>
          receiveRoomSignal({
            connections,
            connection: conn,
            command: { id: p.id, ts: clock.now(), payload: p.payload },
            identity,
            now: clock.now,
            authorize: (cmd, g) => this.authorizeCommand(identity, cmd, g),
            handler: (cmd, id, actor) => runtime.receive(cmd, id, actor),
            live: dispatch.live !== undefined,
            ...this.tamperOption(),
          })
        ),
      command: runCommand,
      commands: ({ commands }) =>
        this.play(
          whileHere(() => decisions.commands(conn.id, identity, commands))
        ),
    });
  }
}

function noop(): void {}
