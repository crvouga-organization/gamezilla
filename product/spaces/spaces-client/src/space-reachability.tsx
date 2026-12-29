import { useTimers } from '@platform/clock-client/solid';
import type { Timers } from '@platform/clock-shared/types';
import { useLogger } from '@platform/logger-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import { useEnsureGamesLoaded } from './game-registry-source';
import { spaceMembershipUploadPending } from './space-membership-upload';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
import {
  type SpaceRoomAdmission,
  useSpaceRoomAdmission,
} from './space-room-admission';
import { leaveForSpaces } from './space-routes';
import { SpaceUnreachableScreenView } from './space-unreachable-screen-view';
import { useSpaceDisplayTitle } from './use-space-display-title';
import { useSpaceRoomStatusField } from './use-space-room-selector';

export const SPACE_REACH_WAIT_MS = 10_000;

export const SPACE_REACH_RECHECK_MS = 30_000;

type SpaceReach = {
  readonly unreachable: Accessor<boolean>;
  readonly tryAgain: () => void;
};

type AskDue = { readonly run: number; readonly asks: number };

type AskChain = {
  run: number;
  timer: ReturnType<Timers['setTimeout']> | null;
};

type AskOutcome = 'refused' | 'ask-again';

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
    logger.warn('Space declared unreachable', {
      ...details,
      reason: admission.reason,
    });
    return 'refused';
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
  readonly onRefused: () => void;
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

  createEffect(due, (current) => {
    if (current === null) return;
    void args.ask(current.asks).then((answer) => {
      if (current.run !== chain.run) return;
      if (answer === 'refused') {
        args.onRefused();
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

export function useSpaceReach(spaceId: Accessor<string>): SpaceReach {
  const engine = useSyncEngine();
  const logger = useLogger('space-room');
  const askAdmission = useSpaceRoomAdmission(spaceId);
  const ensureGamesLoaded = useEnsureGamesLoaded();
  const synced = useSpaceRoomStatusField('isSynced');
  const entry = useSpaceOpenRoomEntry(spaceId);
  const [unreachable, setUnreachable] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);

  const nudgeRoom = (): void => {
    const current = untrack(entry);
    if (current !== null) current.room.reconnect();
    else ensureGamesLoaded();
  };

  const ask = async (asks: number): Promise<AskOutcome> => {
    const context = { spaceId: untrack(spaceId), asks };
    if (await spaceMembershipUploadPending(engine.db, context.spaceId)) {
      logger.info('Space not uploaded yet; not asking about it', context);
      engine.wakeUploads();
      return 'ask-again';
    }
    const admission = await askAdmission();
    const outcome = reportAdmission(logger, context, admission);
    if (admission.verdict === 'admitted' && !untrack(synced)) {
      nudgeRoom();
    }
    return outcome;
  };
  const asks = useAskChain({
    ask,
    onRefused: () => setUnreachable(true),
  });

  createEffect(
    (): 'synced' | 'offline' | 'waiting' => {
      attempt();
      if (synced()) return 'synced';
      return reachesServer(engine.status()) ? 'waiting' : 'offline';
    },
    (state) => {
      if (state === 'synced') {
        setUnreachable(false);
        return;
      }
      if (state === 'offline' || untrack(unreachable)) return;
      asks.start();
      return asks.cancel;
    }
  );
  return {
    unreachable,
    tryAgain: () => {
      setUnreachable(false);
      nudgeRoom();
      setAttempt((n) => n + 1);
    },
  };
}

function UnreachableSpace(props: {
  readonly spaceId: string;
  readonly onRetry: () => void;
}): JSX.Element {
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
 * The space, or — when it can't be reached — word of that with Try again
 * and the way back to Spaces, so nobody waits on a space without end.
 */
export function ReachableSpace(props: {
  readonly spaceId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const reach = useSpaceReach(() => props.spaceId);
  return (
    <Show when={reach.unreachable()} fallback={props.children}>
      <UnreachableSpace spaceId={props.spaceId} onRetry={reach.tryAgain} />
    </Show>
  );
}
