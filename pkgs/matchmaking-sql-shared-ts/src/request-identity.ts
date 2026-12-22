export class RequestIdReusedError extends Error {
  override readonly name = 'RequestIdReusedError';

  constructor() {
    super('matchmaking: requestId belongs to a different command');
  }
}
