import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Timers } from '@platform/clock-shared/types';
import { useHttpClient } from '@platform/http-context-client/solid';
import { useLogger } from '@platform/logger-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useConfigService } from '@product/auth-client/config-service-context';
import { useMyDeviceId } from '@product/auth-client/use-current-user';
import {
  useFreshAuthToken,
  useGetFreshAuthToken,
} from '@product/auth-client/use-fresh-auth-token';
import { registerFeedbackContext } from '@product/feedback-shared/context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  Match,
  onCleanup,
  Switch,
  untrack,
} from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { spaceMembershipUploadPending } from './space-membership-upload';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
import type { SpaceRoomAdmission } from './space-room-admission';
import { leaveForSpaces } from './space-routes';
import { useSpaceDisplayTitle } from './use-space-display-title';
import { useSpaceRoomStatusField } from './use-space-room-selector';

const SPACE_ROOM_ADMISSION = deferredModule(
  () => import('./space-room-admission')
);

const SpaceStoppedScreen = deferredComponent(
  () => import('./space-stopped-screen'),
  'SpaceStoppedScreen'
);

const SpaceUnreachableScreenView = deferredComponent(
  () => import('./space-unreachable-screen-view'),
  'SpaceUnreachableScreenView'
);

export const SPACE_REACH_WAIT_MS = 10_000;

export const SPACE_REACH_RECHECK_MS = 30_000;

type SpaceRefusal = {
  readonly reason: string;
  readonly ended: boolean;
  readonly asks: number;
  readonly waitedMs: number;
};

type SpaceReach = {
  readonly refusal: Accessor<SpaceRefusal | null>;
  readonly tryAgain: () => void;
};

type AskDue = { readonly run: number; readonly asks: number };

type AskChain = {
  run: number;
  timer: ReturnType<Timers['setTimeout']> | null;
};

type AskOutcome = SpaceRefusal | 'ask-again';

type Logger = ReturnType<typeof useLogger>;

function reportAdmission(
  logger: Logger,
  context: { readonly spaceId: string; readonly asks: number },
  admission: SpaceRoomAdmission
): AskOutcome {
  const waitedMs =
    SPACE_REACH_WAIT_MS + (context.asks - 1) * SPACE_REACH_RECHECK_MS;
  const details = { ...context, waitedMs };
  if (admission.verdict === 'refused') {
    const { reason, ended } = admission;
    logger.warn(
      ended
        ? 'Space ended before this device heard of it'
        : 'Space declared unreachable',
      { ...details, reason }
    );
    return { reason, ended, asks: context.asks, waitedMs };
  }
  logger.info('Space room not answering yet; not refused', {
    ...details,
    verdict: admission.verdict,
    ...(admission.verdict === 'unknown' ? { reason: admission.reason } : {}),
  });
  return 'ask-again';
}

function useAskChain(args: {
  readonly ask: (asks: number) => Promise<AskOutcome>;
  readonly onRefused: (refusal: SpaceRefusal) => void;
}): { readonly start: () => void; readonly cancel: () => void } {
  const timers = useTimers();
  const [due, setDue] = createSignal<AskDue | null>(null);
  const chain: AskChain = { run: 0, timer: null };

  const cancel = (): void => {
    chain.run += 1;
    if (chain.timer !== null) timers.clearTimeout(chain.timer);
    chain.timer = null;
  };

  const armAsk = (run: number, asks: number, delayMs: number): void => {
    chain.timer = timers.setTimeout(() => {
      chain.timer = null;
      setDue({ run, asks });
    }, delayMs);
  };

  createSteadyEffect(due, (current) => {
    if (current === null) return;
    void args.ask(current.asks).then((answer) => {
      if (current.run !== chain.run) return;
      if (answer !== 'ask-again') {
        args.onRefused(answer);
        return;
      }
      armAsk(current.run, current.asks + 1, SPACE_REACH_RECHECK_MS);
    });
  });

  const start = (): void => {
    cancel();
    armAsk(chain.run, 1, SPACE_REACH_WAIT_MS);
  };
  return { start, cancel };
}

function resolveSpaceLink(args: {
  readonly synced: boolean;
  readonly localSoloSpaces: ReturnType<typeof useOptionalLocalSoloSpaces>;
  readonly spaceId: string;
  readonly status: ReturnType<typeof useSyncEngine>['status'];
}): 'synced' | 'offline' | 'waiting' {
  if (args.synced) return 'synced';
  if (
    args.localSoloSpaces !== null &&
    (!args.localSoloSpaces.ready() ||
      args.localSoloSpaces.isLocal(args.spaceId))
  ) {
    return 'offline';
  }
  return reachesServer(args.status()) ? 'waiting' : 'offline';
}

