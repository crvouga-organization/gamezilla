import type { TabLocks } from '@platform/browser-shared/tab-locks';

export const PLAYING_LOCK = 'live-update-playing:';

export function createPlayingTabs(
  locks: Pick<TabLocks, 'hold' | 'held'> | null,
  tab: string
) {
  const mine = PLAYING_LOCK + tab;
  let release: (() => void) | undefined;
  return {
    report: (isPlaying: boolean): void => {
      if (!isPlaying) {
        release?.();
        release = undefined;
        return;
      }
      if (release !== undefined || locks === null) return;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      void locks.hold(mine, {}, () => held).catch(() => undefined);
    },
    isAnotherPlaying: async (): Promise<boolean> => {
      const names = (await locks?.held().catch(() => [])) ?? [];
      return names.some(
        (name) => name.startsWith(PLAYING_LOCK) && name !== mine
      );
    },
  };
}
