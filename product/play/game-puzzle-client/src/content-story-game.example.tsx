import { ClockProvider, useClockContext } from '@platform/clock-client/solid';
import { ClipboardProvider } from '@platform/device-client/solid';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import type { Kv } from '@platform/kv-shared/interface';
import { LoggerProvider } from '@platform/logger-client/solid';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { IdProvider } from '@platform/uuid-client/solid';
import { AuthClientProvider } from '@product/auth-client/auth-client-provider';
import { AuthModalsProvider } from '@product/auth-client/auth-modals-provider';
import { ConfigServiceProvider } from '@product/auth-client/config-service-context';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import type {
  ContentPlace,
  ContentSection,
  ContentSubject,
} from '@product/puzzle-draft-client/content-places';
import {
  ContentGameProvider,
  ContentPlaceProvider,
} from '@product/puzzle-draft-client/game-context';
import type { PuzzlePacksClient } from '@product/puzzle-draft-client/puzzle-packs-client';
import { PuzzlePacksLibraryProvider } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { useContentPages } from '@product/puzzle-draft-client/use-content-pages';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import {
  COUNTING,
  COUNTING_CLIENT,
  COUNTING_CONTENT,
} from './content-story-counting.example';
import { countingLibrary } from './content-story-editions.example';
import {
  STORY_ME,
  STORY_NOW,
  type StoryTables,
  storyAccount,
  storyEngine,
} from './content-story-engine.example';

type StoryLibrary = {
  readonly content: PuzzlePacksLibrary;
  readonly play: AttemptLibrary;
};

export type StoryWrite = (
  name: string,
  args: unknown,
  update: (change: (now: StoryLibrary) => Partial<StoryLibrary>) => void
) => Promise<string | undefined> | string | undefined;

export type StoryPuzzleGameProps = {
  readonly content?: PuzzlePacksLibrary | undefined;
  readonly play?: AttemptLibrary | undefined;
  readonly section?: ContentSection | undefined;
  readonly place?: ContentPlace | undefined;
  readonly subject?: ContentSubject | undefined;
  readonly client?: PuzzlePacksClient | undefined;
  readonly hint?: PuzzlePacks['hint'];
  readonly kv?: Kv | undefined;
  readonly write?: StoryWrite | undefined;
  readonly tables?: StoryTables | undefined;
  readonly open?: ((subject: ContentSubject) => void) | undefined;
  readonly children: () => JSX.Element;
};

export const NOTHING_PLAYED: AttemptLibrary = {
  attempts: [],
  positions: [],
  completions: [],
};

function storyWrites(
  write: StoryWrite | undefined,
  update: Parameters<StoryWrite>[2]
): MutationClient {
  return {
    query: async () => [],
    drain: async () => undefined,
    mutate: async (mutation, args) => {
      const refused = await write?.(mutation.name, args, update);
      return refused === undefined
        ? { ok: true, mutationId: 'story-write' }
        : {
            ok: false,
            failures: [
              { rule: 'storage', code: 'WRITE_FAILED', message: refused },
            ],
          };
    },
  };
}

const CATALOG = createPuzzlePacksCatalog([
  { id: COUNTING, puzzlePacks: COUNTING_CONTENT },
]);

function PuzzleGameState(
  props: StoryPuzzleGameProps & { readonly library: () => StoryLibrary }
): JSX.Element {
  const [place, open] = createSignal<ContentPlace>(
    untrack(() => props.place) ?? { screen: 'packs' }
  );
  const content = () => props.library().content;
  const play = () => props.library().play;
  const pages = useContentPages(
    content,
    play,
    () => props.subject ?? { kind: 'library' }
  );
  return (
    <ContentGameProvider
      value={{
        id: COUNTING,
        title: 'Counting',
        section: props.section ?? 'play',
        content: props.hint
          ? { ...COUNTING_CONTENT, hint: props.hint }
          : COUNTING_CONTENT,
        client: props.client ?? COUNTING_CLIENT,
        catalog: CATALOG,
        open: (subject) => props.open?.(subject),
        back: () => undefined,
        openPacks: () => props.open?.({ kind: 'library' }),
      }}
    >
      <PuzzlePacksLibraryProvider
        value={{
          content,
          play,
          isLoading: () => false,
          isFetching: () => false,
          pages,
        }}
      >
        <ContentPlaceProvider value={{ place, open }}>
          {props.children()}
        </ContentPlaceProvider>
      </PuzzlePacksLibraryProvider>
    </ContentGameProvider>
  );
}