function useSpaceRoomAdmission(
  spaceId: Accessor<string>
): () => Promise<SpaceRoomAdmission> {
  const http = useHttpClient();
  const configService = useConfigService();
  const deviceId = useMyDeviceId();
  const ambientToken = useFreshAuthToken();
  const getFreshToken = useGetFreshAuthToken();
  return async () => {
    try {
      const token =
        (await getFreshToken().catch(() => null)) ?? untrack(ambientToken);
      const { fetchSpaceRoomAdmission } = await SPACE_ROOM_ADMISSION.load();
      return await fetchSpaceRoomAdmission({
        fetch: (url, init) =>
          init === undefined ? http.fetch(url) : http.fetch(url, init),
        apiUrl: configService.getApiUrl(),
        spaceId: untrack(spaceId),
        installId: untrack(deviceId),
        sessionToken: token,
      });
    } catch (cause) {
      return {
        verdict: 'unknown',
        reason: cause instanceof Error ? cause.message : String(cause),
      };
    }
  };
}

async function askSpaceAdmission(args: {
  readonly context: { readonly spaceId: string; readonly asks: number };
  readonly engine: ReturnType<typeof useSyncEngine>;
  readonly logger: ReturnType<typeof useLogger>;
  readonly askAdmission: ReturnType<typeof useSpaceRoomAdmission>;
  readonly synced: Accessor<boolean>;
  readonly nudgeRoom: () => void;
}): Promise<AskOutcome> {
  if (
    await spaceMembershipUploadPending(args.engine.db, args.context.spaceId)
  ) {
    args.logger.info(
      'Space not uploaded yet; not asking about it',
      args.context
    );
    args.engine.wakeUploads();
    return 'ask-again';
  }
  const admission = await args.askAdmission();
  const outcome = reportAdmission(args.logger, args.context, admission);
  if (admission.verdict === 'admitted' && !untrack(args.synced)) {
    args.nudgeRoom();
  }
  return outcome;
}

export function useSpaceReach(spaceId: Accessor<string>): SpaceReach {
  const engine = useSyncEngine();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const logger = useLogger('space-room');
  const askAdmission = useSpaceRoomAdmission(spaceId);
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const synced = useSpaceRoomStatusField('isSynced');
  const entry = useSpaceOpenRoomEntry(spaceId);
  const [refusal, setRefusal] = createSignal<SpaceRefusal | null>(null);
  const [attempt, setAttempt] = createSignal(0);

  const nudgeRoom = (): void => {
    const current = untrack(entry);
    if (current !== null) current.room.reconnect();
    else ensureGamesLoaded();
  };

  const asks = useAskChain({
    ask: (count) =>
      askSpaceAdmission({
        context: { spaceId: untrack(spaceId), asks: count },
        engine,
        logger,
        askAdmission,
        synced,
        nudgeRoom,
      }),
    onRefused: (next) => {
      setRefusal(next);
      void engine.refreshQueries().catch(() => undefined);
    },
  });

  const link = createMemo(() =>
    resolveSpaceLink({
      synced: synced(),
      localSoloSpaces,
      spaceId: spaceId(),
      status: engine.status,
    })
  );

  createSteadyEffect(
    () => ({ state: link(), attempt: attempt() }),
    ({ state }) => {
      if (state === 'synced') {
        setRefusal(null);
        return;
      }
      if (state === 'offline' || untrack(refusal) !== null) return;
      asks.start();
      return asks.cancel;
    }
  );
  return {
    refusal,
    tryAgain: () => {
      setRefusal(null);
      nudgeRoom();
      setAttempt((n) => n + 1);
    },
  };
}

function useRefusalInReports(refusal: Accessor<SpaceRefusal | null>): void {
  const engine = useSyncEngine();
  onCleanup(
    registerFeedbackContext({
      name: 'space-refused',
      collect: () => {
        const { online, hasSynced, lastSyncedAtMs, lastError } =
          engine.getStatus();
        return {
          ...refusal(),
          sync: { online, hasSynced, lastSyncedAtMs, lastError },
        };
      },
    })
  );
}

function UnreachableSpace(props: {
  readonly spaceId: string;
  readonly refusal: SpaceRefusal | null;
  readonly onRetry: () => void;
}): JSX.Element {
  useRefusalInReports(() => props.refusal);
  const router = useRouter();
  const title = useSpaceDisplayTitle(() => props.spaceId);
  return (
    <SpaceUnreachableScreenView
      title={title()}
      onRetry={props.onRetry}
      onBackToSpaces={() => leaveForSpaces(router)}
    />
  );
}

/**
 * The space, or — when its room turns this device away — why: it stopped, or
 * it can't be reached, with the way back to Spaces, so nobody waits on a
 * space without end.
 */
export function ReachableSpace(props: {
  readonly spaceId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const reach = useSpaceReach(() => props.spaceId);
  return (
    <Switch fallback={props.children}>
      <Match when={reach.refusal()?.ended === true}>
        <SpaceStoppedScreen spaceId={props.spaceId} />
      </Match>
      <Match when={reach.refusal() !== null}>
        <UnreachableSpace
          spaceId={props.spaceId}
          refusal={reach.refusal()}
          onRetry={reach.tryAgain}
        />
      </Match>
    </Switch>
  );
}
