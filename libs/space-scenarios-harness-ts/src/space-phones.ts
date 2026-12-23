import type { RoomServerApp } from '@libs/spaces-harness-ts/in-process-room-node';
import {
  SpaceDeviceCommand,
  SpaceDeviceControlAttr,
} from '@libs/spaces-shared-ts/space-device-control';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { BackgroundWork } from '@pkgs/harness-root-shared-ts/background-work';
import type { Timers } from '@pkgs/harness-root-shared-ts/resting-timers';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import type { RoomState } from '@pkgs/room-root-shared-ts/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@pkgs/room-root-shared-ts/wire';
import type { SpaceDoor } from './space-door';
import { PEOPLE, phoneOf, SPACE_TOPIC } from './space-people';

type Answer = 'committed' | 'rejected' | 'lost';

type SpaceCommand = Parameters<RoomServicePort['send']>[2];

type Phone = {
  readonly reopen: () => void;
  readonly isConnected: () => boolean;
  readonly send: (command: SpaceCommand) => Promise<Answer>;
};

export type SpacePhones = {
  readonly reopen: (person: string) => void;
  readonly isConnected: (person: string) => boolean;
  readonly send: (person: string, command: SpaceCommand) => Promise<Answer>;
};

type PhonesArgs = {
  readonly session: Session;
  readonly timers: Timers;
  readonly node: RoomServerApp;
  readonly door: Pick<SpaceDoor, 'knock'>;
  readonly background: BackgroundWork;
};

type PhoneArgs = PhonesArgs & { readonly person: string };

const RECONNECTS_AFTER_MS = 500;
const REFUSED = 'not in the space';

function isRefusal(error: unknown): boolean {
  return error instanceof Error && error.message === REFUSED;
}

function transportFor({
  session,
  timers,
  node,
  door,
  person,
}: PhoneArgs): ClientTransport {
  return node.createTransport({
    topic: SPACE_TOPIC,
    module: 'space',
    apiUrl: '',
    identity: person,
    installId: phoneOf(person),
    clientId: phoneOf(person),
    getSessionToken: () => {
      door.knock(person);
      return null;
    },
    clock: session.ports.clock,
    timers,
    random: () => 0.5,
  });
}

function createAnswers() {
  const waiting = new Map<string, (answer: Answer) => void>();
  const settle = (commandId: string, answer: Answer): void => {
    waiting.get(commandId)?.(answer);
    waiting.delete(commandId);
  };
  return {
    to: (commandId: string) =>
      new Promise<Answer>((resolve) => {
        waiting.set(commandId, resolve);
      }),
    hear: (raw: unknown): void => {
      const frame = parseServerToClientWire(raw);
      if (frame?.kind === ROOM_WIRE_KIND.committed && frame.commandId)
        settle(frame.commandId, 'committed');
      if (frame?.kind === ROOM_WIRE_KIND.rejected)
        settle(frame.commandId, 'rejected');
    },
    lose: (): void => {
      for (const commandId of [...waiting.keys()]) settle(commandId, 'lost');
    },
  };
}

function commandFrom(state: RoomState, person: string, command: SpaceCommand) {
  const clientId = phoneOf(person);
  const control = SpaceDeviceControlAttr.controls.from(state)[person];
  return SpaceDeviceCommand({
    clientId,
    token: control?.token ?? `initial:${clientId}`,
    command,
  });
}

type Line = { transport: ClientTransport | null };

function createLine(args: PhoneArgs, whenLost: () => void) {
  const line: Line = { transport: null };
  const answers = createAnswers();
  const connect = async (): Promise<void> => {
    const transport = transportFor(args);
    line.transport = transport;
    transport.subscribe(answers.hear);
    transport.onHandlers({
      onClose: () => {
        if (line.transport !== transport) return;
        line.transport = null;
        answers.lose();
        whenLost();
      },
    });
    try {
      await transport.connect();
    } catch (error) {
      if (line.transport === transport) line.transport = null;
      if (!isRefusal(error)) throw error;
    }
  };
  return {
    answers,
    open: (): void => {
      if (line.transport === null) args.background.start(connect());
    },
    hangUp: (): void => {
      line.transport?.destroy();
      line.transport = null;
      answers.lose();
    },
    current: () =>
      line.transport?.isConnected === true ? line.transport : null,
  };
}

function createPhone(args: PhoneArgs): Phone {
  const { session, timers, node, person } = args;
  const { clock, createId } = session.ports;
  const line = createLine(args, () => {
    timers.setTimeout(line.open, RECONNECTS_AFTER_MS);
  });
  return {
    reopen: () => {
      line.hangUp();
      line.open();
    },
    isConnected: () => line.current() !== null,
    send: (command) => {
      const transport = line.current();
      if (transport === null) return Promise.resolve('lost');
      const id = createId();
      const answer = line.answers.to(id);
      transport.sendJson({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.command,
        id,
        ts: clock.now(),
        payload: commandFrom(
          node.inspect(SPACE_TOPIC)?.committedState ?? {},
          person,
          command
        ),
      });
      return answer;
    },
  };
}

export function createSpacePhones(args: PhonesArgs): SpacePhones {
  const phones = new Map(
    PEOPLE.map((person) => [person, createPhone({ ...args, person })])
  );
  const phoneFor = (person: string): Phone =>
    present(phones.get(person), `the phone of ${person}`);
  return {
    reopen: (person) => phoneFor(person).reopen(),
    isConnected: (person) => phoneFor(person).isConnected(),
    send: (person, command) => phoneFor(person).send(command),
  };
}
