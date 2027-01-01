import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import {
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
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

function createBeats(args: {
  readonly report: LiveReport;
  readonly timers: ReturnType<typeof useTimers>;
  readonly isHidden: () => boolean;
  readonly onDue: () => void;
}) {
  let beat: unknown;
  let last: LiveHeartbeat | null = null;
  let active = false;
  let turnedAway = false;
  let generation = 0;
  const stop = (): void => {
    generation += 1;
    args.timers.clearTimeout(beat);
    beat = undefined;
  };
  const after = (ms: number): void => {
    beat = args.timers.setTimeout(args.onDue, ms);
  };
  return {
    stop,
    last: () => last,
    isTurnedAway: () => turnedAway,
    takeActive: (): boolean => {
      if (!active) return false;
      active = false;
      return true;
    },
    gather: (): void => {
      if (turnedAway) return;
      stop();
      after(LIVE_CHANGE_GATHER_MS);
    },
    waitForRoom: () => after(LIVE_FULL_RETRY_MS),
    send: async (doing: LiveHeartbeat): Promise<void> => {
      stop();
      if (args.isHidden()) return;
      turnedAway = false;
      const mine = generation;
      last = doing;
      active = true;
      const answer = await args.report.heartbeat(doing);
      if (mine !== generation || args.isHidden()) return;
      turnedAway = answer?.full === true;
      if (turnedAway) active = false;
      after(waitAfter(answer));
    },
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
    stop: () => timers.clearTimeout(lease),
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
  readonly onPlaceWanted?: (wanted: () => void) => () => void;
}): void {
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  const isHidden = (): boolean =>
    visibility !== undefined && !visibility.isVisible();
  const [due, setDue] = createSignal(0);
  const beats = createBeats({
    report: args.report,
    timers,
    isHidden,
    onDue: () => setDue((times) => times + 1),
  });
  const watch = createWatchLease(timers);
  const report = (): void => {
    const doing = untrack(args.activity);
    if (doing !== null) void beats.send(doing);
  };
  const leave = (): void => {
    if (beats.takeActive() && !beats.isTurnedAway()) void args.report.end();
  };
  createSteadyEffect(args.activity, (doing) => {
    if (doing === null) return;
    const last = beats.last();
    if (last === null || watch.isWatched()) void beats.send(doing);
    else if (doing.activity !== last.activity || doing.game !== last.game)
      beats.gather();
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
      if (beats.isTurnedAway()) beats.waitForRoom();
      else report();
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

function useLiveSessionReport(): void {
  const { clock, directMessages: messages, kv } = useClientEnv();
  const report = createPatientReport({
    report: useLiveReportClient(),
    kv,
    now: clock.now,
  });
  const serverIsNeeded = useServerIsNeeded();
  const introduced = useGuestIntroduced();
  const activity = useLiveActivity();
  const account = useAccountIdRead();
  const wanted = new Set<() => void>();
  createSteadyEffect(
    () => (account.isHydrated() ? account.value() : null),
    (accountId) => {
      if (accountId === null) return;
      return messages.subscribe(userTopic(accountId), (data) => {
        if (!isPlaceWanted(data, accountId)) return;
        for (const listener of wanted) listener();
      });
    }
  );
  useLiveHeartbeatLoop({
    report,
    activity: () => (serverIsNeeded() && introduced() ? activity() : null),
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
