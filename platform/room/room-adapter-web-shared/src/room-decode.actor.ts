import { type ActorDefinition, actorEntry } from '@platform/async-shared/actor';

export function decodeRoom(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

export const roomDecode: ActorDefinition<string, unknown> = {
  name: 'room-decode',
  input: (value): value is string => typeof value === 'string',
  // RoomClient still validates the complete wire schema before dispatch.
  output: (value): value is unknown =>
    typeof value !== 'function' && typeof value !== 'symbol',
  create: () => decodeRoom,
};
export default actorEntry(roomDecode);
