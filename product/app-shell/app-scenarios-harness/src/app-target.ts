import type { Observation } from '@platform/deterministic-scenario-shared/features';
import { combineFaults } from '@platform/deterministic-scenario-shared/system-definition';
import type { SystemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { withoutCryptoThreads } from '@platform/storage-and-pubsub-scenarios-harness/crypto-without-threads';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { COMMAND_STEPS } from '@product/command-scenarios-harness/actions';
import { canArmWorkerStop } from '@product/command-scenarios-harness/command-target';
import type {
  CommandArgs,
  Scope,
} from '@product/command-scenarios-harness/simulation';
import {
  FEATURES,
  NOBODY_LEAVES,
  observe,
  RUNTIME,
  SAVE_FAULTS,
  within,
} from '@product/command-scenarios-harness/simulation';
import { openWorld } from '@product/command-scenarios-harness/world';
import type { Parts } from '@product/product-server-harness/stage';
import { PRODUCTION_PARTS } from '@product/product-server-harness/stage';
import {
  startingPoint,
  WHILE_SIGNED_IN,
} from '@product/product-server-harness/starting-point';
import { troublesOfQuestions } from '@product/question-scenarios-harness/question-actions';
import { QUESTION_FAULTS } from '@product/question-scenarios-harness/question-target';
import {
  APP_ACTIONS,
  acceptsAppStep,
  everybodyComesBack,
  watchPhones,
} from './app-actions';
import { everybodyLooks } from './app-checkpoints';
import { APP_INVARIANTS } from './app-rules';
import type { AppWorld, Outcome } from './app-world';
import { openAppWorld, runningPhones } from './app-world';

const SHORTEST_PAUSE_MS = 5;
const LONGEST_PAUSE_MS = 10 * 60_000;

const PHONE_FAULTS: Readonly<Record<string, FaultSpec>> = {
  closesApp: {
    fault: 'process-restart',
    boundary: 'app',
    level: 'ordinary',
    contract:
      'An app can be stopped at any moment. It starts again with what is on the disk of its device.',
  },
  losesTheNetwork: {
    fault: 'partition',
    boundary: 'app to server',
    level: 'ordinary',
    contract:
      'A device can lose its network at any moment. Requests on the way fail, with or without an effect.',
  },
  losesItsSocket: {
    fault: 'disconnect',
    boundary: 'app to server',
    level: 'ordinary',
    contract:
      'The connection for live messages can break at any moment, and what was on the way is lost.',
  },
  answerIsLostOnTheWay: {
    fault: 'message-loss',
    boundary: 'server to app',
    level: 'ordinary',
    contract: 'An answer of the server can get lost on its way to the app.',
  },
  nextNoticeFindsNoHub: {
    fault: 'failed-request',
    boundary: 'server to hub',
    level: 'ordinary',
    contract:
      'The server may not reach the hub for live messages at first, for example while a new version starts. It tries once more.',
  },
  hubFindsNoDatabase: {
    fault: 'failed-request',
    boundary: 'hub to database',
    level: 'ordinary',
    contract:
      'The hub for live messages may not reach the database to read how far the changes are. An app then asks for everything as soon as it connects and learns the numbers when it looks again.',
  },
  goesToTheBackground: {
    fault: 'lifecycle-race',
    boundary: 'app',
    level: 'ordinary',
    contract:
      'Somebody can put an app into the background at any moment and take it out again.',
  },
  clockIsWrong: {
    fault: 'clock-skew',
    boundary: 'app',
    level: 'ordinary',
    contract:
      'The clock of a device can be wrong by any amount and can be set forward or back while the app runs.',
  },
};

const ON_THE_WAY = ['answerIsLostOnTheWay'];

const SERVER_FAULTS: readonly string[] = [
  ...Object.keys(SAVE_FAULTS),
  ...Object.keys(QUESTION_FAULTS),
  ...ON_THE_WAY,
  'nextNoticeFindsNoHub',
  'hubFindsNoDatabase',
];

function watchServer({ faults, apps }: AppWorld) {
  const { watched } = apps.memory;
  watched.add('save');
  watched.add('question');
  const finish = faults.watch(...SERVER_FAULTS);
  return () => {
    watched.clear();
    return finish();
  };
}

function toldBy(outcome: Outcome | undefined): string {
  if (outcome === undefined) return 'nothing';
  if (outcome.kind !== 'told') return outcome.kind;
  const { result } = outcome;
  return result.ok ? 'done' : result.failures.map(({ code }) => code).join();
}

function observeApps(world: AppWorld): Observation {
  const { apps } = world;
  const open = runningPhones(world);
  const last = apps.errands.at(-1);
  return {
    ...observe(world),
    open: open.length,
    connected: open.filter(({ app }) => app.link.isLive()).length,
    away: [...apps.phones.values()].filter(({ isOnline }) => !isOnline).length,
    hidden: open.filter(({ isShown }) => !isShown).length,
    screens: open.reduce((sum, { screens }) => sum + screens.size, 0),
    errand: last?.name ?? 'none',
    told: toldBy(last?.outcome),
    looks: apps.checkpoints.length,
    aimedChanges: apps.memory.aimedChanges,
    question: apps.memory.next.kind,
  };
}

const SOURCES = [
  ...FEATURES,
  'platform/pubsub/pubsub-websocket-server',
  'platform/pubsub/pubsub-websocket-shared',
  'platform/sync-engine/sync-engine-client',
  'platform/sync-engine/sync-engine-server',
  'platform/sync-engine/sync-engine-shared',
  'platform/sync-engine/sync-engine-snapshots-client',
  'platform/sync-engine/sync-engine-wire-client',
  'product/app-shell/app-env-client',
  'product/app-shell/app-module-shared',
  'product/app-shell/app-root-server',
  'product/app-shell/app-root-shared',
  'product/app-shell/app-shell-server',
  'product/app-shell/app-shell-shared',
  'product/friends/friends-server',
  'product/play/game-session-server',
  'product/spaces/spaces-server',
] as const;

const systemOf = (parts: Parts) =>
  defineSystem<AppWorld, CommandArgs>({
    name: 'apps.everybody',
    args: NOBODY_LEAVES,
    runtimes: [RUNTIME],
    create: async (session, { leaver }) =>
      openAppWorld(
        await openWorld(
          session,
          { point: await startingPoint(), parts },
          leaver
        )
      ),
    actions: [
      ...APP_ACTIONS,
      COMMAND_STEPS.nextAnswerIsLost,
      COMMAND_STEPS.nextCommitIsRefused,
      COMMAND_STEPS.nextStatementMeetsDeadlock,
      COMMAND_STEPS.nextStatementTakesTooLong,
      COMMAND_STEPS.nextWorkerStops,
      ...troublesOfQuestions<AppWorld>(({ apps }) => apps.memory),
    ],
  });

export function appsTarget(scope: Scope = {}): SystemTarget<AppWorld> {
  const { parts = PRODUCTION_PARTS } = scope;
  const target = within<AppWorld>(scope, {
    id: 'apps/everybody',
    title: 'Every command and question in the real apps of everybody',
    domain: 'persistence',
    sources: SOURCES,
    mechanisms: [
      'property-based',
      'model-based',
      'metamorphic',
      'fault-injection',
      'concurrency',
    ],
    simulation:
      'The production app without its screens runs on up to seven devices: the engine that keeps its data, its upload queue and its connection for live messages. All of them talk to one whole production server and its hub in the same process. A device has a SQLite database that outlives the app. Requests and messages take between 4 and 94 ms, no push message leaves the server, transactions run one after another and nobody deletes an account.',
    system: systemOf(parts),
    faults: { ...PHONE_FAULTS, ...SAVE_FAULTS, ...QUESTION_FAULTS },
    watchFaults: combineFaults(watchPhones, watchServer),
    invariants: APP_INVARIANTS,
    enabled: canArmWorkerStop,
    accepts: acceptsAppStep,
    observe: observeApps,
    settle: async ({ surface }) => {
      await everybodyComesBack(surface);
      await everybodyLooks(surface);
    },
    elapse: { minMs: SHORTEST_PAUSE_MS, maxMs: LONGEST_PAUSE_MS },
    starts: WHILE_SIGNED_IN,
    maxSteps: 24,
  });
  return {
    ...target,
    play: (setup, drive, limits) =>
      withoutCryptoThreads(() => target.play(setup, drive, limits)),
  };
}
