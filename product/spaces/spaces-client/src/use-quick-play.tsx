import { createSteadyEffect } from '@platform/clock-client/steady';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  changeDestination,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { quickPlayHref } from './space-routes';
import { preloadSpaceEntry } from './space-screen-module';
import { useHostedSpaceId } from './use-hosted-space-id';
import { useStartSpace } from './use-start-space';

export type QuickPlay = {
  readonly play: (game: string, kind: QuickPlayKind) => void;
};

function useOnceTrue(source: Accessor<boolean>): () => Promise<void> {
  const reached = createMemo<boolean>((was) => was === true || source());
  const waiting = new Set<() => void>();
  let answered = false;
  createSteadyEffect(reached, (ready) => {
    answered = ready;
    if (!ready) return;
    for (const resolve of waiting) resolve();
    waiting.clear();
  });
  return () =>
    answered
      ? Promise.resolve()
      : new Promise<void>((resolve) => waiting.add(resolve));
}

export function useOwnSpace(): () => Promise<string | null> {
  const startSpace = useStartSpace();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const waitForPaint = useWaitForPaint();
  const hosted = useHostedSpaceId(useMyId());
  const hostedKnown = useOnceTrue(hosted.ready);
  let left = false;
  onCleanup(() => {
    left = true;
  });

  const runningOrStarted = async (): Promise<string | null> => {
    await hostedKnown();
    const running = untrack(hosted.id);
    if (running !== null) return running;
    const started = await startSpace();
    return started.kind === 'created' ? started.spaceId : null;
  };
  return async () => {
    if (!(await waitForPaint())) return null;
    void preloadSpaceEntry();
    ensureGamesLoaded();
    const spaceId = await runningOrStarted();
    return left ? null : spaceId;
  };
}

export function useQuickPlay(): QuickPlay {
  const { t } = useLingui();
  const report = useOutcome();
  const router = useRouter();
  const ownSpace = useOwnSpace();
  const [opening, setOpening] = createSignal<string>();
  let left = false;
  onCleanup(() => {
    left = true;
  });

  const open = async (game: string, kind: QuickPlayKind): Promise<void> => {
    const spaceId = await ownSpace();
    if (spaceId === null) return;
    changeDestination(router, { visit: quickPlayHref(spaceId, game, kind) });
  };
  const play = (game: string, kind: QuickPlayKind): void => {
    if (untrack(opening) !== undefined) return;
    setOpening(game);
    void open(game, kind)
      .catch(() =>
        report({
          result: 'failed',
          message: t`Couldn't start a game`,
        })
      )
      .finally(() => {
        if (!left) setOpening(undefined);
      });
  };
  return { play };
}
