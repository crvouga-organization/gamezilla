import {
  combineFaults,
  directFaults,
  type SystemDefinition,
} from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { SyncApp } from '@platform/sync-engine-harness/scenario-app';
import {
  createSyncHarness,
  syncVirtual,
} from '@platform/sync-engine-harness/scenario-boot';
import type { SyncHarness } from '@platform/sync-engine-harness/scenario-system';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import type {
  BundledPuzzlePack,
  PuzzlePacks,
} from '@platform/turn-game-shared/game-puzzle-packs';
import type { PuzzlePacksClient } from '@product/game-puzzle-client/puzzle-packs-client';
import type { ContentBody } from '@product/game-puzzle-shared/content-types';
import { SeedBuiltInPacks } from '@product/puzzle-catalogue-server/seed-built-in-packs';
import { fireEvent } from '@solidjs/testing-library';
import { ATTEMPT_ACTIONS } from './attempt-actions';
import { observeAttemptAdoption } from './attempt-adoption-actions';
import { ATTEMPT_FIXTURES } from './attempt-fixtures';
import {
  loadEarlierAttemptsThroughScreen,
  seedEqualTimeAttempts,
} from './attempt-page-actions';
import { playTwoMovesAtOnce } from './attempt-queue-actions';
import { ATTEMPT_REOPEN_ACTIONS } from './attempt-reopen-actions';
import { playTwoStepsThroughScreen } from './attempt-screen-actions';
import type { BuilderSession } from './builder-session';
import { CONTENT_ACTIONS } from './content-actions';
import { countingContentClient } from './content-example-client';
import { contentActorId } from './content-identity';
import { PRIVATE_CONTENT } from './content-invariants';
import { PUBLICATION_ACTIONS } from './content-publication-actions';
import { createContentThroughScreen } from './content-screen-actions';
import { DAILY_PUZZLE_ACTIONS } from './daily-puzzle-actions';
import { DRAFT_CHOICE_ACTIONS } from './draft-choice-actions';
import { DRAFT_HISTORY_ACTIONS } from './draft-history-actions';
import { EDITION_RULES_ACTIONS } from './edition-rules-actions';
import { createContentExampleApp } from './example-app';
import { exampleContentBootstrapQuery } from './example-app-query';
import {
  type ExampleRules,
  examplePuzzleContentFor,
} from './example-app-rules';
import { saveMetadataThroughScreen } from './metadata-screen-actions';
import { NAMED_PACK_ACTIONS } from './named-pack-actions';
import { OFFLINE_ACTIONS, watchContentFaults } from './offline-actions';
import { OFFLINE_FIXTURES } from './offline-fixtures';
import {
  canRetryPosition,
  type PositionExample,
  RECOVERED_POSITION,
  type RetriedPosition,
  retryFailedPositionOffline,
  settlePositionSave,
} from './position-save-recovery';
import { PUBLICATION_RECOVERY_ACTIONS } from './publication-recovery-actions';
import {
  publishThroughScreen,
  validateThroughScreen,
} from './publication-screen-actions';
import { PACK_ACTIONS } from './puzzle-pack-actions';
import { PACK_PLAY_ACTIONS } from './puzzle-pack-play-actions';
import {
  previewDuringPackReorder,
  reorderWhileAddingPuzzle,
} from './puzzle-pack-workspace-actions';
import { RETAINED_CONTENT_ACTIONS } from './retained-content-actions';
import { startPublishedThroughScreen } from './start-screen-actions';

export type ContentEditor = {
  readonly documentId: string;
  readonly parentId: string;
  body: ContentBody;
};
export type PlaySelection = {
  readonly attemptId: string;
  readonly positionId: string;
};

export type ContentHarnessGame = {
  readonly positionExample: PositionExample;
  readonly id: string;
  readonly title: string;
  readonly client: PuzzlePacksClient;
  readonly content: (rules: ExampleRules) => PuzzlePacks;
  readonly app: (content: PuzzlePacks) => SyncApp;

  readonly packs?: (content: PuzzlePacks) => readonly BundledPuzzlePack[];
};

const COUNTING_GAME: ContentHarnessGame = {
  positionExample: {
    definition: 'target:2',
    initial: 'count:0',
    action: 'step1',
    state: 'count:1',
    control: 'counting-step-one',
    play: (_s, view) => {
      fireEvent.click(view.getByTestId('counting-step-one'));
    },
  },
  id: 'counting',
  title: 'Counting',
  client: countingContentClient,
  content: examplePuzzleContentFor,
  app: createContentExampleApp,
};

