import { assert } from '@platform/assert-shared/singleton';
import type { Clock, Timers } from '@platform/clock-shared/types';
import type { Message } from '@platform/message-shared/message';
import type { RoomLiveState } from '@platform/room-shared/live-state';
import type { RoomError, RoomState } from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { SimulationSnapshotPayload } from '@product/game-simulation-shared/simulation-messages';
import type { GameSessionChoice } from './game-session-choice';
import { type GameSession, GameSessionsAttr } from './game-session-state';
import {
  checkpointLocalProgress,
  chooseLocalSimulation,
  dispatchLocalSimulation,
} from './simulation-local-choice';
import {
  LocalSimulationRecovery,
  savedLocalSimulationRecovery,
  streamedLocalSimulationRecovery,
} from './simulation-local-recovery';
import { RecoverSimulation } from './simulation-recovery';
import {
  projectRoomSimulation,
  selectRoomSimulation,
} from './simulation-room-selection';
import { SessionSimulation } from './simulation-session-runtime';
import { CheckpointLocalSimulation } from './simulation-session-state';
import {
  simulationFailed,
  simulationInputProcessingMeasures,
  simulationMeasures,
} from './simulation-telemetry';

export type LocalSimulationRoom = {
  readonly command: (message: Message) => {
    readonly id: string | null;
    readonly error: RoomError | null;
  };
  readonly state: {
    read(): RoomState;
    watch(listener: () => void): () => void;
  };
  readonly persistence: {
    flush(): Promise<void>;
    load(): Promise<RoomLiveState | null>;
    save(message: Message): Promise<boolean>;
  };
};

export type LocalSimulationOptions = {
  readonly room: LocalSimulationRoom;
  readonly owner: string;
  readonly rules: TurnGames;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly createId: CreateId;
  readonly onError: (error: unknown) => void;
  readonly ownsControl?: () => boolean;
  readonly controlToken?: string;
  readonly latestSnapshot?: () => SimulationSnapshotPayload | undefined;
};

const FLUSH_ATTEMPT_LIMIT = 1_000_000;

export class LocalSimulationSession {
  private readonly session: SessionSimulation;
  private readonly unsubscribe: () => void;
  private readonly listeners = new Set<(message: Message) => void>();
  private chain: Promise<void> = Promise.resolve();
  private disposed = false;
  private ready = false;
  private receiving = false;
  private elsewhere = false;
  private current: GameSession | null = null;

  constructor(private readonly options: LocalSimulationOptions) {
    assert.nonEmptyString(
      options.owner,
      'local simulation session requires a non-empty owner'
    );
    assert.defined(
      options.room,
      'local simulation session requires a room binding'
    );
    this.session = this.createSession(options);
    this.session.presenceChanged([{ id: options.owner, clientId: 'local' }]);
    this.unsubscribe = options.room.state.watch(() => {
      if (!this.ownsControl()) this.dispose();
      else if (this.ready) this.updateGame();
    });
    this.enqueue(() => this.restore()).catch(options.onError);
  }

  private updateGame(): void {
    assert.ok(this.ready, 'local game selection requires completed recovery');
    const state = this.options.room.state.read();
    const current = GameSessionsAttr.from(state).current;
    // A running local view depends only on the game. Control is checked on every update.
    if (this.receiving && this.current === current) return;
    this.current = current;
    this.session.stateChanged(state);
  }

  private createSession(options: LocalSimulationOptions): SessionSimulation {
    assert.nonEmptyString(
      options.owner,
      'local simulation session creation requires a non-empty owner'
    );
    return new SessionSimulation(
      {
        clock: options.clock,
        timers: options.timers,
        broadcast: (message) => {
          if (!this.ownsControl()) return;
          this.receiving = true;
          for (const listener of this.listeners) listener(message);
        },
        commitCommand: (_id, message) =>
          this.enqueue(async () => {
            const { id, error } = options.room.command(message);
            if (id === null)
              throw new Error(
                (error && 'reason' in error && error.reason) ||
                  'local game state could not be saved; reopen the game to try again'
              );
            await options.room.persistence.flush();
          }),
        enqueue: (work) => {
          this.enqueue(async () => {
            work();
          }).catch(options.onError);
        },
        onError: (error) => {
          this.receiving = false;
          simulationFailed('local');
          options.onError(error);
        },
      },
      {
        serialPersistence: true,
        persist: (message) => this.persist(message),
        project: projectRoomSimulation,
        select: (state) =>
          selectRoomSimulation(state, options.rules, options.owner),
        checkpoint: (view, position, change) =>
          CheckpointLocalSimulation({
            gameId: view.id,
            position,
            ...change,
            at: Math.floor(options.clock.now()),
          }),
        measure: simulationMeasures('local'),
        inputProcessed: simulationInputProcessingMeasures('local'),
      }
    );
  }