type StoryLogger = Parameters<typeof LoggerProvider>[0]['value'];

const quietLogger: StoryLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => quietLogger,
};

type AuthPort = Parameters<typeof AuthClientProvider>[0]['port'];

function storyAuth(): AuthPort {
  const snapshot = {
    session: {
      externalUserId: STORY_ME,
      accountId: STORY_ME,
      email: null,
      expiresAt: null,
      authenticatedAt: new Date(0),
    },
    isHydrated: true,
    error: null,
  };
  const done = async () => undefined;
  return {
    provider: 'story',
    session: {
      getSnapshot: () => snapshot,
      subscribe: () => () => undefined,
      refresh: done,
    },
    signIn: done,
    requestEmailLink: done,
    signInWithEmailLink: done,
    signOut: done,
    signOutEverywhere: done,
    listIdentities: async () => [],
    prepareLink: done,
    linkProvider: done,
    unlinkProvider: async () => [],
    createSeparateAccount: done,
    getFreshToken: async () => null,
  };
}

export function StoryDevice(props: {
  readonly tables: StoryTables;
  readonly kv?: Kv | undefined;
  readonly writes?: MutationClient | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = storyEngine({ tables: untrack(() => props.tables) });
  const writes =
    untrack(() => props.writes) ?? storyWrites(undefined, () => undefined);
  let id = 0;
  return (
    <LoggerProvider value={quietLogger}>
      <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
        <ModerationProvider rules={shippedModerationRules()}>
          <SyncEngineProvider value={engine}>
            <AuthClientProvider port={storyAuth()}>
              <SecureStorageStoreProvider value={storyAccount()}>
                <KvProvider
                  value={untrack(() => props.kv) ?? new KvImplInMemory()}
                >
                  <MutationClientContext value={writes}>
                    <IdProvider
                      createId={() => `story-id-${++id}`}
                      random={() => 0.5}
                    >
                      <ClipboardProvider
                        value={{ writeText: async () => undefined }}
                      >
                        <AuthModalsProvider>
                          {props.children}
                        </AuthModalsProvider>
                      </ClipboardProvider>
                    </IdProvider>
                  </MutationClientContext>
                </KvProvider>
              </SecureStorageStoreProvider>
            </AuthClientProvider>
          </SyncEngineProvider>
        </ModerationProvider>
      </ConfigServiceProvider>
    </LoggerProvider>
  );
}

export function StoryToday(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const outer = useClockContext();
  const running = untrack(() => outer.clock);
  const started = running.now();
  const clock = { now: () => STORY_NOW + running.now() - started };
  return (
    <ClockProvider
      clock={clock}
      timers={outer.timers}
      frame={outer.frame}
      visibility={outer.visibility}
    >
      {props.children}
    </ClockProvider>
  );
}

export function StoryPuzzleGame(props: StoryPuzzleGameProps): JSX.Element {
  const [library, setLibrary] = createSignal<StoryLibrary>(
    untrack(() => ({
      content: props.content ?? countingLibrary(),
      play: props.play ?? NOTHING_PLAYED,
    }))
  );
  const writes = storyWrites(
    untrack(() => props.write),
    (change) => setLibrary((now) => ({ ...now, ...change(now) }))
  );
  const tables: StoryTables = {
    ...untrack(() => props.tables),
    puzzle_content_revisions: (values) =>
      library().content.revisions.filter((row) => values.includes(row.id)),
  };
  return (
    <StoryToday>
      <StoryDevice tables={tables} kv={props.kv} writes={writes}>
        <PuzzleGameState
          library={library}
          section={props.section}
          place={props.place}
          subject={props.subject}
          client={props.client}
          hint={props.hint}
          open={props.open}
        >
          {props.children}
        </PuzzleGameState>
      </StoryDevice>
    </StoryToday>
  );
}
