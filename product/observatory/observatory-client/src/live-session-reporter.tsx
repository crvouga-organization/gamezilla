import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import {
  useClock,
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { useServerIsNeeded } from '@product/app-env-client/server-need';
import { defineSubClient } from '@product/app-module-client/client';
import { userTopic } from '@product/app-module-shared/sync';
import { useAccountIdRead } from '@product/auth-client/use-current-account-id';
import { useGuestIntroduced } from '@product/auth-client/use-guest-introduced';
import {
  isPlaceWanted,
  LIVE_CHANGE_GATHER_MS,
  LIVE_HEARTBEAT_MS,
  LIVE_HEARTBEAT_RETRY_MS,
  LIVE_HIDDEN_GRACE_MS,
  LIVE_WATCH_LEASE_MS,
} from '@product/observatory-shared/live-reporting';
import {
  LIVE_FULL_RETRY_MS,
  type LiveHeartbeat,
  type LiveHeartbeatAnswer,
} from '@product/observatory-shared/live-session';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, untrack } from 'solid-js';
import {
  type createLiveReport,
  createPatientReport,
  useLiveReportClient,
} from './live-report-client';
import { useLiveActivity } from './use-live-activity';

type LiveReport = Pick<
  ReturnType<typeof createLiveReport>,
  'heartbeat' | 'end'
>;

function waitAfter(answer: LiveHeartbeatAnswer | null): number {
  if (answer === null) return LIVE_HEARTBEAT_RETRY_MS;
  return answer.full === true ? LIVE_FULL_RETRY_MS : LIVE_HEARTBEAT_MS;
}

function sameActivity(a: LiveHeartbeat, b: LiveHeartbeat | null): boolean {
  return b !== null && a.activity === b.activity && a.game === b.game;
}

type BeatState = {
  readonly active: boolean;
  readonly turnedAway: boolean;
  readonly last: LiveHeartbeat | null;
  readonly nextDueAtMs: number | null;
};

function resumeAction(
  state: BeatState,
  doing: LiveHeartbeat,
  watched: boolean,
  nowMs: number
): { readonly kind: 'send' } | { readonly kind: 'wait'; readonly ms: number } {
  if (state.turnedAway) return { kind: 'wait', ms: LIVE_FULL_RETRY_MS };
  if (
    !state.active ||
    watched ||
    state.nextDueAtMs === null ||
    !sameActivity(doing, state.last)
  )
    return { kind: 'send' };
  const leftMs = state.nextDueAtMs - nowMs;
  return leftMs <= 0 ? { kind: 'send' } : { kind: 'wait', ms: leftMs };
}

function createBeatTimer(args: {
  readonly now: () => number;
  readonly timers: ReturnType<typeof useTimers>;
  readonly onDue: () => void;
}) {
  let beat: unknown;
  let nextDueAtMs: number | null = null;
  let generation = 0;
  return {
    generation: () => generation,
    nextDueAtMs: () => nextDueAtMs,
    clearDue: () => {
      nextDueAtMs = null;
    },
    setDueIn: (ms: number) => {
      nextDueAtMs = args.now() + ms;
    },
    stop: () => {
      generation += 1;
      args.timers.clearTimeout(beat);
      beat = undefined;
    },
    after: (ms: number) => {
      nextDueAtMs = args.now() + ms;
      beat = args.timers.setTimeout(args.onDue, ms);
    },
  };
}

function createBeats(args: {
  readonly report: LiveReport;
  readonly now: () => number;
  readonly timers: ReturnType<typeof useTimers>;
  readonly isHidden: () => boolean;
  readonly onDue: () => void;
}) {
  const timer = createBeatTimer(args);
  let last: LiveHeartbeat | null = null;
  let active = false;
  let turnedAway = false;
  const send = async (doing: LiveHeartbeat): Promise<void> => {
    timer.stop();
    if (args.isHidden()) return;
    turnedAway = false;
    const mine = timer.generation();
    last = doing;
    active = true;
    timer.setDueIn(LIVE_HEARTBEAT_MS);
    const answer = await args.report.heartbeat(doing);
    if (mine !== timer.generation() || args.isHidden()) return;
    turnedAway = answer?.full === true;
    if (turnedAway) active = false;
    timer.after(waitAfter(answer));
  };
  return {
    stop: timer.stop,
    last: () => last,
    isTurnedAway: () => turnedAway,
    takeActive: (): boolean => {
      if (!active) return false;
      active = false;
      timer.clearDue();
      return true;
    },
    gather: (): void => {
      if (turnedAway) return;
      timer.stop();
      timer.after(LIVE_CHANGE_GATHER_MS);
    },
    resume: (doing: LiveHeartbeat, watched: boolean): void => {
      const next = resumeAction(
        { active, turnedAway, last, nextDueAtMs: timer.nextDueAtMs() },
        doing,
        watched,
        args.now()
      );
      if (next.kind === 'send') void send(doing);
      else {
        timer.stop();
        timer.after(next.ms);
      }
    },
    send,
  };
}

function createWatchLease(timers: ReturnType<typeof useTimers>) {
  let lease: unknown;
  let watched = false;
  return {
    isWatched: () => watched,
    renew: (): void => {
      timers.clearTimeout(lease);
      watched = true;
      lease = timers.setTimeout(() => {
        watched = false;
      }, LIVE_WATCH_LEASE_MS);
    },
    stop: () => {
      watched = false;
      timers.clearTimeout(lease);
    },
  };
}

