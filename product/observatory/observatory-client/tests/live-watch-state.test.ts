import { describe, expect, test } from 'bun:test';
import { liveWatchState } from '@product/observatory-client/live-watch-state';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';

const ENTRY: OnlineNowEntry = {
  sessionId: '5b0e7c2a-0000-4000-8000-0000000000a1',
  username: 'bob',
  avatarConfig: null,
  accountId: 'acc-bob',
  place: 'spaces',
  activity: 'browsing',
  game: null,
  heartbeatAtMs: 1,
};

const NOTHING = { value: undefined, loading: true, failed: false } as const;

describe('watching live, what the screen shows', () => {
  test('it opens loading, not ended', () => {
    expect(
      liveWatchState({ read: NOTHING, attempt: 'none', lastUsername: null })
    ).toEqual({ kind: 'loading' });
  });

  test.each([
    [{ ...NOTHING, loading: false, failed: true }, 'none'],
    [NOTHING, 'refused'],
  ] as const)(
    'a read or a watch that failed with nothing shown is failed',
    (read, attempt) => {
      expect(liveWatchState({ read, attempt, lastUsername: null })).toEqual({
        kind: 'failed',
      });
    }
  );

  test('their public activity is shown', () => {
    expect(
      liveWatchState({
        read: {
          value: { online: true, entry: ENTRY },
          loading: false,
          failed: false,
        },
        attempt: 'working',
        lastUsername: null,
      })
    ).toEqual({ kind: 'watching', entry: ENTRY });
  });

  test.each([
    [true, 'working'],
    [false, 'refused'],
  ] as const)(
    'a failed read (%s) or watch (%s) marks the last known activity as stale',
    (failed, attempt) => {
      expect(
        liveWatchState({
          read: {
            value: { online: true, entry: ENTRY },
            loading: false,
            failed,
          },
          attempt,
          lastUsername: null,
        })
      ).toEqual({ kind: 'watching', entry: ENTRY, stale: true });
    }
  );

  test('when they leave, the screen names who was watched', () => {
    expect(
      liveWatchState({
        read: { value: { online: false }, loading: false, failed: false },
        attempt: 'working',
        lastUsername: 'bob',
      })
    ).toEqual({ kind: 'offline', username: 'bob' });
  });
});
