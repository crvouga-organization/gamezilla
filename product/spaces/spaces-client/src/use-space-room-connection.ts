import { useClock, useTimers } from '@platform/clock-client/solid';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import type { Timers } from '@platform/clock-shared/types';
import { useAppLifecycle } from '@platform/device-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import { useLogger } from '@platform/logger-client/solid';
import { createPatientTransport } from '@platform/room-client/patient-transport';
import type { ClientTransport } from '@platform/room-shared/transport';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId, useRandom } from '@platform/uuid-client/solid';
import type { ConfigService } from '@product/auth-shared/config-service-types';
import type { SpaceRoomConnectionBootstrap } from '@product/spaces-device-shared/space-room-connection-bootstrap';
import { type Accessor, untrack } from 'solid-js';
import { SpaceRoomFactory } from './create-space-room';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useCreateRoomTransport } from './room-transport-factory';
import { createSoloGatedRoomTransport } from './solo-gated-room-transport';
import {
  admissionLanded,
  type SpaceAdmissionsInFlight,
  useSpaceAdmissionsInFlight,
} from './space-admissions-in-flight';
import { useSpaceModule } from './space-module-context';
import { createSpaceRoomSession } from './space-room-session';

function normalizeSessionToken(t: string | null): string | null {
  if (typeof t !== 'string') return null;
  const trimmed = t.trim();
  return trimmed.length === 0 ? null : trimmed;
}

const FRESH_TOKEN_TIMEOUT_MS = 4_000;

function raceFreshToken(
  timers: Timers,
  getFresh: () => Promise<string | null>
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v: string | null): void => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    const timer = timers.setTimeout(() => done(null), FRESH_TOKEN_TIMEOUT_MS);
    void getFresh()
      .then((t) => {
        timers.clearTimeout(timer);
        done(t);
      })
      .catch(() => {
        timers.clearTimeout(timer);
        done(null);
      });
  });
}

export type UseSpaceRoomConnectionArgs = {
  bootstrap: Accessor<SpaceRoomConnectionBootstrap | null>;
  clientId: Accessor<string>;
  configService: ConfigService;
  kv: Kv;
  sessionToken: Accessor<string | null>;
  getFreshToken: () => Promise<string | null>;
};

async function waitForSpaceAdmission(
  engine: ReturnType<typeof useSyncEngineInstance>,
  admissions: SpaceAdmissionsInFlight | null,
  spaceId: string,
  timers: Timers
): Promise<void> {
  const mutationId = admissions?.get(spaceId) ?? null;
  if (mutationId === null) return;
  const outcome = await admissionLanded(engine, { mutationId, timers });
  if (outcome === 'pending')
    throw new Error('Space participation is waiting to sync');
  admissions?.forget(spaceId);
  if (outcome === 'rejected')
    throw new Error('Space participation was refused');
}

function useSpaceRoomConnectionDeps() {
  return {
    module: useSpaceModule(),
    createTransport: useCreateRoomTransport(),
    clock: useClock(),
    logger: useLogger('space-room'),
    timers: useTimers(),
    createId: useCreateId(),
    random: useRandom(),
    engine: useSyncEngineInstance(),
    admissions: useSpaceAdmissionsInFlight(),
    lifecycle: useAppLifecycle(),
  };
}

function hostTransport(
  inner: ClientTransport,
  clientId: string,
  deps: ReturnType<typeof useSpaceRoomConnectionDeps> & {
    readonly isLeaving: () => boolean;
  }
): ClientTransport {
  const { isLeaving, lifecycle } = deps;
  return createPatientTransport({
    inner,
    clientId,
    clock: deps.clock,
    timers: deps.timers,
    attention: {
      isForeground: () => lifecycle.isForeground() && !isLeaving(),
      subscribe: (heard) => lifecycle.subscribe(heard),
    },
  });
}

function sessionTokenReader(args: {
  spaceId: string;
  sessionToken: Accessor<string | null>;
  getFreshToken: () => Promise<string | null>;
  engine: ReturnType<typeof useSyncEngineInstance>;
  admissions: SpaceAdmissionsInFlight | null;
  timers: Timers;
}): () => Promise<string | null> {
  return async () => {
    await waitForSpaceAdmission(
      args.engine,
      args.admissions,
      args.spaceId,
      args.timers
    );
    let fresh: string | null = null;
    try {
      fresh = await raceFreshToken(args.timers, args.getFreshToken);
    } catch {
      fresh = null;
    }
    return normalizeSessionToken(fresh ?? untrack(args.sessionToken));
  };
}

function buildInnerSpaceTransport(
  args: UseSpaceRoomConnectionArgs,
  deps: ReturnType<typeof useSpaceRoomConnectionDeps>,
  session: Parameters<
    Parameters<typeof createSpaceRoomSession>[0]['transportFor']
  >[0],
  clientId: string
): ClientTransport {
  const inner = deps.createTransport({
    topic: `space:${session.spaceId}`,
    module: deps.module.name,
    identity: session.myId,
    installId: session.installId,
    clientId,
    apiUrl: args.configService.getApiUrl(),
    clock: deps.clock,
    timers: deps.timers,
    random: deps.random,
    getSessionToken: sessionTokenReader({
      spaceId: session.spaceId,
      sessionToken: args.sessionToken,
      getFreshToken: args.getFreshToken,
      timers: deps.timers,
      admissions: deps.admissions,
      engine: deps.engine,
    }),
  });
  const isLeaving = () => untrack(args.clientId) !== clientId;
  return session.hostsSpace
    ? hostTransport(inner, clientId, { ...deps, isLeaving })
    : inner;
}

export function useSpaceRoomConnection(args: UseSpaceRoomConnectionArgs) {
  const deps = useSpaceRoomConnectionDeps();
  const waitForPaint = useWaitForPaint();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const factory = new SpaceRoomFactory(deps.clock, deps.timers, deps.createId);
  return createSpaceRoomSession({
    session: args.bootstrap,
    clientId: args.clientId,
    open: (session, transport, activeClientId) =>
      factory.create({
        spaceId: session.spaceId,
        hostsSpace: session.hostsSpace,
        myId: session.myId,
        kv: args.kv,
        module: deps.module,
        transport,
        clientId: activeClientId,
        onStorageUnavailable: (cause) => {
          deps.logger.warn('Space state could not be saved on this device', {
            spaceId: session.spaceId,
            cause,
          });
        },
        onError: (error) => {
          deps.logger.warn('The space room refused or failed a command', {
            spaceId: session.spaceId,
            error,
          });
        },
      }),
    beforeShowing: async () => {
      if (deps.lifecycle.isForeground()) await waitForPaint();
    },
    transportFor: (session, clientId) => {
      const openInner = () =>
        buildInnerSpaceTransport(args, deps, session, clientId);
      const needsGate =
        localSoloSpaces !== null &&
        untrack(
          () =>
            !localSoloSpaces.ready() || localSoloSpaces.isLocal(session.spaceId)
        );
      return needsGate
        ? createSoloGatedRoomTransport(
            openInner,
            localSoloSpaces,
            session.spaceId
          )
        : openInner();
    },
    timers: deps.timers,
    logger: deps.logger,
  });
}
