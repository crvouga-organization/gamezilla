import type { Timers } from '@platform/clock-shared/types';
import type {
  CommitArgs,
  RoomConnection,
  RoomTamperSink,
} from '@platform/room-shared/room-server-types';
import type { RoomServiceReceipt } from '@platform/room-shared/room-service';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import {
  ROOM_SERVICE_GRANT,
  ROOM_SERVICE_IDENTITY,
} from '@platform/room-shared/service-identity';
import type {
  HandleResult,
  RoomCommand,
  RoomCommandPayload,
  RoomEffect,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import type { WireCommand } from '@platform/room-shared/wire';
import {
  commandRefusals,
  processRoomCommand,
  processRoomCommands,
  type RefuseCommand,
  type RejectCommand,
} from './room-server-command';
import type { CommandAuthorizer, RoomDispatch } from './room-server-dispatch';
import { viewOf } from './room-server-fanout';
import { processInjectedCommand } from './room-server-inject';
import type { RoomLedger } from './room-server-ledger';

type DecisionPorts<S extends RoomState, Identity> = {
  readonly topic: string;
  readonly module: RoomDispatch<S, Identity>;
  readonly connections: Map<string, RoomConnection>;
  readonly storage: RoomStorage;
  readonly now: () => number;
  readonly authorize: CommandAuthorizer<Identity>;
  readonly refuse: RefuseCommand;
  readonly ledger: RoomLedger<S>;
  readonly runtime: {
    commandState(state: S): S;
    isPlaying(state: S): boolean;
  };
  readonly readRoom?: ((topic: string) => Promise<RoomState>) | undefined;
  readonly timers?: Timers | undefined;
  readonly applyEffects?: (effects: readonly RoomEffect[]) => Promise<void>;
  readonly onTamper?: RoomTamperSink;
};

export type InjectedCommand<Identity> = {
  readonly id: string;
  readonly payload: RoomCommandPayload;
  readonly identity: Identity | string;
};

export class RoomDecisions<S extends RoomState, Identity> {
  constructor(private readonly ports: DecisionPorts<S, Identity>) {}

  private readonly reject: RejectCommand = (...refusal) =>
    this.ports.refuse(...refusal)();

  private decide(
    command: RoomCommand,
    identity: Identity | string
  ): HandleResult {
    const { ledger, module, runtime } = this.ports;
    return module.decide(runtime.commandState(ledger.state), command, identity);
  }

  inject(
    args: InjectedCommand<Identity>,
    grants: readonly string[],
    receiptState: () => RoomState = () => this.ports.ledger.state,
    commit: (commit: CommitArgs<RoomEvent>) => Promise<void> = (commit) =>
      this.ports.ledger.commit(commit)
  ): Promise<RoomServiceReceipt> {
    const { authorize, ledger, now, storage, topic } = this.ports;
    return processInjectedCommand({
      command: args,
      storage,
      topic,
      now,
      state: receiptState,
      lastSeq: () => ledger.lastSeq,
      authorize: (command) => authorize(args.identity, command, grants),
      handle: (command) => this.decide(command, args.identity),
      reject: (id, error) => this.reject(id, error, null),
      commit,
      ...(this.ports.applyEffects === undefined
        ? {}
        : { applyEffects: this.ports.applyEffects }),
    });
  }

  async commitLive(id: string, payload: RoomCommandPayload): Promise<void> {
    const receipt = await this.inject(
      { id, payload, identity: ROOM_SERVICE_IDENTITY },
      [ROOM_SERVICE_GRANT]
    );
    if (!receipt.ok) throw new Error(JSON.stringify(receipt.error));
  }

  command(
    connectionId: string,
    identity: Identity,
    parsed: WireCommand,
    reject = this.reject
  ): Promise<void> {
    const {
      authorize,
      connections,
      ledger,
      module,
      now,
      readRoom,
      runtime,
      storage,
      timers,
      topic,
    } = this.ports;
    const authorizeCommand = module.authorizeCommand;
    return processRoomCommand({
      connection: connections.get(connectionId),
      connections,
      storage,
      topic,
      parsed,
      now,
      view: (conn) => viewOf(module, conn),
      authorize: (command, grants) => authorize(identity, command, grants),
      ...(authorizeCommand === undefined
        ? {}
        : {
            admit: (command) =>
              Promise.resolve(
                authorizeCommand({
                  state: runtime.commandState(ledger.state),
                  command,
                  identity,
                  readRoom,
                  timers,
                })
              ),
          }),
      handle: (command) => this.decide(command, identity),
      reject,
      commit: (args) => ledger.commit(args),
      ...(this.ports.onTamper === undefined
        ? {}
        : { onTamper: this.ports.onTamper }),
    });
  }

  commands(
    connectionId: string,
    identity: Identity,
    commands: readonly WireCommand[]
  ): Promise<void> {
    const { ledger, refuse, runtime } = this.ports;
    const playing = runtime.isPlaying(ledger.state);
    return processRoomCommands({
      commands,
      together: (work) => (playing ? work() : ledger.together(work)),
      process: (command, reject) =>
        this.command(connectionId, identity, command, reject),
      refuse,
    });
  }
}

export function createRoomDecisions<S extends RoomState, Identity>(
  ports: Omit<DecisionPorts<S, Identity>, 'refuse'>
): RoomDecisions<S, Identity> {
  const refuse = commandRefusals(
    ports.storage,
    ports.topic,
    ports.ledger,
    ports.onTamper
  );
  return new RoomDecisions({ ...ports, refuse });
}
