import type { SpaceRoomConnectionBootstrap } from '@product/spaces-device-shared/space-room-connection-bootstrap';
import type { Logger } from '@platform/logger-shared/logger';
import { plainDeepEqual } from '@platform/room-shared/plain-deep-equal';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import type { SpaceOpenRoomEntry } from './space-open-rooms-store';

type SpaceRoom = SpaceOpenRoomEntry['room'];
type Session = SpaceRoomConnectionBootstrap;
type Opened = {
  readonly session: Session;
  readonly room: SpaceRoom;
  readonly transport: ClientTransport;
  readonly clientId: string;
};

type SpaceRoomSessionOptions = {
  session: Accessor<Session | null>;
  clientId: Accessor<string>;
  transportFor: (session: Session, clientId: string) => ClientTransport;
  open: (session: Session, transport: ClientTransport) => Promise<SpaceRoom>;
  logger: Pick<Logger, 'error'>;
};

export function createSpaceRoomSession(args: SpaceRoomSessionOptions) {
  const identity = createMemo(args.session, { equals: plainDeepEqual });
  const [opened, setOpened] = createSignal<Opened | null>(null);
  createEffect(identity, (session) => {
    if (session === null) return;
    const clientId = untrack(args.clientId);
    const transport = args.transportFor(session, clientId);
    let disposed = false;
    let room: SpaceRoom | undefined;
    void args.open(session, transport).then(
      (result) => {
        if (disposed) {
          result.close();
          return;
        }
        room = result;
        setOpened({ session, clientId, transport, room });
      },
      (cause: unknown) => {
        transport.destroy();
        if (!disposed)
          args.logger.error('Could not reopen saved space state', { cause });
      }
    );
    return () => {
      disposed = true;
      setOpened(null);
      if (room) room.close();
      else transport.destroy();
    };
  });
  const current = createMemo(() => {
    const value = opened();
    return value?.session === identity() ? value : null;
  });
  createEffect(
    () => ({ current: current(), clientId: args.clientId() }),
    ({ current: value, clientId }) => {
      if (value === null || value.clientId === clientId) return;
      const transport = args.transportFor(value.session, clientId);
      value.room.replaceTransport(transport);
      setOpened({ ...value, clientId, transport });
    }
  );
  return {
    connectedClientId: createMemo(() => current()?.clientId ?? ''),
    room: createMemo(() => current()?.room ?? null),
    transport: createMemo(() => current()?.transport ?? null),
    roomIsCurrent: (room: SpaceRoom) =>
      untrack(() => {
        const value = current();
        return value?.room === room && value.clientId === args.clientId();
      }),
  };
}
