import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import type { LiveRoomPorts } from '@platform/room-shared/runtime';
import {
  ROOM_ERROR_TYPE,
  type RoomActor,
  type RoomCommand,
  type RoomError,
  type RoomState,
} from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { RegisteredSimulation } from '@platform/turn-game-shared/game-simulation';
import {
  RequestSimulationSnapshot,
  type SimulationSnapshotPayload,
  SimulationStateChanged,
} from '@product/game-simulation-shared/simulation-messages';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type SpaceDeviceControl,
  SpaceDeviceControlAttr,
} from '@product/spaces-shared/space-device-control';
import { gameSessionCreatorCan } from './game-session-creator-permission';
import { soloGameSession } from './game-session-local';
import { type GameSession, GameSessionsAttr } from './game-session-state';
import { simulationCommandKey } from './simulation-command-state';

function simulationFor(
  current: GameSession | null,
  rules: TurnGames
): RegisteredSimulation | undefined {
  if (current === null) return undefined;
  return rules.simulation(rules.forPosition(current.fen).id);
}

function runnableLocalGame(
  current: GameSession | null,
  simulation: RegisteredSimulation | undefined,
  rules: TurnGames
): GameSession | null {
  return current?.status === 'active' &&
    simulation !== undefined &&
    soloGameSession(current, rules)
    ? current
    : null;
}

function executionChanged(
  previous: GameSession | null,
  next: GameSession | null
): boolean {
  return (
    previous?.id !== next?.id ||
    previous?.execution?.epoch !== next?.execution?.epoch ||
    previous?.execution?.inputGeneration !== next?.execution?.inputGeneration
  );
}

function isGettingReadyEcho(
  game: GameSession | null,
  identity: string,
  command: RoomCommand
): boolean {
  return (
    game?.execution === undefined &&
    gameSessionCreatorCan(game, identity, PERMISSION.gameSessionRunLocal) &&
    SimulationStateChanged.is(command.payload)
  );
}

export class LocalSimulationRelay {
  private game: GameSession | null = null;
  private simulation: RegisteredSimulation | undefined;
  private latest: SimulationSnapshotPayload | null = null;
  private source: string | null = null;
  private sourceRevision = 0;
  private control: SpaceDeviceControl | undefined;
  private revision = 0;
  private actors: readonly RoomActor[] = [];

  constructor(
    private readonly ports: Pick<LiveRoomPorts<Message>, 'broadcast'>,
    private readonly rules: TurnGames
  ) {}

  get active(): boolean {
    return this.game !== null;
  }

  update(state: RoomState): void {
    assert.defined(state, 'local simulation relay update requires room state');
    const current = GameSessionsAttr.from(state).current;
    const simulation = simulationFor(current, this.rules);
    const next = runnableLocalGame(current, simulation, this.rules);
    if (executionChanged(this.game, next)) this.dispose();
    const control =
      next === null
        ? undefined
        : SpaceDeviceControlAttr.controls.from(state)[next.creator];
    const transferred = control?.token !== this.control?.token;
    if (transferred) {
      this.source = null;
      this.sourceRevision = 0;
    }
    this.control = control;
    this.game = next;
    this.simulation = simulation;
    if ((this.latest?.tick ?? 0) < (next?.execution?.tick ?? 0))
      this.latest = null;
    if (transferred && this.latest !== null) this.publish(this.latest);
  }

  receive(
    command: RoomCommand,
    identity: string,
    actor: RoomActor
  ): RoomError | null {
    const game = this.game;
    if (isGettingReadyEcho(game, identity, command)) return null;
    if (game?.execution === undefined)
      return this.refuse('the game is getting ready; try again shortly');
    if (RequestSimulationSnapshot.is(command.payload))
      return this.answerSnapshotRequest(game, identity);
    return this.receiveShare(game, command, identity, actor);
  }

