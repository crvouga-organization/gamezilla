// @io-wall-ok clock network
import type { Device, LiveTarget } from '@apps/stack/live-browser';
import {
  EVIDENCE_DIR,
  emulateOffline,
  journeyBrowser,
  openDevice,
  saveEvidence,
} from '@apps/stack/live-browser';
import {
  actOnLiveDevice,
  type LiveDevices,
  navigateLiveDevice,
  requireDevice,
  runLiveCleanups,
} from '@apps/stack/live-journey-devices';
import {
  createJourneyBoardCapture,
  createJourneyStepRecorder,
  type JourneyStepRecorder,
} from '@apps/stack/live-journey-step-evidence';
import {
  createJourneyVideoRecorder,
  type JourneyVideoRecorder,
} from '@apps/stack/live-journey-video';
import { liveScreenPaths } from '@apps/stack/live-screen-paths';
import { markLiveDeviceSynthetic } from '@apps/stack/live-synthetic-device';
import { measureAppOpening } from '@apps/stack/measure-app-opening';
import { measureScreenOpenings } from '@apps/stack/measure-screen-openings';
import { prepareCriticalJourneyAccess } from '@apps/stack/prepare-critical-journey-access';
import { wallClock } from '@platform/clock-shared/wall';
import type { ScenarioContext } from '@platform/gherkin-shared/registry';
import { setWorld } from '@platform/gherkin-shared/registry';
import { withFreshConnections } from '@platform/http-client-shared/fresh-connection';
import { createGlobalHttpClient } from '@platform/http-client-shared/global';
import type { HttpClient } from '@platform/http-client-shared/types';
import { createNodeFsObjectStore } from '@platform/object-store-node-fs-server/impl-node-fs';
import { wallNodeFs } from '@platform/object-store-node-fs-server/wall-node-fs';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import { requestSyntheticMonitorSignIn } from '@platform/sign-in-inhouse-shared/synthetic-monitor';
import {
  atTabShell,
  confirmSignedIn,
  JOURNEY_WAIT_MS,
} from '@product/app-shell-harness/journey-gestures';
import type {
  JourneyAccess,
  JourneyGestures,
  JourneyHost,
  JourneyWorld,
} from '@product/app-shell-harness/journey-types';
import type { MatchCheck } from '@product/app-shell-harness/matchmaking-health';
import type { EnvFile, EnvOrigins } from '@product/infra-shared/env-file';
import { envOrigins } from '@product/infra-shared/env-file';
import {
  ENV_FILES,
  envFile,
  LOCAL_SECRETS_ENV,
  type SecretsEnv,
  secretsEnv,
} from '@product/infra-shared/envs';
import { printBrowserState } from './live-browser-failure-report';
import {
  journeyNavigation,
  withClipboardPermission,
} from './live-journey-navigation';
import { liveJourneyPeerDevice } from './live-peer-device';
import { wallWait } from './wall-wait';

const API_PATH_PREFIX = '/api';
const SSO_CALLBACK_PATH = '/sso-callback';
const RUN_ID = wallClock.now().toString(36);

export type LiveWorld = JourneyWorld & {
  readonly anotherPlayer: () => JourneyHost;
  matchCheck?: MatchCheck;
  readonly hostView: () => Device['view'];
  readonly ctx: ScenarioContext;
  readonly env: SecretsEnv;
  readonly deployed: () => EnvFile;
  readonly origins: EnvOrigins;
  readonly http: HttpClient;
  readonly memo: Map<string, unknown>;
  readonly afterwards: (cleanup: () => Promise<void>) => void;
};

export function requireSecret(name: string): string {
  const value = process.env[name]?.trim() ?? '';
  if (value.length === 0) {
    throw new Error(`${name} is missing from the secrets env`);
  }
  return value;
}

