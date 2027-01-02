import { assert } from '@platform/assert-shared/singleton';
import type { RoomServerConfig } from '@platform/room-shared/room-server-types';
import type {
  LiveRoomPorts,
  LiveRoomRuntime,
} from '@platform/room-shared/runtime';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type {
  RoomActor,
  RoomCommand,
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { LiveStateWriter } from './room-server-live-state';

export function roomRuntimePorts<C extends RoomCommandPayload>(args: {
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly broadcast: LiveRoomPorts<C>['broadcast'];
  readonly enqueue: <T>(work: () => Promise<T>) => Promise<T>;
  readonly tip: () => number;
  readonly acceptsLiveState: (payload: RoomCommandPayload) => boolean;
  readonly inject: (id: string, payload: C) => Promise<void>;
  readonly onError: (error: unknown) => void;
}): Pick<
  LiveRoomPorts<C>,
  'broadcast' | 'commitCommand' | 'enqueue' | 'saveLiveState'
> {
  const writer = new LiveStateWriter(args);
  return {
    saveLiveState: (payload, revision) => writer.write(payload, revision),
    broadcast: args.broadcast,
    commitCommand: (id, payload) =>
      args.enqueue(async () => {
        await args.inject(id, payload);
        const outcome = await args.storage.getDedupOutcome(args.topic, id);
        if (outcome?.kind === 'rejected')
          throw new Error(
            'reason' in outcome.error
              ? outcome.error.reason
              : 'live game state was refused'
          );
      }),
    enqueue: (work) => {
      args
        .enqueue(async () => {
          work();
        })
        .catch(args.onError);
    },
  };
}

export class RoomServerRuntime<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
> {
  private session: LiveRoomRuntime<S, C, Identity> | null = null;
  private ready = false;
  private disposed = false;
  private actors: readonly RoomActor[] = [];

  constructor(
    private readonly config: RoomServerConfig<S, C, E, Identity>,
    private readonly ports: Pick<
      LiveRoomPorts<C>,
      'broadcast' | 'commitCommand' | 'enqueue' | 'saveLiveState'
    >
  ) {}

  private createSession(): void {
    assert.defined(this.config.clock, 'room runtime requires a clock');
    if (this.disposed) return;
    const live = this.config.module.live;
    if (this.session === null && live !== undefined) {
      const config = this.config;
      this.session = live.start({
        ...this.ports,
        ...(config.readRoom === undefined ? {} : { readRoom: config.readRoom }),
        clock: config.clock,
        get timers() {
          if (config.timers === undefined)
            throw new Error('room runtime requires injected timers');
          return config.timers;
        },
        onError: (error) => this.report(error),
      });
      this.session.presenceChanged?.(this.actors);
    }
  }

  recover(state: S, payload: RoomCommandPayload): C | null {
    this.createSession();
    return this.session?.recoverCommand?.(state, payload) ?? null;
  }

  reset(): void {
    assert.defined(this.config, 'room runtime requires a configuration');
    this.session?.dispose();
    this.session = null;
    this.ready = false;
  }

  start(state: S): void {
    assert.defined(state, 'room runtime start requires a state');
    this.ready = true;
    this.update(state);
  }

  update(state: S): void {
    if (!this.ready || this.disposed) return;
    this.createSession();
    this.session?.stateChanged(state);
  }

  receive(
    command: RoomCommand,
    identity: Identity,
    actor: RoomActor
  ): Promise<RoomError | null> | RoomError | null {
    if (this.session !== null)
      return this.session.receiveSignal(command, identity, actor);
    return {
      type: ROOM_ERROR_TYPE.invalidCommand,
      reason: 'this room does not accept signals',
    };
  }

  commandState(state: S): S {
    return this.session?.projectState?.(state) ?? state;
  }

  isPlaying(state: S): boolean {
    return this.commandState(state) !== state;
  }

  presence(actors: readonly RoomActor[]): void {
    assert.array(actors, 'room runtime presence actors must be an array');
    this.actors = actors;
    this.session?.presenceChanged?.(actors);
  }

  dispose(): void {
    assert.defined(
      this.config,
      'room runtime requires a configuration on dispose'
    );
    this.disposed = true;
    this.session?.dispose();
    this.session = null;
  }

  report(error: unknown): void {
    if (this.config.onError === undefined) throw error;
    this.config.onError(error);
  }
}

export function createRoomServerRuntime<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  config: RoomServerConfig<S, C, E, Identity>,
  deps: {
    readonly storage: RoomStorage;
    readonly topic: string;
    readonly broadcast: LiveRoomPorts<C>['broadcast'];
    readonly enqueue: <T>(work: () => Promise<T>) => Promise<T>;
    readonly tip: () => number;
    readonly state: () => S;
    readonly inject: (id: string, payload: C) => Promise<void>;
  }
): RoomServerRuntime<S, C, E, Identity> {
  const runtime: RoomServerRuntime<S, C, E, Identity> = new RoomServerRuntime(
    config,
    roomRuntimePorts({
      storage: deps.storage,
      topic: deps.topic,
      broadcast: deps.broadcast,
      enqueue: deps.enqueue,
      tip: deps.tip,
      acceptsLiveState: (p) => runtime.recover(deps.state(), p) !== null,
      inject: deps.inject,
      onError: (error) => runtime.report(error),
    })
  );
  return runtime;
}