export type ContentHarness = SyncHarness & {
  retriedPosition: RetriedPosition | null;
  readonly game: ContentHarnessGame;
  readonly screens: Set<() => void>;
  readonly rules: ExampleRules;
  readonly content: PuzzlePacks;
  readonly documents: Map<string, string>;
  readonly editors: Map<string, ContentEditor>;
  readonly builders: Map<string, BuilderSession>;
  readonly lastResult: Map<string, MutateResult>;
  readonly publicationResults: Map<string, MutateResult>;
  readonly notices: Map<string, string>;
  readonly offline: Set<string>;
  readonly games: Map<string, string>;
  readonly selectedPuzzles: Map<string, string>;
  readonly selectedPacks: Map<string, string>;
  readonly playSelections: Map<string, PlaySelection>;
  readonly earlierPlay: Map<string, PlaySelection>;
  readonly packViews: Map<string, string>;
  readonly rememberedStates: Map<string, string>;
  readonly rememberedEditions: Map<string, string>;
  readonly publishedDrafts: Map<
    string,
    { readonly documentId: string; readonly draftId: string }
  >;
};

const contentEnabled: NonNullable<
  SystemDefinition<ContentHarness>['enabled']
> = (s, { action, args: [id] }) => {
  switch (action) {
    case 'changeContentAttempt':
    case 'restartContentAttempt':
      return typeof id === 'string' && s.playSelections.has(id);
    case 'openOtherAttempt':
      return s.playSelections.has('bob:phone');
    case 'renameContentDraft':
      return typeof id === 'string' && s.editors.has(id);
    case 'renameOtherContentDraft':
      return s.editors.has('alice:phone');
    case 'publishContentDraft':
      return typeof id === 'string' && s.selectedPuzzles.has(id);
    default:
      return true;
  }
};

const CONTENT_FAULTS = {
  retryFailedPositionOffline: {
    fault: 'persistence-failure',
    level: 'harsh',
    boundary: 'puzzle player to the local position table',
    contract:
      'A device may refuse to save a move, then accept a retry while still disconnected from the server.',
  },
  contentDeviceOffline: {
    fault: 'disconnect',
    level: 'ordinary',
    boundary: 'device to sync server',
    contract:
      'A device can lose connectivity while keeping local drafts and positions.',
  },
  reopenContentDevice: {
    fault: 'process-restart',
    level: 'ordinary',
    boundary: 'app on one device',
    contract:
      'The app can restart with its saved database and no in-memory editor.',
  },
} as const;

export function contentDefinition(
  game: ContentHarnessGame,
  actions: readonly CatalogAction<ContentHarness>[],
  {
    name,
    ...details
  }: { readonly name: string } & Pick<
    SystemDefinition<ContentHarness>,
    'id' | 'title' | 'sources' | 'simulation'
  >
): SystemDefinition<ContentHarness> {
  return {
    ...details,
    domain: 'persistence',
    mechanisms: ['invariant', 'fault-injection'],
    system: defineSystem<ContentHarness, { initialContent: boolean }>({
      name,
      args: { initialContent: true },
      actions: [...actions, ...OFFLINE_ACTIONS, retryFailedPositionOffline],
      runtimes: [
        defineRuntime({
          name: 'virtual',
          default: true,
          create: () => syncVirtual(),
        }),
      ],
      create: (session, args) => createContentWorld(session, args, game),
    }),
    watchFaults: combineFaults(
      watchContentFaults,
      directFaults((s: ContentHarness) => ({
        retryFailedPositionOffline: {
          phase: 'before-commit',
          choices: canRetryPosition(s),
          evidence: s.retriedPosition,
        },
      }))
    ),
    faults: CONTENT_FAULTS,
    enabled: contentEnabled,
    settle: ({ surface }) => settlePositionSave(surface),
    invariants: [PRIVATE_CONTENT, RECOVERED_POSITION],
    observe: (s) => ({
      notices: Object.fromEntries(s.notices),
      drafts: s.editors.size,
      attempts: s.playSelections.size,
      packs: s.selectedPacks.size,
      offline: s.offline.size,
      retried: s.retriedPosition !== null,
      rejected: [...s.lastResult.values()].filter((result) => !result.ok)
        .length,
      rules: s.rules.version,
    }),
    maxSteps: 8,
  };
}