async function signIn(
  device: Device,
  target: LiveTarget,
  devices: LiveDevices,
  options: { peer?: boolean; continuationToken?: string } = {}
): Promise<string> {
  const issued = await requestSyntheticMonitorSignIn({
    http: target.http,
    apiOrigin: target.apiOrigin,
    apiPathPrefix: API_PATH_PREFIX,
    token: requireSecret('SYNTHETIC_MONITOR_TOKEN'),
    ...options,
    callbackUrl: `${target.webOrigin}${SSO_CALLBACK_PATH}`,
  });
  await navigateLiveDevice(devices, device, issued.redirectUrl);
  await journeyBrowser(device, target).waitForNavigation((url) => {
    const location = new URL(url);
    return (
      location.origin === target.webOrigin &&
      location.pathname !== SSO_CALLBACK_PATH
    );
  }, JOURNEY_WAIT_MS);
  await confirmSignedIn(device.driver);
  return issued.continuationToken;
}

function markSynthetic(device: Device, target: LiveTarget): Promise<void> {
  return markLiveDeviceSynthetic({
    http: target.http,
    apiOrigin: target.apiOrigin,
    token: requireSecret('SYNTHETIC_MONITOR_TOKEN'),
    evaluate: (script) => device.view.evaluate(script),
    now: wallWait.now,
    sleep: wallWait.sleep,
    timeoutMs: JOURNEY_WAIT_MS,
  });
}

type Browsing = {
  readonly hostView: () => Device['view'];
  readonly host: JourneyHost;
  readonly record: JourneyStepRecorder;
  evidence(id: string, cause: unknown): Promise<string | null>;
  close(): Promise<void>;
};

type FailureFlag = { failed: boolean };

async function openLiveDevice(
  target: LiveTarget,
  devices: LiveDevices,
  access: JourneyAccess,
  onHostOpen?: (device: Device) => Promise<void>
): Promise<void> {
  const opened = await openDevice(target);
  devices.host = opened;
  devices.shown = opened;
  if (onHostOpen !== undefined) await onHostOpen(opened);
  await prepareCriticalJourneyAccess({
    access,
    launch: () => opened.driver.launch(),
    waitForTabShell: () => atTabShell(opened.driver),
    signIn: async () => {
      await signIn(opened, target, devices);
    },
    markSynthetic: () => markSynthetic(opened, target),
  });
}

async function ensureHost(
  target: LiveTarget,
  devices: LiveDevices,
  onHostOpen?: (device: Device) => Promise<void>
): Promise<Device> {
  if (devices.host === null) {
    await openLiveDevice(target, devices, 'anonymous', onHostOpen);
  }
  return requireDevice(devices.host, 'device');
}

const SLOW_ACT_MS = 15_000;

async function timedAct(
  devices: LiveDevices,
  device: Device,
  gestures: JourneyGestures,
  name: string
): Promise<void> {
  const started = wallClock.now();
  try {
    await actOnLiveDevice(devices, device, gestures, name);
  } finally {
    const tookMs = wallClock.now() - started;
    if (tookMs > SLOW_ACT_MS)
      console.error(
        `journey act ${name} took ${String(Math.round(tookMs / 1000))}s`
      );
  }
}

function journeyActions(
  target: LiveTarget,
  devices: LiveDevices,
  captureBoard?: ReturnType<typeof createJourneyBoardCapture>,
  onHostOpen?: (device: Device) => Promise<void>
): Pick<JourneyHost, 'act' | 'actAsGuest'> {
  return {
    act: async (name, gestures) => {
      const current = await ensureHost(target, devices, onHostOpen);
      const act = () => timedAct(devices, current, gestures, name);
      if (name === 'showPeopleSharing')
        await withClipboardPermission(target, current, 'clipboard-write', act);
      else await act();
      await captureBoard?.(current.view, name);
    },
    actAsGuest: async (name, gestures) => {
      const current = requireDevice(devices.guest, 'guest');
      await timedAct(devices, current, gestures, name);
      await captureBoard?.(current.view, name);
    },
  };
}

function journeyNetwork(
  devices: LiveDevices
): Pick<JourneyHost, 'offline' | 'online'> {
  return {
    offline: async () => {
      await emulateOffline(requireDevice(devices.host, 'device').view);
    },
    online: async () => {
      await requireDevice(devices.host, 'device').view.cdp(
        'Network.emulateNetworkConditions',
        {
          offline: false,
          latency: 0,
          downloadThroughput: -1,
          uploadThroughput: -1,
        }
      );
    },
  };
}

