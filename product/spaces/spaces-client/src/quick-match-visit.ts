import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Clock, Timers } from '@platform/clock-shared/types';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import type { AppLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import type { OnlineFormat } from '@product/quick-play-client/quick-play-games';
import {
  createContext,
  createSignal,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import { spaceGameHref } from './space-routes';

export type CasualMatch = {
  readonly gameId: string;
  readonly spaceId: string;
  readonly actorId: string;
  readonly format: OnlineFormat;
};

type Press = {
  readonly gameId: string;
  readonly actorId: string;
  readonly format: OnlineFormat;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly lifecycle: AppLifecycle;
  readonly currentHref: () => string;
  readonly visitId: string;
};

const REQUEST_LIFETIME_MS = 15_000;

function fromPress(press: Press, cancel: () => void) {
  const source = press.currentHref();
  const expires = press.clock.now() + REQUEST_LIFETIME_MS;
  const available = () =>
    press.lifecycle.isForeground() && press.lifecycle.isOnline();
  const unsubscribe = press.lifecycle.subscribe(() => {
    if (!available()) cancel();
  });
  const timer = press.timers.setTimeout(cancel, REQUEST_LIFETIME_MS);
  let arrived = false;
  return {
    live: () => available() && press.clock.now() < expires,
    routeChanged(destination: string) {
      const current = press.currentHref();
      if (current === destination) arrived = true;
      return arrived ? current !== destination : current !== source;
    },
    close() {
      unsubscribe();
      press.timers.clearTimeout(timer);
    },
  };
}

type Arrival = CasualMatch & {
  readonly href: string;
  readonly currentHref: () => string;
};

export function createQuickMatchVisit() {
  const [next, setNext] = createSignal<Arrival | null>(null);
  const [ready, setReady] = createSignal<CasualMatch | null>(null);
  let trip: ReturnType<typeof fromPress> | undefined;
  const clear = () => {
    trip?.close();
    trip = undefined;
    setReady(null);
    setNext(null);
  };
  onCleanup(clear);
  createSteadyEffect(
    () => next()?.currentHref(),
    () => {
      const target = untrack(next);
      if (target && trip?.routeChanged(target.href)) clear();
    }
  );
  return {
    clear,
    ready,
    prepare(press: Press) {
      clear();
      const current = fromPress(press, () => {
        if (trip === current) clear();
      });
      trip = current;
      return (spaceId: string) => {
        if (trip !== current || !current.live() || untrack(next)) return;
        const { gameId, actorId, format, currentHref } = press;
        const href = spaceGameHref(spaceId, gameId, {
          play: 'person',
          visit: press.visitId,
        });
        setNext({ gameId, actorId, format, spaceId, href, currentHref });
        return href;
      };
    },
    target(spaceId: string, gameId: string) {
      const match = next();
      return match?.spaceId === spaceId &&
        match.gameId === gameId &&
        match.currentHref() === match.href
        ? match
        : null;
    },
    arrive(match: Arrival) {
      if (untrack(next) === match && trip?.live()) setReady(match);
    },
    take(match: CasualMatch) {
      const target = untrack(next);
      if (!target || target !== match || untrack(ready) !== match) return false;
      const allowed = !!trip?.live() && target.currentHref() === target.href;
      clear();
      return allowed;
    },
  };
}

export const QuickMatchContext = createContext<ReturnType<
  typeof createQuickMatchVisit
> | null>(null);
export function useQuickMatchVisit() {
  const visit = useContext(QuickMatchContext);
  const active = useScreenActive();
  return visit ? { ...visit, active } : null;
}
