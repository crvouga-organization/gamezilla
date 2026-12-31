import { describe, expect, it } from 'bun:test';
import { gameSessionReferenceFor } from '../src/game-session-reference';

const cancelled = {
  id: 'old-game',
  revision: 3,
  status: 'cancelled' as const,
};

describe('gameSessionReferenceFor', () => {
  it('starts a fresh game from a cancelled session instead of reusing it', () => {
    expect(
      gameSessionReferenceFor({ current: cancelled, cancelled }, 'create')
    ).toEqual({ gameId: null, revision: 0 });
  });

  it('reuses a live session for create', () => {
    const active = {
      id: 'live-game',
      revision: 1,
      status: 'active' as const,
    };
    expect(
      gameSessionReferenceFor({ current: active, cancelled: null }, 'create')
    ).toEqual({ gameId: 'live-game', revision: 1 });
  });

  it('still starts from the cancelled game for rematch and start', () => {
    expect(
      gameSessionReferenceFor({ current: null, cancelled }, 'start')
    ).toEqual({ gameId: 'old-game', revision: 3 });
  });

  it('keeps other operations on the current session', () => {
    expect(
      gameSessionReferenceFor({ current: cancelled, cancelled }, 'claim')
    ).toEqual({ gameId: 'old-game', revision: 3 });
  });
});