type LiveHostOptions = {
  readonly captureBoard?: ReturnType<typeof createJourneyBoardCapture>;
  readonly onHostOpen?: (device: Device) => Promise<void>;
};

function liveJourneyHost(
  target: LiveTarget,
  devices: LiveDevices,
  cleanups: Map<string, JourneyGestures>,
  options: LiveHostOptions = {}
): JourneyHost {
  const peer = liveJourneyPeerDevice(
    target,
    devices,
    (device, continuationToken) =>
      signIn(device, target, devices, {
        peer: true,
        ...(continuationToken === undefined ? {} : { continuationToken }),
      }),
    (device) => markSynthetic(device, target)
  );
  return {
    runId: RUN_ID,
    now: () => Promise.resolve(wallClock.now()),
    elapse: wallWait.sleep,
    get browser() {
      return devices.host === null
        ? null
        : journeyBrowser(devices.host, target);
    },
    showsPuzzleAnswers: false,
    open: (access) =>
      openLiveDevice(target, devices, access, options.onHostOpen),
    openAndChooseSettings: () =>
      measureAppOpening(target, devices, options.onHostOpen),
    reopenEachScreen: async () =>
      measureScreenOpenings(
        await ensureHost(target, devices, options.onHostOpen),
        target.webOrigin,
        await liveScreenPaths()
      ),
    peerDevice: peer,
    openPeer: peer.open,
    ...journeyActions(
      target,
      devices,
      options.captureBoard,
      options.onHostOpen
    ),
    ...journeyNavigation(target, devices),
    ...journeyNetwork(devices),
    defer: (key, cleanup) => {
      cleanups.set(key, cleanup);
    },
    settle: (key) => {
      cleanups.delete(key);
    },
  };
}

async function closeBrowsing(
  devices: LiveDevices,
  cleanups: Map<string, JourneyGestures>,
  failureFlag: FailureFlag,
  video?: JourneyVideoRecorder
): Promise<void> {
  const previous = await Promise.allSettled(
    devices.previousPeers.map((device) => device.close())
  );
  let failure: unknown = null;
  try {
    const host = devices.host;
    if (host !== null) {
      await video?.finish(failureFlag.failed ? 'fail' : 'pass');
      failure = await runLiveCleanups(devices, cleanups, async (key, error) => {
        console.error(`cleanup ${key} failed: ${String(error)}`);
        if (!failureFlag.failed)
          await printBrowserState(devices).catch(() => undefined);
      });
      await host.close();
    }
  } finally {
    const closed = await Promise.allSettled([devices.guest?.close()]);
    for (const result of [...previous, ...closed])
      if (result.status === 'rejected') failure ??= result.reason;
  }
  if (failure === null) return;
  if (!failureFlag.failed) throw failure;
  console.error(
    `cleanup after the failed step also failed: ${String(failure)}`
  );
}

function browsing(
  target: LiveTarget,
  ctx: ScenarioContext,
  store: ObjectStore | null,
  recordVideo: boolean
): Browsing {
  const devices: LiveDevices = {
    host: null,
    guest: null,
    shown: null,
    previousPeers: [],
  };
  const cleanups = new Map<string, JourneyGestures>();
  const failureFlag: FailureFlag = { failed: false };
  const video = recordVideo
    ? createJourneyVideoRecorder({
        testId: ctx.testId,
        featureUri: ctx.featureUri,
        featureName: ctx.featureName,
        scenarioName: ctx.scenarioName,
        tags: ctx.tags,
      })
    : undefined;
  const hostOptions: LiveHostOptions = {
    ...(process.env['JOURNEY_CAPTURE_VIEWPORT'] && store
      ? { captureBoard: createJourneyBoardCapture(ctx.testId, store) }
      : {}),
    ...(video === undefined
      ? {}
      : { onHostOpen: (device: Device) => video.start(device) }),
  };
  return {
    hostView: () => requireDevice(devices.host, 'device').view,
    host: liveJourneyHost(target, devices, cleanups, hostOptions),
    record: createJourneyStepRecorder(
      ctx.testId,
      store,
      () => (devices.shown ?? devices.host)?.view ?? null
    ),
    evidence: async (id, cause) => {
      failureFlag.failed = true;
      await printBrowserState(devices);
      const device = devices.shown ?? devices.host;
      return device === null
        ? Promise.resolve(null)
        : saveEvidence(id, device, cause, target.http);
    },
    close: () => closeBrowsing(devices, cleanups, failureFlag, video),
  };
}

