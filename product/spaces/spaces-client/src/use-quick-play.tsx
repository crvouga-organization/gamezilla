import { useClock, useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import {
  changeDestination,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useCreateId } from '@platform/uuid-client/solid';
import { useMyId } from '@product/auth-client/use-current-user';
import type { OnlineFormat } from '@product/quick-play-client/quick-play-games';
import type { QuickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { type Accessor, createMemo, onCleanup, untrack } from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { useQuickMatchVisit } from './quick-match-visit';
import { quickPlayHref } from './space-routes';
import { preloadSpaceEntry } from './space-screen-module';
import { useHostedSpaceId } from './use-hosted-space-id';
import { useStartSpace } from './use-start-space';

export type QuickPlay = {
  readonly play: (game: string, kind: QuickPlayKind) => void;
  readonly find?: ((game: string, format: OnlineFormat) => void) | undefined;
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
  const create = () => {
    creating ??= startSpace().finally(() => {
      creating = undefined;
    });
    return creating;
  };
  return async (current: () => boolean): Promise<string | null> => {
    const pending = creating;
    if (!(await waitForPaint()) || !current()) return null;
    void preloadSpaceEntry();
    ensureGamesLoaded();
    await hostedKnown;
    if (!current()) return null;
    const running = untrack(hosted.id);
    if (running !== null) return running;
    const started = await (pending ?? create());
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

function useMatchPress(currentHref: (() => string) | undefined) {
  const visit = useQuickMatchVisit();
  if (!visit || !currentHref) return;
  const clock = useClock();
  const timers = useTimers();
  const lifecycle = useAppLifecycle();
  const createId = useCreateId();
  const myId = useMyId();
  return (gameId: string, format: OnlineFormat) =>
    visit.prepare({
      actorId: myId(),
      currentActor: myId,
      gameId,
      format,
      clock,
      timers,
      lifecycle,
      currentHref,
      visitId: createId(),
    });
}

export function useQuickPlay(): QuickPlay {
  const { t } = useLingui();
  const report = useOutcome();
  const router = useRouter();
  const match = useMatchPress(router.currentHref);
  const prepare = usePrepareSpace();
  const active = useScreenActive();
  let opening: symbol | undefined;
  const cancel = (): void => {
    opening = undefined;
  };
  createSteadyEffect(active, (shown) => {
    if (!shown) cancel();
  });
  onCleanup(cancel);

  const play = (
    game: string,
    kind: QuickPlayKind,
    format?: OnlineFormat
  ): void => {
    if (opening !== undefined || !untrack(active)) return;
    const request = Symbol();
    opening = request;
    const destination = format && match?.(game, format);
    const current = () => opening === request && untrack(active);
    void prepare(current)
      .then((spaceId) => {
        if (spaceId === null || !current()) return;
        changeDestination(router, {
          visit: destination?.(spaceId) ?? quickPlayHref(spaceId, game, kind),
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
  return {
    play,
    find: match ? (game, format) => play(game, 'person', format) : undefined,
  };
}
