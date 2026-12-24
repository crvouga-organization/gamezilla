import { useConfigService } from '@product/auth-client/config-service-context';
import { useClientRequestAuth } from '@product/auth-client/use-client-request-auth';
import { useAccountIdRead } from '@product/auth-client/use-current-account-id';
import { useDeviceId } from '@product/auth-client/use-device-id';
import { clientAuthHeaders } from '@product/auth-shared/client-request-auth';
import type { LiveHeartbeat } from '@product/observatory-shared/live-session';
import {
  LIVE_FRAME_INTERVAL_MS,
  LIVE_HEARTBEAT_MS,
} from '@product/observatory-shared/live-session';
import { useMyProfileId } from '@product/profile-client/public-use-my-profile-id';
import { useProfileRow } from '@product/profile-client/public-use-profile-row';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import {
  useClock,
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { useHttpClient } from '@platform/http-context-client/solid';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useScreenReport } from '@platform/ui-devtools-client/observation';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, onCleanup, untrack } from 'solid-js';
import { createLiveReport } from './live-report-client';
import { useLiveActivity } from './use-live-activity';

function useWatchedHere(): () => boolean | null {
  const account = useAccountIdRead();
  const deviceId = useDeviceId();
  const clock = useClock();
  const { rows, isLoading } = createQuery(
    () => sql<{
      watched_until: string | null;
    }>`SELECT watched_until FROM population_live_watches
      WHERE account_id = ${account.value() ?? ''} AND device_id = ${deviceId()} AND deleted_at IS NULL`
  );
  return () => {
    if (!account.isHydrated() || deviceId().length === 0 || isLoading())
      return null;
    const until = rows()[0]?.watched_until;
    return until != null && new Date(until).getTime() > clock.now();
  };
}

function useLiveReportClient() {
  const config = useConfigService();
  const auth = useClientRequestAuth();
  const http = useHttpClient();
  const profileId = useMyProfileId();
  const profile = useProfileRow(profileId);
  const account = useAccountIdRead();
  const screen = useScreenReport(() => [auth.sessionToken ?? '']);
  return createLiveReport({
    screen: () => {
      const row = profile.row();
      if (
        !account.isHydrated() ||
        profile.isLoading() ||
        row?.account_kind !== 'synthetic' ||
        row.id !== profileId() ||
        row.id !== account.value()
      )
        return null;
      return screen();
    },
    baseUrl: config.getApiUrl(),
    fetch: http.fetch,
    headers: () => untrack(() => clientAuthHeaders(auth)),
  });
}

export function useLiveHeartbeatLoop(args: {
  readonly report: Pick<
    ReturnType<typeof createLiveReport>,
    'heartbeat' | 'end'
  >;
  readonly activity: () => LiveHeartbeat | null;
  readonly onWatched: (watched: boolean) => void;
}): void {
  const timers = useTimers();
  const visibility = useOptionalVisibilityPort();
  const [due, setDue] = createSignal<{ readonly doing: LiveHeartbeat } | null>(
    null
  );
  let beat: unknown;
  let generation = 0;
  const isHidden = (): boolean =>
    visibility !== undefined && !visibility.isVisible();
  const clearBeat = (): void => {
    timers.clearTimeout(beat);
    beat = undefined;
  };
  const heartbeat = async (doing: LiveHeartbeat): Promise<void> => {
    clearBeat();
    generation += 1;
    if (isHidden()) return;
    const mine = generation;
    const answer = await args.report.heartbeat(doing);
    if (mine !== generation || isHidden()) return;
    if (answer !== null) args.onWatched(answer.watched);
    beat = timers.setTimeout(() => setDue({ doing }), LIVE_HEARTBEAT_MS);
  };
  createEffect(args.activity, (doing) => {
    if (doing !== null) void heartbeat(doing);
  });
  createEffect(due, (next) => {
    if (next !== null) void heartbeat(next.doing);
  });
  const stopVisibility = visibility?.subscribe(() => {
    if (isHidden()) {
      generation += 1;
      clearBeat();
      return;
    }
    const doing = untrack(args.activity);
    if (doing !== null) void heartbeat(doing);
  });
  const leave = (): void => {
    void args.report.end();
  };
  const stopListening = webPageLifecycle().onLeave(leave);
  onCleanup(() => {
    generation += 1;
    clearBeat();
    stopVisibility?.();
    stopListening();
    leave();
  });
}

function useLiveSessionReport(): void {
  const report = useLiveReportClient();
  const activity = useLiveActivity();
  const watchedHere = useWatchedHere();
  const timers = useTimers();
  const clock = useClock();
  const [watched, setWatched] = createSignal(false);
  useLiveHeartbeatLoop({
    report,
    activity,
    onWatched: (next) => setWatched(next),
  });
  createEffect(watchedHere, (here) => {
    if (here === true) setWatched(true);
  });
  createEffect(watched, (on) => {
    if (!on) return;
    const id = timers.setInterval(() => {
      void report.frame(clock.now()).then((kept) => {
        if (kept !== true && watchedHere() !== true) setWatched(false);
      });
    }, LIVE_FRAME_INTERVAL_MS);
    untrack(() => void report.frame(clock.now()));
    return () => timers.clearInterval(id);
  });
}

/** Mounted for every app: a person's, or a Synthetic User's. */
export function LiveSessionReporter(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  useLiveSessionReport();
  return props.children;
}
