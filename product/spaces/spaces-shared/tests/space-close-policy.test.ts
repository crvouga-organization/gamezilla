import { expect, test } from 'bun:test';
import {
  canAutoCloseIdleSpace,
  DEFAULT_IDLE_AUTO_CLOSE_MS,
  evaluateSpaceCloseRisk,
  nextIdleAutoCloseAt,
} from '../src/space-close-policy';

const SAFE_RISK = evaluateSpaceCloseRisk({
  isHost: true,
  otherPresentMemberIds: [],
  heldGameId: null,
});

const UNSAFE_USERS_RISK = evaluateSpaceCloseRisk({
  isHost: true,
  otherPresentMemberIds: ['bob'],
  heldGameId: null,
});

const UNSAFE_GAME_RISK = evaluateSpaceCloseRisk({
  isHost: true,
  otherPresentMemberIds: [],
  heldGameId: 'board-game',
});

test('a solo host space with no active game or lesson is safe to close without warning', () => {
  const risk = evaluateSpaceCloseRisk({
    isHost: true,
    otherPresentMemberIds: [],
    heldGameId: null,
    hasActiveLesson: false,
    hasUnconfirmedChanges: false,
  });
  expect(risk).toEqual({
    safe: true,
    kicksOtherUsers: false,
    otherUserCount: 0,
    hasUnsavedProgress: false,
    heldGameId: null,
    reasons: [],
  });
});

test('a host closing with other present users warns and deduplicates multi-device users', () => {
  const risk = evaluateSpaceCloseRisk({
    isHost: true,
    otherPresentMemberIds: ['bob', 'bob', 'carol', ''],
    heldGameId: null,
  });
  expect(risk.safe).toBe(false);
  expect(risk.kicksOtherUsers).toBe(true);
  expect(risk.otherUserCount).toBe(2);
  expect(risk.hasUnsavedProgress).toBe(false);
  expect(risk.reasons).toEqual(['other-users']);
});

test('a host closing with an in-progress game, active lesson, or unconfirmed edits warns about unsaved progress', () => {
  expect(
    evaluateSpaceCloseRisk({
      isHost: true,
      otherPresentMemberIds: [],
      heldGameId: 'board-game',
    })
  ).toMatchObject({
    safe: false,
    kicksOtherUsers: false,
    hasUnsavedProgress: true,
    heldGameId: 'board-game',
    reasons: ['unsaved-progress'],
  });

  expect(
    evaluateSpaceCloseRisk({
      isHost: true,
      otherPresentMemberIds: [],
      heldGameId: null,
      hasActiveLesson: true,
    })
  ).toMatchObject({
    safe: false,
    hasUnsavedProgress: true,
    reasons: ['unsaved-progress'],
  });

  expect(
    evaluateSpaceCloseRisk({
      isHost: true,
      otherPresentMemberIds: [],
      heldGameId: null,
      hasUnconfirmedChanges: true,
    })
  ).toMatchObject({
    safe: false,
    hasUnsavedProgress: true,
    reasons: ['unsaved-progress'],
  });
});

test('a host closing with both other users and active play reports both loss reasons', () => {
  const risk = evaluateSpaceCloseRisk({
    isHost: true,
    otherPresentMemberIds: ['bob'],
    heldGameId: 'card-game',
  });
  expect(risk.safe).toBe(false);
  expect(risk.reasons).toEqual(['other-users', 'unsaved-progress']);
});

test('a guest leaving never kicks other users and is safe unless progress would be lost', () => {
  const safeGuest = evaluateSpaceCloseRisk({
    isHost: false,
    otherPresentMemberIds: ['alice', 'carol'],
    heldGameId: null,
  });
  expect(safeGuest.safe).toBe(true);
  expect(safeGuest.kicksOtherUsers).toBe(false);
  expect(safeGuest.otherUserCount).toBe(0);

  const activeGuest = evaluateSpaceCloseRisk({
    isHost: false,
    otherPresentMemberIds: ['alice'],
    heldGameId: 'board-game',
  });
  expect(activeGuest.safe).toBe(false);
  expect(activeGuest.kicksOtherUsers).toBe(false);
  expect(activeGuest.hasUnsavedProgress).toBe(true);
  expect(activeGuest.reasons).toEqual(['unsaved-progress']);
});

test('auto-closes a safe space once idle reaches the threshold', () => {
  const started = 1_000;
  expect(
    nextIdleAutoCloseAt({
      risk: SAFE_RISK,
      lastActivityMs: started,
      nowMs: started,
    })
  ).toBe(started + DEFAULT_IDLE_AUTO_CLOSE_MS);

  expect(
    canAutoCloseIdleSpace({
      risk: SAFE_RISK,
      lastActivityMs: started,
      nowMs: started + DEFAULT_IDLE_AUTO_CLOSE_MS - 1,
    })
  ).toBe(false);

  expect(
    canAutoCloseIdleSpace({
      risk: SAFE_RISK,
      lastActivityMs: started,
      nowMs: started + DEFAULT_IDLE_AUTO_CLOSE_MS,
    })
  ).toBe(true);
});

test('never auto-closes when other users are present, a game is active, or a live preview is subscribed', () => {
  const farFuture = 1_000 + DEFAULT_IDLE_AUTO_CLOSE_MS * 10;
  for (const risk of [UNSAFE_USERS_RISK, UNSAFE_GAME_RISK]) {
    expect(
      nextIdleAutoCloseAt({
        risk,
        lastActivityMs: 1_000,
        nowMs: farFuture,
      })
    ).toBeNull();
    expect(
      canAutoCloseIdleSpace({
        risk,
        lastActivityMs: 1_000,
        nowMs: farFuture,
      })
    ).toBe(false);
  }

  expect(
    canAutoCloseIdleSpace({
      risk: SAFE_RISK,
      lastActivityMs: 1_000,
      nowMs: farFuture,
      previewSubscribed: true,
    })
  ).toBe(false);
});
