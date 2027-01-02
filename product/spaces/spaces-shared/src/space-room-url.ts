import {
  SPACE_ROOM_MODULE_NAME,
  SPACE_ROOM_SCHEMA_VERSION,
} from '@product/app-module-shared/room-schema';

export type SpaceRoomWebSocketUrlArgs = {
  apiUrl: string;
  topic: string;
  module: string;
  roomTicket: string | null;
  matchGrant?: string | null;
  installId: string | null;
  clientId: string | null;
};

export type RoomAdmissionCredentials = {
  readonly ticket: string | null;
  readonly matchGrant: string | null;
};

export function apiUrlToRoomWebSocketUrl(
  args: SpaceRoomWebSocketUrlArgs
): string {
  const { apiUrl, topic, roomTicket, matchGrant, installId, clientId } = args;
  const base = apiUrl.replace(/\/$/, '');
  const wsBase = base.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
  const u = new URL(`${wsBase}/api/room`);
  u.searchParams.set('topic', topic);
  u.searchParams.set('module', args.module);
  if (args.module === SPACE_ROOM_MODULE_NAME)
    u.searchParams.set('roomSchema', SPACE_ROOM_SCHEMA_VERSION);
  if (roomTicket !== null && roomTicket.length > 0) {
    u.searchParams.set('ticket', roomTicket);
  }
  if (
    matchGrant !== undefined &&
    matchGrant !== null &&
    matchGrant.length > 0
  ) {
    u.searchParams.set('matchGrant', matchGrant);
  }
  if (installId !== null && installId.length > 0) {
    u.searchParams.set('anonId', installId);
  }
  if (clientId !== null && clientId.length > 0) {
    u.searchParams.set('clientId', clientId);
  }
  return u.toString();
}

export type RoomTicketPost = (
  url: string,
  init: RequestInit
) => Promise<Response>;

export async function requestRoomAdmission(
  post: RoomTicketPost,
  args: Pick<SpaceRoomWebSocketUrlArgs, 'apiUrl' | 'topic' | 'installId'> & {
    readonly sessionToken: string | null;
  }
): Promise<RoomAdmissionCredentials> {
  const { apiUrl, topic, installId, sessionToken } = args;
  if (sessionToken === null || sessionToken.trim() === '') {
    return { ticket: null, matchGrant: null };
  }
  const headers = new Headers({
    Authorization: `Bearer ${sessionToken}`,
    'Content-Type': 'application/json',
  });
  if (installId !== null) headers.set('x-anon-id', installId);
  const response = await post(`${apiUrl.replace(/\/$/, '')}/api/room/ticket`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ topic }),
    redirect: 'error',
  });
  if (!response.ok)
    throw new Error(
      `Room ticket request failed with status ${response.status}`
    );
  const body: unknown = await response.json();
  if (
    typeof body !== 'object' ||
    body === null ||
    !('ticket' in body) ||
    typeof body.ticket !== 'string' ||
    body.ticket.length === 0
  ) {
    throw new Error('Room ticket response is invalid');
  }
  const matchGrant =
    'matchGrant' in body &&
    typeof body.matchGrant === 'string' &&
    body.matchGrant.length > 0
      ? body.matchGrant
      : null;
  return { ticket: body.ticket, matchGrant };
}

export async function requestRoomTicket(
  post: RoomTicketPost,
  args: Pick<SpaceRoomWebSocketUrlArgs, 'apiUrl' | 'topic' | 'installId'> & {
    readonly sessionToken: string | null;
  }
): Promise<string | null> {
  return (await requestRoomAdmission(post, args)).ticket;
}

export function apiUrlToRoomAdmissionUrl(
  args: SpaceRoomWebSocketUrlArgs
): string {
  const u = new URL(apiUrlToRoomWebSocketUrl(args));
  u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
  return u.toString();
}
