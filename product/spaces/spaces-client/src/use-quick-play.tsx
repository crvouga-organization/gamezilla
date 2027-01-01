import { createSteadyEffect } from '@platform/clock-client/steady';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  changeDestination,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { type Accessor, createMemo, onCleanup, untrack } from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { quickPlayHref } from './space-routes';
import { preloadSpaceEntry } from './space-screen-module';
import { useHostedSpaceId } from './use-hosted-space-id';
import { useStartSpace } from './use-start-space';

export type QuickPlay = {
  readonly play: (game: string, kind: QuickPlayKind) => void;
};

function useOnceTrue(source: Accessor<boolean>): Promise<void> {
  const reached = createMemo<boolean>((was) => was === true || source());
  const waiting = Promise.withResolvers<void>();
  createSteadyEffect(reached, (ready) => {
    if (ready) waiting.resolve();
  });
  onCleanup(() => waiting.resolve());
  return waiting.promise;
}

function usePrepareSpace() {
  const startSpace = useStartSpace();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const waitForPaint = useWaitForPaint();
  const hosted = useHostedSpaceId(useMyId());
  const hostedKnown = useOnceTrue(hosted.ready);
  let creating: ReturnType<typeof startSpace> | undefined;
  return async (current: () => boolean): Promise<string | null> => {
    if (!(await waitForPaint()) || !current()) return null;
    void preloadSpaceEntry();
    ensureGamesLoaded();
    await hostedKnown;
    if (!current()) return null;
    if (creating === undefined) {
      const running = untrack(hosted.id);
      if (running !== null) return running;
      creating = startSpace().finally(() => {
        creating = undefined;
      });
    }
    const started = await creating;
    return current() && started.kind === 'created' ? started.spaceId : null;
  };
}

export function useOwnSpace(): () => Promise<string | null> {
  const prepare = usePrepareSpace();
  let left = false;
  onCleanup(() => {
    left = true;
  });
  return () => prepare(() => !left);
}

export function useQuickPlay(): QuickPlay {
  const { t } = useLingui();
  const report = useOutcome();
  const router = useRouter();
  const prepare = usePrepareSpace();
  const active = useScreenActive();
  // Tabs stay mounted. Returning to a tab must not revive an earlier choice.
  let opening: symbol | undefined;
  const cancel = (): void => {
    opening = undefined;
  };
  createSteadyEffect(active, (shown) => {
    if (!shown) cancel();
  });
  onCleanup(cancel);

  const play = (game: string, kind: QuickPlayKind): void => {
    if (opening !== undefined || !untrack(active)) return;
    const request = Symbol();
    opening = request;
    const current = () => opening === request && untrack(active);
    void prepare(current)
      .then((spaceId) => {
        if (spaceId === null || !current()) return;
        changeDestination(router, {
          visit: quickPlayHref(spaceId, game, kind),
        });
      })
      .catch(() => {
        if (!current()) return;
        report({
          result: 'failed',
          message: t`Couldn't start a game`,
        });
      })
      .finally(() => {
        if (opening === request) cancel();
      });
  };
  return { play };
}
