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
  createEffect,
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
  createEffect(reached, (ready) => {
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

export function useQuickPlay(): QuickPlay {
  const { t } = useLingui();
  const report = useOutcome();
  const router = useRouter();
  const startSpace = useStartSpace();
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const waitForPaint = useWaitForPaint();
  const hosted = useHostedSpaceId(useMyId());
  const hostedKnown = useOnceTrue(hosted.ready);
  const [opening, setOpening] = createSignal<string>();
  let left = false;
  onCleanup(() => {
    left = true;
  });

  const ownSpace = async (): Promise<string | null> => {
    await hostedKnown();
    const running = untrack(hosted.id);
    if (running !== null) return running;
    const started = await startSpace();
    return started.kind === 'created' ? started.spaceId : null;
  };
  const open = async (game: string, kind: QuickPlayKind): Promise<void> => {
    if (!(await waitForPaint())) return;
    void preloadSpaceEntry();
    ensureGamesLoaded();
    const spaceId = await ownSpace();
    if (left || spaceId === null) return;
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