export const CONTENT = contentDefinition(
  COUNTING_GAME,
  [
    createContentThroughScreen,
    previewDuringPackReorder,
    reorderWhileAddingPuzzle,
    playTwoStepsThroughScreen,
    publishThroughScreen,
    validateThroughScreen,
    saveMetadataThroughScreen,
    startPublishedThroughScreen,
    observeAttemptAdoption,
    playTwoMovesAtOnce,
    seedEqualTimeAttempts,
    loadEarlierAttemptsThroughScreen,
    ...CONTENT_ACTIONS,
    ...DRAFT_CHOICE_ACTIONS,
    ...DRAFT_HISTORY_ACTIONS,
    ...PUBLICATION_ACTIONS,
    ...PACK_ACTIONS,
    ...NAMED_PACK_ACTIONS,
    ...ATTEMPT_ACTIONS,
    ...ATTEMPT_FIXTURES,
    ...PACK_PLAY_ACTIONS,
    ...OFFLINE_FIXTURES,
    ...RETAINED_CONTENT_ACTIONS,
    ...ATTEMPT_REOPEN_ACTIONS,
    ...PUBLICATION_RECOVERY_ACTIONS,
    ...EDITION_RULES_ACTIONS,
    ...DAILY_PUZZLE_ACTIONS,
  ],
  {
    name: 'puzzle-content',
    id: 'puzzles/content',
    title:
      'Puzzle drafts, publication, packs and saved attempts on two devices per person',
    sources: [
      'product/play/game-puzzle-harness',
      'product/play/game-puzzle-client',
      'product/puzzles/puzzle-catalogue-server',
      'product/play/game-puzzle-shared',
    ],
    simulation:
      'Uses the counting example with the shipped puzzle screens, mutations and queries. Four clients sync with an in-process server on virtual time.',
  }
);
export const CONTENT_TARGET = systemTarget(CONTENT);

function contentSyncApp(
  game: ContentHarnessGame,
  content: PuzzlePacks,
  initialContent: boolean
): SyncApp {
  const contentExampleApp = game.app(content);
  if (initialContent) return contentExampleApp;
  return {
    ...contentExampleApp,
    pack: {
      ...contentExampleApp.pack,
      sessionQuery: {
        name: exampleContentBootstrapQuery.name,
        params: {},
      },
    },
  };
}

async function seedPuzzlePacks(
  session: Parameters<typeof createSyncHarness>[0],
  sync: SyncHarness,
  game: ContentHarnessGame,
  content: PuzzlePacks
): Promise<void> {
  if (game.packs === undefined) return;
  await new SeedBuiltInPacks(sync.server.db, {
    clock: session.ports.clock,
    logger: createNoopLogger(),
    pubsub: null,
  }).run([
    {
      gameId: game.id,
      rulesVersion: content.rulesVersion,
      packs: game.packs(content),
    },
  ]);
}

async function createContentWorld(
  session: Parameters<typeof createSyncHarness>[0],
  args: { readonly initialContent: boolean },
  game: ContentHarnessGame
): Promise<ContentHarness> {
  const screens = new Set<() => void>();
  session.onDispose(() => {
    for (const unmount of screens) unmount();
    screens.clear();
  });
  const rules: ExampleRules = { version: 1 };
  const content = game.content(rules);
  const app = contentSyncApp(game, content, args.initialContent);
  const sync = await createSyncHarness(session, app, {
    clientCount: 0,
    rowImageFanout: false,
    liveResendOnReconnect: false,
    bufferOutboundLive: false,
  });
  await seedPuzzlePacks(session, sync, game, content);
  for (const id of ['alice:phone', 'alice:tablet', 'bob:phone', 'bob:tablet'])
    await sync.addClient({
      id,
      actorId: contentActorId(id.split(':')[0] ?? ''),
    });
  const harness: ContentHarness = {
    ...sync,
    retriedPosition: null,
    screens,
    game,
    rules,
    content,
    documents: new Map(),
    editors: new Map(),
    builders: new Map(),
    lastResult: new Map(),
    publicationResults: new Map(),
    notices: new Map(),
    offline: new Set(),
    games: new Map(),
    selectedPuzzles: new Map(),
    selectedPacks: new Map(),
    playSelections: new Map(),
    earlierPlay: new Map(),
    packViews: new Map(),
    rememberedStates: new Map(),
    rememberedEditions: new Map(),
    publishedDrafts: new Map(),
  };
  return harness;
}