type LiveScenario = LiveWorld & {
  readonly browsing: Browsing;
  readonly cleanups: (() => Promise<void>)[];
};

async function disposeScenario(w: LiveScenario): Promise<void> {
  let failure: unknown = null;
  try {
    await w.browsing.close();
  } finally {
    for (const cleanup of w.cleanups.reverse()) {
      try {
        await cleanup();
      } catch (error) {
        failure ??= error;
      }
    }
  }
  if (failure !== null) throw failure;
}

export function browserFreeJourney(): JourneyHost {
  const refused: JourneyHost = Object.create(null);
  return new Proxy(refused, {
    get: (_target, key) => {
      throw new Error(
        `this feature opens a browser (journey.${String(key)}): take it off BROWSER_FREE_FEATURES in apps/stack/scripts/health.ts`
      );
    },
  });
}

function liveOrigins(env: SecretsEnv, target?: LiveTarget): EnvOrigins {
  if (target === undefined) return envOrigins(envFile(env.env));
  const file = ENV_FILES[env.env];
  const deployed =
    file === undefined
      ? { apex: target.webOrigin, web: target.webOrigin, api: target.apiOrigin }
      : envOrigins(file);
  return { ...deployed, web: target.webOrigin, api: target.apiOrigin };
}

function createLiveScenario(args: {
  readonly ctx: ScenarioContext;
  readonly env: SecretsEnv;
  readonly http: HttpClient;
  readonly store: ObjectStore | null;
  readonly target?: LiveTarget | undefined;
}): LiveScenario {
  const { ctx, env, http, store, target } = args;
  const origins = liveOrigins(env, target);
  const endpoint = target ?? {
    webOrigin: origins.web,
    apiOrigin: origins.api,
    googleAuthorizationOrigin: 'https://accounts.google.com',
    oauthCallbackOrigin: env.oauthCallbackOrigin,
    http,
  };
  const scenario = browsing(
    endpoint,
    ctx,
    store,
    process.env['JOURNEY_RECORD_VIDEO'] === '1'
  );
  const cleanups: (() => Promise<void>)[] = [];
  return {
    ctx,
    anotherPlayer: () => {
      const player = browsing(endpoint, ctx, null, false);
      cleanups.push(player.close);
      return player.host;
    },
    hostView: scenario.hostView,
    env,
    deployed: () => envFile(env.env),
    origins,
    http,
    memo: new Map(),
    cleanups,
    afterwards: (cleanup) => {
      cleanups.push(cleanup);
    },
    journey:
      process.env['LIVE_BROWSER'] === '0'
        ? browserFreeJourney()
        : scenario.host,
    browsing: scenario,
  };
}

export function useLiveWorld(target?: LiveTarget): void {
  const env = secretsEnv(
    process.env['SECRETS_ENV']?.trim() || LOCAL_SECRETS_ENV
  );
  const http = withFreshConnections(createGlobalHttpClient());
  const store =
    process.env['JOURNEY_CAPTURE_STEPS'] === '1'
      ? createNodeFsObjectStore({
          rootDir: EVIDENCE_DIR,
          fs: wallNodeFs(),
          layout: 'tree',
        })
      : null;
  setWorld<LiveScenario>({
    create: (ctx) =>
      Promise.resolve(createLiveScenario({ ctx, env, http, store, target })),
    failed: async (w, cause) => {
      const dir = await w.browsing.evidence(w.ctx.testId, cause);
      if (dir !== null) console.error(`evidence: ${dir}`);
    },
    ...(store === null
      ? {}
      : { record: (w, step, run) => w.browsing.record(step, run) }),
    dispose: disposeScenario,
  });
}