  private answerSnapshotRequest(
    game: GameSession,
    identity: string
  ): RoomError | null {
    this.publish(this.latest ?? this.checkpoint(), [identity]);
    if (this.present())
      this.ports.broadcast(RequestSimulationSnapshot({ version: 1 }), [
        game.creator,
      ]);
    return null;
  }

  private receiveShare(
    game: GameSession,
    command: RoomCommand,
    identity: string,
    actor: RoomActor
  ): RoomError | null {
    assert.defined(
      game,
      'local simulation relay share requires an active game'
    );
    assert.nonEmptyString(
      identity,
      'local simulation relay share requires a caller identity'
    );
    if (
      !gameSessionCreatorCan(game, identity, PERMISSION.gameSessionRunLocal) ||
      !this.controls(actor) ||
      !SimulationStateChanged.is(command.payload)
    )
      return {
        type: ROOM_ERROR_TYPE.unauthorized,
        reason: 'only the creator shares a game running on this device',
      };
    const next = command.payload.payload;
    if (!this.valid(next))
      return this.refuse('this court belongs to an earlier game');
    if (this.source !== null && this.source !== actor.clientId)
      return this.refuse('another device is sharing this local game');
    if (
      next.revision <= this.sourceRevision ||
      next.tick < (this.latest?.tick ?? 0)
    )
      return null;
    this.source = actor.clientId;
    this.sourceRevision = next.revision;
    this.latest = next;
    this.publish(next);
    return null;
  }

  presence(actors: readonly RoomActor[]): void {
    assert.array(
      actors,
      'local simulation relay presence requires an actor list'
    );
    const before = this.present();
    this.actors = actors;
    if (this.source !== null && !this.present()) {
      this.source = null;
      this.sourceRevision = 0;
    }
    if (before !== this.present() && this.latest !== null)
      this.publish(this.latest);
  }

  dispose(): void {
    assert.nonNegativeInteger(
      this.revision,
      'local simulation relay revision must be non-negative'
    );
    this.game = null;
    this.latest = null;
    this.source = null;
    this.sourceRevision = 0;
    this.revision = 0;
  }

  private controls(actor: RoomActor): boolean {
    return (
      this.control === undefined || this.control.clientId === actor.clientId
    );
  }

  private present(): boolean {
    return this.actors.some(
      (actor) =>
        gameSessionCreatorCan(
          this.game,
          actor.id,
          PERMISSION.gameSessionRunLocal
        ) &&
        this.controls(actor) &&
        (this.source === null || actor.clientId === this.source)
    );
  }

  private valid(snapshot: SimulationSnapshotPayload): boolean {
    const game = present(this.game, 'this.game');
    const execution = present(game.execution, 'game.execution');
    return (
      snapshot.epoch === `${execution.epoch}:${execution.inputGeneration}` &&
      snapshot.tick >= execution.tick &&
      this.rules.forPosition(game.fen).recognizes(snapshot.state) &&
      this.simulation?.codec.decode(snapshot.state) != null &&
      simulationCommandKey(this.simulation, snapshot.state) ===
        simulationCommandKey(this.simulation, game.fen)
    );
  }

  private checkpoint(): SimulationSnapshotPayload {
    const execution = present(
      present(this.game, 'this.game').execution,
      'this.game!.execution'
    );
    return {
      version: 1,
      epoch: `${execution.epoch}:${execution.inputGeneration}`,
      revision: 1,
      tick: execution.tick,
      state: present(this.game, 'this.game').fen,
      acknowledged: execution.acknowledged,
      paused: execution.phase === 'paused',
    };
  }

  private publish(
    snapshot: SimulationSnapshotPayload,
    audience?: readonly string[]
  ): void {
    assert.nonNegativeInteger(
      this.revision,
      'A simulation revision cannot precede the initial state'
    );
    this.ports.broadcast(
      SimulationStateChanged({
        ...snapshot,
        revision: ++this.revision,
        paused: snapshot.paused || !this.present(),
      }),
      audience
    );
  }

  private refuse(reason: string): RoomError {
    return { type: ROOM_ERROR_TYPE.conflict, reason };
  }
}
