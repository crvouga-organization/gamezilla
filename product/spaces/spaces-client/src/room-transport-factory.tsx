import type { Clock, Timers } from '@platform/clock-shared/types';
import type { ClientTransport } from '@platform/room-shared/transport';
import type { Random } from '@platform/uuid-shared/create-id';
import type { JSX } from '@solidjs/web';
import { createContext, useContext } from 'solid-js';

type CreateRoomTransportArgs = {
  readonly topic: string;
  readonly module: string;
  readonly apiUrl: string;
  readonly identity: string;
  readonly installId: string;
  readonly clientId: string;
  readonly getSessionToken: () => string | null | Promise<string | null>;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly random: Random;
};

export type CreateRoomTransport = (
  args: CreateRoomTransportArgs
) => ClientTransport;

const Ctx = createContext<CreateRoomTransport | null>(null);

export function RoomTransportFactoryProvider(props: {
  readonly children: JSX.Element;
  readonly createTransport: CreateRoomTransport;
}): JSX.Element {
  return <Ctx value={props.createTransport}>{props.children}</Ctx>;
}

export function useCreateRoomTransport(): CreateRoomTransport {
  const createTransport = useContext(Ctx);
  if (createTransport === null) {
    throw new Error('RoomTransportFactoryProvider is required');
  }
  return createTransport;
}
