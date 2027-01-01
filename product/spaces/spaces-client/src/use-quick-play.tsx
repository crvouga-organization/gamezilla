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
  readonly cancel: () => void;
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
  const { t } = useLingui();
  const report = useOutcome();
  return (gameId: string, format: OnlineFormat, release: () => void) =>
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
      interrupted(inSettings) {
        if (!inSettings) release();
        report({
          result: 'failed',
          message: inSettings
            ? t`Search didn't start. Check the settings and try again.`
            : t`Search didn't start in time. Choose a game to try again.`,
        });
      },
    });
}

type Opening = {
  readonly game: string;
  readonly kind: QuickPlayKind;
  readonly online: boolean;
  readonly stop?: (() => void) | undefined;
};

export function useQuickPlay(): QuickPlay {
  const { t } = useLingui();
  const report = useOutcome();
  const router = useRouter();
  const match = useMatchPress(router.currentHref);
  const prepare = usePrepareSpace();
  const active = useScreenActive();
  let opening: Opening | undefined;
  const cancel = (): void => {
    opening?.stop?.();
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
    if (!untrack(active)) return;
    const online = format !== undefined;
    if (
      opening?.game === game &&
      opening.kind === kind &&
      opening.online === online
    )
      return;
    cancel();
    const destination = format && match?.(game, format, cancel);
    const request = { game, kind, online, stop: destination?.cancel };
    opening = request;
    const current = () => opening === request && untrack(active);
    void prepare(current)
      .then((spaceId) => {
        if (spaceId === null || !current()) return;
        const visit = destination
          ? destination(spaceId)
          : quickPlayHref(spaceId, game, kind);
        if (visit) changeDestination(router, { visit });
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
    cancel,
    find: match ? (game, format) => play(game, 'person', format) : undefined,
  };
}
