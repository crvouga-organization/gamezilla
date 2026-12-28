import type { LiveSessionResult } from '@product/observatory-shared/live-session-query';
import type { LiveWatchState } from './live-watch-screen-view';
import type { ObservedRead } from './observed-read';

export type WatchAttempt = 'none' | 'refused' | 'working';

export function liveWatchState(input: {
  readonly read: ObservedRead<LiveSessionResult>;
  readonly attempt: WatchAttempt;
  readonly lastUsername: string | null;
}): LiveWatchState {
  const session = input.read.value;
  if (session === undefined)
    return input.read.failed || input.attempt === 'refused'
      ? { kind: 'failed' }
      : { kind: 'loading' };
  if (!session.online) return { kind: 'offline', username: input.lastUsername };
  if (input.read.failed || input.attempt === 'refused')
    return { kind: 'watching', entry: session.entry, stale: true };
  return { kind: 'watching', entry: session.entry };
}