function useHiddenGrace(args: {
  readonly timers: ReturnType<typeof useTimers>;
  readonly visibility: ReturnType<typeof useOptionalVisibilityPort>;
  readonly isHidden: () => boolean;
  readonly onHidden: () => void;
  readonly onLeave: () => void;
  readonly onReturn: () => void;
}): void {
  let grace: unknown;
  const stop = args.visibility?.subscribe(() => {
    args.timers.clearTimeout(grace);
    if (!args.isHidden()) {
      args.onReturn();
      return;
    }
    args.onHidden();
    grace = args.timers.setTimeout(args.onLeave, LIVE_HIDDEN_GRACE_MS);
  });
  onCleanup(() => {
    args.timers.clearTimeout(grace);
    stop?.();
  });
}

export function useLiveHeartbeatLoop(args: {
  readonly report: LiveReport;
  readonly activity: () => LiveHeartbeat | null;
  readonly reporterId?: () => string | null;
  readonly onPlaceWanted?: (wanted: () => void) => () => void;
}): void {
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  const isHidden = () => visibility !== undefined && !visibility.isVisible();
  const [due, setDue] = createSignal(0);
  const beats = createBeats({
    report: args.report,
    now: useClock().now,
    timers,
    isHidden,
    onDue: () => setDue((times) => times + 1),
  });
  const watch = createWatchLease(timers);
  if (args.reporterId !== undefined)
    createSteadyEffect(args.reporterId, watch.stop);
  const report = () => {
    const doing = untrack(args.activity);
    if (doing !== null) void beats.send(doing);
  };
  const leave = () => {
    if (beats.takeActive() && !beats.isTurnedAway()) void args.report.end();
  };
  createSteadyEffect(args.activity, (doing) => {
    if (doing === null) return;
    const last = beats.last();
    if (last === null || watch.isWatched()) void beats.send(doing);
    else if (!sameActivity(doing, last)) beats.gather();
  });
  createSteadyEffect(due, (times) => {
    if (times > 0) report();
  });
  const stopWanted = args.onPlaceWanted?.(() => {
    watch.renew();
    report();
  });
  useHiddenGrace({
    timers,
    visibility,
    isHidden,
    onHidden: beats.stop,
    onLeave: leave,
    onReturn: () => {
      const doing = untrack(args.activity);
      if (doing !== null) beats.resume(doing, watch.isWatched());
    },
  });
  const stopListening = webPageLifecycle().onLeave(leave);
  onCleanup(() => {
    beats.stop();
    watch.stop();
    stopWanted?.();
    stopListening();
    leave();
  });
}

export function listenForPlaceRequests(
  {
    directMessages,
    serverDemand,
    timers,
  }: Pick<ClientEnv, 'directMessages' | 'serverDemand' | 'timers'>,
  accountId: string,
  wanted: () => void
): () => void {
  const unsubscribe = directMessages.subscribe(userTopic(accountId), (data) => {
    if (isPlaceWanted(data, accountId)) wanted();
  });
  if (serverDemand === undefined) return unsubscribe;
  let release: (() => void) | undefined;
  const retain = (connected: boolean) => {
    if (connected)
      release ??= serverDemand.holdLiveSocket('observatory-transition');
  };
  const stopListening = serverDemand.onLiveSocketChange(retain);
  retain(serverDemand.needsLiveSocket());
  const finish = () => {
    stopListening();
    release?.();
  };
  const timer = timers.setTimeout(finish, LIVE_CHANGE_GATHER_MS);
  return () => {
    timers.clearTimeout(timer);
    finish();
    unsubscribe();
  };
}

function useLiveSessionReport(): void {
  const env = useClientEnv();
  const { clock, directMessages: messages, kv } = env;
  const baseReport = createPatientReport({
    report: useLiveReportClient({ getMux: () => messages.mux, now: clock.now }),
    kv,
    now: clock.now,
  });
  let boundMux: typeof messages.mux;
  let stopObsFull: (() => void) | undefined;
  const ensureObsFull = (): void => {
    const mux = messages.mux;
    if (mux === boundMux) return;
    stopObsFull?.();
    boundMux = mux;
    stopObsFull = mux?.onObsFull(() => baseReport.noteFull());
  };
  onCleanup(() => stopObsFull?.());
  const report: LiveReport = {
    heartbeat: (value) => {
      ensureObsFull();
      return baseReport.heartbeat(value);
    },
    end: () => baseReport.end(),
  };
  const serverIsNeeded = useServerIsNeeded();
  const introduced = useGuestIntroduced();
  const activity = useLiveActivity();
  const account = useAccountIdRead();
  const wanted = new Set<() => void>();
  const eligible = () => serverIsNeeded() && introduced();
  const reporterId = () =>
    eligible() && account.isHydrated() ? account.value() : null;
  createSteadyEffect(reporterId, (accountId) => {
    if (accountId === null) return;
    return listenForPlaceRequests(env, accountId, () => {
      for (const listener of wanted) listener();
    });
  });
  useLiveHeartbeatLoop({
    report,
    reporterId,
    activity: () => (eligible() ? activity() : null),
    onPlaceWanted: (listener) => {
      wanted.add(listener);
      return () => wanted.delete(listener);
    },
  });
}

/** Reports the activity and place shared with authorized observers. */
export function LiveSessionReporter(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  useLiveSessionReport();
  return props.children;
}

export const LIVE_REPORTING_CLIENT = defineSubClient({
  name: 'observatory',
  routes: [],
  session: LiveSessionReporter,
});
