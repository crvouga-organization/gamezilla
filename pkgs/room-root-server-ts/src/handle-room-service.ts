import {
  isMessageEnvelope,
  isPlainRecord,
} from '@pkgs/message-shared-ts/message';
import type {
  RoomCommandPayload,
  RoomEvent,
  RoomState,
} from '@pkgs/room-root-shared-ts/types';
import type { RoomServer } from './room-server';

type ServiceControl<Identity> = {
  identity: Identity;
  disconnect: (identity: string | null) => void;
};

type ServiceBody = Record<string, unknown>;

const NO_CONTENT = (): Response => new Response(null, { status: 204 });
const BAD_REQUEST = (): Response => new Response(null, { status: 400 });

export type ParsedRoomServiceRequest =
  | { readonly ok: true; readonly body: ServiceBody }
  | { readonly ok: false; readonly response: Response };

export async function parseRoomServiceRequest(
  request: Request
): Promise<ParsedRoomServiceRequest> {
  if (request.method !== 'POST')
    return { ok: false, response: new Response(null, { status: 405 }) };
  const input: unknown = await request.json();
  if (!isPlainRecord(input)) return { ok: false, response: BAD_REQUEST() };
  return { ok: true, body: input };
}

export function isAuthorityServiceRequest(body: ServiceBody): boolean {
  return body['operation'] === 'authority';
}

export function disconnectServiceIdentity(
  body: ServiceBody
):
  | { readonly valid: true; readonly identity: string | null }
  | { readonly valid: false }
  | null {
  if (body['operation'] !== 'disconnect') return null;
  const identity = body['identity'];
  if (identity !== null && typeof identity !== 'string')
    return { valid: false };
  return { valid: true, identity };
}

export async function handleRoomServiceBody<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  body: ServiceBody,
  server: RoomServer<S, C, E, Identity>,
  control: ServiceControl<Identity>
): Promise<Response> {
  const answer = await dispatchServiceOperation(body, server, control);
  return answer ?? BAD_REQUEST();
}

export async function handleRoomService<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  request: Request,
  server: RoomServer<S, C, E, Identity>,
  control: ServiceControl<Identity>
): Promise<Response> {
  const parsed = await parseRoomServiceRequest(request);
  if (!parsed.ok) return parsed.response;
  return handleRoomServiceBody(parsed.body, server, control);
}

async function dispatchServiceOperation<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  input: ServiceBody,
  server: RoomServer<S, C, E, Identity>,
  control: ServiceControl<Identity>
): Promise<Response | null> {
  switch (input['operation']) {
    case 'authority':
      return Response.json({ authority: server.hasAuthority() });
    case 'availability':
      return availabilityOperation(input, server);
    case 'read':
      return Response.json(await server.readCommittedState());
    case 'send':
      return sendOperation(input, server, control);
    case 'erase':
      return eraseOperation(input, server, control);
    case 'disconnect':
      return disconnectOperation(input, server, control);
    default:
      return null;
  }
}

async function availabilityOperation<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  input: ServiceBody,
  server: RoomServer<S, C, E, Identity>
): Promise<Response | null> {
  const available = input['available'];
  if (typeof available !== 'boolean') return null;
  await server.setAvailability(available);
  return NO_CONTENT();
}

async function sendOperation<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  input: ServiceBody,
  server: RoomServer<S, C, E, Identity>,
  control: ServiceControl<Identity>
): Promise<Response | null> {
  const commandId = input['commandId'];
  const payload = input['payload'];
  if (typeof commandId !== 'string' || commandId.length === 0) return null;
  if (!isMessageEnvelope(payload)) return null;
  const leaving = input['disconnect'];
  if (leaving !== undefined && leaving !== null && typeof leaving !== 'string')
    return null;
  const receipt = await server.injectServiceCommand({
    id: commandId,
    payload,
    identity: control.identity,
  });
  if (leaving === undefined) return Response.json(receipt);
  server.disconnectActor(leaving);
  control.disconnect(leaving);
  return Response.json({ ...receipt, disconnected: true });
}

async function eraseOperation<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  input: ServiceBody,
  server: RoomServer<S, C, E, Identity>,
  control: ServiceControl<Identity>
): Promise<Response | null> {
  const identity = input['identity'];
  const replacement = input['replacement'];
  if (typeof identity !== 'string' || identity.length === 0) return null;
  if (typeof replacement !== 'string' || replacement.length === 0) return null;
  await server.eraseIdentity({ identity, replacement });
  control.disconnect(identity);
  return NO_CONTENT();
}

function disconnectOperation<
  S extends RoomState,
  C extends RoomCommandPayload,
  E extends RoomEvent,
  Identity,
>(
  input: ServiceBody,
  server: RoomServer<S, C, E, Identity>,
  control: ServiceControl<Identity>
): Response | null {
  const identity = input['identity'];
  if (identity !== null && typeof identity !== 'string') return null;
  server.disconnectActor(identity);
  control.disconnect(identity);
  return NO_CONTENT();
}