  private async restore(): Promise<void> {
    assert.defined(
      this.options.room,
      'local simulation restore requires a room binding'
    );
    const room = this.options.room;
    const saved = await room.persistence.load();
    if (!this.ownsControl()) return;
    const current = GameSessionsAttr.from(room.state.read()).current;
    if (
      this.options.ownsControl === undefined &&
      current?.execution !== undefined &&
      !(
        saved !== null &&
        RecoverSimulation.is(saved.payload) &&
        saved.payload.payload.checkpoint.gameId === current.id
      )
    ) {
      this.elsewhere = true;
      return;
    }
    const command = this.recoverCheckpoint(saved);
    if (command !== null) {
      dispatchLocalSimulation(room, command);
      await room.persistence.flush();
    }
    if (!this.ownsControl()) return;
    this.ready = true;
    this.updateGame();
  }

  private recoverCheckpoint(saved: RoomLiveState | null): Message | null {
    const room = this.options.room;
    const streamed = streamedLocalSimulationRecovery(
      room.state.read(),
      this.options.rules,
      this.options.owner,
      this.options.latestSnapshot?.()
    );
    const recovery =
      streamed ??
      (saved === null
        ? null
        : savedLocalSimulationRecovery(
            saved.payload,
            this.options.controlToken
          ));
    return recovery === null
      ? null
      : this.session.recoverCommand(room.state.read(), recovery);
  }

  private persist(message: Message): Promise<boolean> {
    let saved = false;
    return this.enqueue(async () => {
      const token = this.options.controlToken;
      const payload =
        token !== undefined && RecoverSimulation.is(message)
          ? LocalSimulationRecovery({ token, recovery: message })
          : message;
      saved = await this.options.room.persistence.save(payload);
    }).then(() => saved);
  }

  subscribe(listener: (message: Message) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isReady(): boolean {
    return this.receiving && this.ownsControl();
  }

  runsElsewhere(): boolean {
    return this.elsewhere;
  }

  send(message: Message): string | null {
    if (!this.ownsControl()) return null;
    const id = this.options.createId();
    const error = this.session.receiveSignal(
      { id, ts: this.options.clock.now(), payload: message },
      this.options.owner
    );
    if (error !== null) this.options.onError(error);
    return error === null ? id : null;
  }

  choose(choice: GameSessionChoice): Promise<void> {
    if (!this.ownsControl())
      return Promise.reject(
        new Error('the game closed; reopen it to try again')
      );
    return this.enqueue(async () => {
      chooseLocalSimulation({
        room: this.options.room,
        choice,
        projected: this.session.projectState(this.options.room.state.read()),
        clock: this.options.clock,
      });
      await this.options.room.persistence.flush();
    });
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    assert.ok(
      typeof work === 'function',
      'local simulation queue work must be a function'
    );
    const run = this.chain.then(() =>
      this.ownsControl() ? work() : undefined
    );
    this.chain = run.then(
      () => {},
      () => {}
    );
    return run;
  }

  async flush(): Promise<void> {
    for (let attempt = 0; attempt < FLUSH_ATTEMPT_LIMIT; attempt++) {
      const chain = this.chain;
      await chain;
      await this.options.room.persistence.flush();
      if (chain === this.chain) return;
    }
    throw new Error(
      `local game work did not settle within ${String(FLUSH_ATTEMPT_LIMIT)} flushes`
    );
  }

  private ownsControl(): boolean {
    return !this.disposed && (this.options.ownsControl?.() ?? true);
  }

  dispose(): void {
    assert.defined(
      this.session,
      'local simulation dispose requires an active session'
    );
    if (this.disposed) return;
    const checkpoint = this.ownsControl();
    this.disposed = true;
    this.unsubscribe();
    try {
      if (checkpoint)
        checkpointLocalProgress({
          room: this.options.room,
          projected: this.session.projectState(this.options.room.state.read()),
          clock: this.options.clock,
        });
    } catch (error) {
      this.options.onError(error);
    }
    this.session.dispose();
    this.listeners.clear();
  }
}
