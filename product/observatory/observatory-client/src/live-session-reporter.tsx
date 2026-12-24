import { useConfigService } from '@product/auth-client/config-service-context';
import { useClientRequestAuth } from '@product/auth-client/use-client-request-auth';
import { clientAuthHeaders } from '@product/auth-shared/client-request-auth';
import type { LiveHeartbeat } from '@product/observatory-shared/live-session';
import { LIVE_HEARTBEAT_MS } from '@product/observatory-shared/live-session';
import { webPageLifecycle } from '@platform/browser-client/web-page-lifecycle';
import {
  useOptionalVisibilityPort,
  useTimers,
} from '@platform/clock-client/solid';
import { useHttpClient } from '@platform/http-context-client/solid';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, onCleanup, untrack } from 'solid-js';
import { createLiveReport } from './live-report-client';
import { useLiveActivity } from './use-live-activity';

function useLiveReportClient() {
  const config = useConfigService();
  const auth = useClientRequestAuth();
  const http = useHttpClient();
  return createLiveReport({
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
    await args.report.heartbeat(doing);
    if (mine !== generation || isHidden()) return;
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
  useLiveHeartbeatLoop({ report, activity });
}

/** Reports the activity and place shared with authorized observers. */
export function LiveSessionReporter(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  useLiveSessionReport();
  return props.children;
}
