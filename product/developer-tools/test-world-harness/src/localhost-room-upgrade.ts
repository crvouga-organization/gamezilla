import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import {
  type localhostRoomBridge,
  ROOM_UPGRADE_HEADER,
} from './localhost-room-bridge';

type Bridge = ReturnType<typeof localhostRoomBridge>;

export async function forwardHarnessRoomRequest(
  request: Request,
  ports: {
    bridge: Bridge;
    createId: () => string;
    forward: (request: Request) => Promise<Response>;
    upgrade: (transport: ClientTransport) => boolean;
  }
): Promise<Response | undefined> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return ports.forward(request);
  const ticket = ports.createId();
  const headers = new Headers(request.headers);
  headers.set(ROOM_UPGRADE_HEADER, ticket);
  const response = await ports.forward(new Request(request, { headers }));
  const transport = ports.bridge.take(ticket);
  if (response.status !== 101 || transport === undefined) return response;
  if (ports.upgrade(transport)) return undefined;
  ports.bridge.close(transport);
  return new Response('Room upgrade failed', { status: 500 });
}
