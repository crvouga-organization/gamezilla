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
  readonly currentActor: () => string;
  readonly format: OnlineFormat;
  readonly clock: Clock;
  readonly timers: Timers;
  readonly lifecycle: AppLifecycle;
  readonly currentHref: () => string;
  readonly visitId: string;
  readonly interrupted: (inSettings: boolean) => void;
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
  let arrived = false;
  let target: Arrival | undefined;
  const interrupt = () => {
    const here = press.currentHref();
    const inSettings = here === target?.href;
    const notify =
      available() &&
      press.currentActor() === press.actorId &&
      (inSettings || (!arrived && here === source));
    cancel();
    if (notify) press.interrupted(inSettings);
  };
  const timer = press.timers.setTimeout(interrupt, REQUEST_LIFETIME_MS);
  return {
    interrupt,
    live: () =>
      available() &&
      press.clock.now() < expires &&
      press.actorId === press.currentActor(),
    location: () => ({
      current: press.currentHref(),
      owner: press.currentActor() === press.actorId,
    }),
    owns: (match: CasualMatch) => target === match,
    route(spaceId: string) {
      if (target) return;
      const { gameId, actorId, format, currentHref } = press;
      const href = spaceGameHref(spaceId, gameId, {
        play: 'person',
        visit: press.visitId,
      });
      target = { gameId, actorId, format, spaceId, href, currentHref };
      return target;
    },
    left(current: string) {
      const destination = target?.href;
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

type Trip = ReturnType<typeof fromPress>;

function canStart(active: Trip | null, target: Arrival) {
  return untrack(
    () => !!active?.live() && target.currentHref() === target.href
  );
}

function trackPress() {
  const [watching, watch] = createSignal<Trip | null>(null);
  const [next, setNext] = createSignal<Arrival | null>(null);
  const [ready, setReady] = createSignal<CasualMatch | null>(null);
  let active: Trip | null = null;
  let accepted: Arrival | null = null;
  const clear = () => {
    active?.close();
    active = accepted = null;
    watch(null);
    setReady(null);
    setNext(null);
  };
  onCleanup(clear);
  createSteadyEffect(
    () => watching()?.location(),
    (where) => {
      if (where && (!where.owner || active?.left(where.current))) clear();
    }
  );
  const prepare = (press: Press) => {
    clear();
    if (!press.lifecycle.isForeground() || !press.lifecycle.isOnline()) return;
    const current = fromPress(press, () => {
      if (active === current) clear();
    });
    active = current;
    watch(current);
    const route = (spaceId: string) => {
      if (active !== current || !current.live()) return;
      const match = current.route(spaceId);
      if (match) setNext(match);
      return match?.href;
    };
    return Object.assign(route, {
      cancel: () => {
        if (active === current && !untrack(next)) clear();
      },
    });
  };
  const drop = (match: CasualMatch, reason?: 'interrupted') => {
    if (!active?.owns(match)) return;
    if (reason === 'interrupted') active.interrupt();
    else clear();
  };
  const arrive = (match: Arrival) => {
    if (active?.owns(match) && untrack(active.live)) {
      accepted = match;
      setReady(match);
    }
  };
  const take = async (match: CasualMatch) => {
    await Promise.resolve();
    if (!accepted || accepted !== match) return false;
    const allowed = canStart(active, accepted);
    clear();
    return allowed;
  };
  return { ready, prepare, next, arrive, take, drop };
}

export function createQuickMatchVisit() {
  const { next, ...press } = trackPress();
  return {
    ...press,
    target(spaceId: string | null, gameId?: string) {
      const match = next();
      return match?.spaceId === spaceId &&
        (gameId === undefined || match.gameId === gameId) &&
        match.currentHref() === match.href
        ? match
        : null;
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
