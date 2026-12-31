import { untilItWorks } from '@platform/async-shared/until-it-works';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { QueuedCommand } from '@platform/room-shared/core-storage';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  isViewingSpaceClient,
  spaceDeviceClientId,
} from '@product/spaces-device-shared/space-presence-client-id';
import type { SpaceRoomConnectionBootstrap } from '@product/spaces-device-shared/space-room-connection-bootstrap';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';
import type { SpaceOpenRoomEntry } from './space-open-rooms-store';

type SpaceRoom = SpaceOpenRoomEntry['room'];
type Session = SpaceRoomConnectionBootstrap;
type Opened = {
  readonly session: Session;
  readonly room: SpaceRoom;
  readonly transport: ClientTransport;
  readonly clientId: string;
  readonly leftUnconfirmed: boolean;
};

type SpaceRoomSessionOptions = {
  session: Accessor<Session | null>;
  clientId: Accessor<string>;
  transportFor: (session: Session, clientId: string) => ClientTransport;
  open: (
    session: Session,
    transport: ClientTransport,
    connectedClientId: Accessor<string>
  ) => Promise<SpaceRoom>;
  beforeShowing: () => Promise<void>;
  timers: Timers;
  logger: Pick<Logger, 'error'>;
};

function openUntilLeft(
  args: SpaceRoomSessionOptions,
  session: Session,
  connectedAs: () => string | undefined,
  done: (opened: Opened) => void
): () => void {
  let left = false;
  let room: SpaceRoom | undefined;
  let transport: ClientTransport | undefined;
  const openRoom = async (): Promise<void> => {
    const clientId = untrack(args.clientId);
    const connection = args.transportFor(session, clientId);
    transport = connection;
    try {
      const result = await args.open(
        session,
        connection,
        () => connectedAs() ?? clientId
      );
      await args.beforeShowing();
      if (left) {
        result.close();
        return;
      }
      room = result;
      done({
        session,
        clientId,
        transport: connection,
        room,
        leftUnconfirmed: doneInside(room.unconfirmed.read()),
      });
    } catch (cause) {
      connection.destroy();
      throw cause;
    }
  };
  const stop = untilItWorks({
    timers: args.timers,
    work: openRoom,
    failed: (cause, failures) => {
      if (failures === 1)
        args.logger.error('Could not reopen saved space state', { cause });
    },
  });
  return () => {
    left = true;
    stop();
    if (room) room.close();
    else transport?.destroy();
  };
}

function doneInside(unconfirmed: readonly QueuedCommand[]): boolean {
  return unconfirmed.some(({ payload }) => SpaceDeviceCommand.is(payload));
}

function insideUntilConfirmed(opened: Opened, wanted: string): string {
  const { clientId, leftUnconfirmed, room } = opened;
  const wasInside = leftUnconfirmed || isViewingSpaceClient(clientId);
  return wasInside && doneInside(room.unconfirmed.read())
    ? spaceDeviceClientId(wanted)
    : wanted;
}

function followWantedName(
  args: SpaceRoomSessionOptions,
  current: Accessor<Opened | null>,
  show: (opened: Opened) => void
): void {
  createSteadyEffect(
    () => ({ current: current(), clientId: args.clientId() }),
    ({ current: value, clientId }) => {
      if (value === null) return;
      const connectAs = (id: string): void => {
        if (value.clientId === id) return;
        const transport = args.transportFor(value.session, id);
        value.room.replaceTransport(transport);
        show({
          ...value,
          clientId: id,
          transport,
          leftUnconfirmed: false,
        });
      };
      const name = insideUntilConfirmed(value, clientId);
      connectAs(name);
      if (name === clientId) return;
      value.room.sendWaiting();
      return value.room.unconfirmed.watch(doneInside, (left) => {
        if (!left) connectAs(clientId);
      });
    }
  );
}

export function createSpaceRoomSession(args: SpaceRoomSessionOptions) {
  const identity = createMemo(args.session, { equals: plainDeepEqual });
  const [opened, setOpened] = createSignal<Opened | null>(null);
  createSteadyEffect(identity, (session) => {
    if (session === null) return;
    const leave = openUntilLeft(
      args,
      session,
      () => untrack(opened)?.clientId,
      setOpened
    );
    return () => {
      setOpened(null);
      leave();
    };
  });
  const current = createMemo(() => {
    const value = opened();
    return value?.session === identity() ? value : null;
  });
  followWantedName(args, current, (next) => setOpened(next));
  return {
    connectedClientId: createMemo(() => current()?.clientId ?? ''),
    room: createMemo(() => current()?.room ?? null),
    transport: createMemo(() => current()?.transport ?? null),
    roomIsCurrent: (room: SpaceRoom) =>
      untrack(() => {
        const value = current();
        return (
          value?.room === room &&
          value.clientId === insideUntilConfirmed(value, args.clientId())
        );
      }),
  };
}
