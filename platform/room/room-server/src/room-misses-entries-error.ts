export class RoomMissesEntriesError extends Error {
  override readonly name = 'RoomMissesEntriesError';

  constructor(topic: string) {
    super(`${topic} waits for entries that only its devices keep`);
  }
}
