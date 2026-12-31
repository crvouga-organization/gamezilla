import {
  ROOM_ENDED,
  SPACE_ROOM_MODULE_NAME,
} from '@product/spaces-shared/space-room-topic';
import {
  apiUrlToRoomAdmissionUrl,
  requestRoomTicket,
} from '@product/spaces-shared/space-room-url';

export type SpaceRoomAdmission =
  | { readonly verdict: 'admitted' }
  | {
      readonly verdict: 'refused';
      readonly reason: string;
      readonly ended: boolean;
    }
  | { readonly verdict: 'unknown'; readonly reason: string };

function errorTextOf(body: unknown): string {
  if (typeof body !== 'object' || body === null || !('error' in body))
    return 'refused';
  return typeof body.error === 'string' ? body.error : 'refused';
}

async function refusalReason(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    return errorTextOf(body);
  } catch {
    return 'refused';
  }
}

export async function readSpaceRoomAdmission(
  response: Response
): Promise<SpaceRoomAdmission> {
  if (response.ok) return { verdict: 'admitted' };
  if (response.status === 403) {
    const reason = await refusalReason(response);
    return { verdict: 'refused', reason, ended: reason === ROOM_ENDED };
  }
  return { verdict: 'unknown', reason: `status ${response.status}` };
}

type FetchSpaceRoomAdmissionArgs = {
  readonly fetch: (url: string, init?: RequestInit) => Promise<Response>;
  readonly apiUrl: string;
  readonly spaceId: string;
  readonly installId: string | null;
  readonly sessionToken: string | null;
};

export async function fetchSpaceRoomAdmission(
  args: FetchSpaceRoomAdmissionArgs
): Promise<SpaceRoomAdmission> {
  try {
    const topic = `space:${args.spaceId}`;
    const roomTicket = await requestRoomTicket(
      (url, init) => args.fetch(url, init),
      {
        apiUrl: args.apiUrl,
        topic,
        installId: args.installId,
        sessionToken: args.sessionToken,
      }
    );
    const response = await args.fetch(
      apiUrlToRoomAdmissionUrl({
        apiUrl: args.apiUrl,
        topic,
        module: SPACE_ROOM_MODULE_NAME,
        roomTicket,
        installId: args.installId,
        clientId: null,
      })
    );
    return await readSpaceRoomAdmission(response);
  } catch (cause) {
    return {
      verdict: 'unknown',
      reason: cause instanceof Error ? cause.message : String(cause),
    };
  }
}
