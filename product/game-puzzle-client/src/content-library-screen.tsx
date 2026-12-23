import { useMyId } from '@product/auth-client/use-current-user';
import {
  type AttemptLibrary,
  projectAttemptPosition,
} from '@product/game-puzzle-shared/attempt-library';
import {
  type ContentLibrary,
  discoverContent,
  workingContentDraft,
} from '@product/game-puzzle-shared/content-library';
import { decodePackDefinition } from '@product/game-puzzle-shared/content-pack';
import type {
  ContentKind,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import {
  indexedPackProgress,
  indexPacks,
  type PackIndex,
} from '@product/game-puzzle-shared/pack-progress';
import {
  type ContentText,
  useContentText,
} from '@product/moderation-client/use-content-text';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { contentPlaceOf } from '@product/puzzle-draft-client/content-places';
import {
  useContentGame,
  useContentPlace,
} from '@product/puzzle-draft-client/game-context';
import { useContentLibraryState } from '@product/puzzle-draft-client/library-context';
import {
  byContentId,
  type ContentPages,
} from '@product/puzzle-draft-client/use-content-pages';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import { useQuickStart } from '@product/quick-play-client/quick-start-context';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  dynamicComponent,
  untrack,
} from 'solid-js';
import { useAttemptBookmarks } from './attempt-bookmarks';
import { LibraryPlayerProvider } from './content-daily-challenge';
import { packSegments, recentPackPuzzle, shippedPacks } from './content-packs';
import type { RoomPuzzlePack } from './puzzle-content-client';
import {
  type ContentLibraryAttempt,
  type ContentLibraryDraft,
  type ContentLibraryEdition,
  PuzzlePacksHomeScreenView,
} from './puzzle-packs-home-screen-view';
import { useContentCreate } from './use-content-create';
import { useContentPlay } from './use-content-play';
import { useLibraryDaily } from './use-library-daily';

function previewOf(
  content: ContentLibrary,
  kind: ContentKind,
  definition: string
): string | undefined {
  if (kind === 'puzzle') return definition || undefined;
  const items = decodePackDefinition(definition)?.items ?? [];
  for (const item of items) {
    const revision = content.revisions.find(
      (entry) => entry.id === item.revisionId
    );
    if (revision !== undefined) return revision.definition || undefined;
    const draft = workingContentDraft(content, item.puzzleId);
    if (draft !== null) return draft.definition || undefined;
  }
  return undefined;
}

function progressOf(
  index: PackIndex,
  edition: Pick<ContentRevision, 'id' | 'kind'>,
  sequence?: { resume: ContentRevision | undefined }
) {
  if (edition.kind !== 'pack') return undefined;
  const progress = indexedPackProgress(index, edition.id);
  return progress === null
    ? undefined
    : {
        completed: progress.completedCount,
        total: progress.total,
        segments:
          sequence &&
          packSegments({
            ...progress,
            next: sequence.resume
              ? { revisionId: sequence.resume.id }
              : progress.next,
          }),
      };
}

function withPreview(
  source: { content: ContentLibrary; index: PackIndex },
  edition: ContentRevision,
  text: ContentText,
  resume?: ContentRevision
) {
  const { content, index } = source;
  return {
    ...edition,
    title: text.title(edition),
    description: text.description(edition),
    preview: previewOf(content, edition.kind, edition.definition),
    progress: progressOf(index, edition, { resume }),
    resume: resume && {
      revisionId: resume.id,
      title: text.title(resume),
      preview: resume.definition,
    },
  };
}

function packOf(
  args: { index: PackIndex; text: ContentText },
  packRevisionId: string | null
) {
  if (packRevisionId === null) return undefined;
  const pack = args.index.revisions.get(packRevisionId);
  if (!pack) return undefined;
  const progress = progressOf(args.index, pack);
  return progress && { title: args.text.title(pack), ...progress };
}

function savedAttempts(args: {
  game: PuzzleContent;
  content: ContentLibrary;
  play: AttemptLibrary;
  index: PackIndex;
  limit: number;
  mode: 'ordinary' | 'playtest';
  text: ContentText;
}): readonly ContentLibraryAttempt[] {
  const { positions, revisions, completed } = args.index;
  return args.play.attempts
    .slice(0, args.limit)
    .filter((attempt) => attempt.mode === args.mode)
    .map((attempt) => {
      const source =
        args.mode === 'ordinary'
          ? revisions.get(attempt.source_id)
          : args.content.drafts.find((entry) => entry.id === attempt.source_id);
      const position = positions.get(attempt.current_position_id);
      const current =
        args.mode === 'ordinary' &&
        position?.attempt_id === attempt.id &&
        source &&
        attempt.rules_version === args.game.rulesVersion
          ? projectAttemptPosition({
              position,
              definition: source.definition,
              game: args.game,
            })
          : null;
      return {
        id: attempt.id,
        title: args.text.title(source),
        preview: source?.definition,
        difficulty: source?.difficulty,
        pack: packOf(args, attempt.pack_revision_id),
        completed:
          args.mode === 'ordinary' &&
          (current?.complete ??
            completed.get(attempt.source_id)?.attempt_id === attempt.id),
      };
    });
}

function ownedDrafts(
  content: ContentLibrary,
  ownerId: string,
  limit: number,
  text: ContentText
): readonly ContentLibraryDraft[] {
  return content.documents
    .filter((doc) => doc.owner_id === ownerId)
    .toSorted(byContentId)
    .slice(0, limit)
    .filter((doc) => doc.deleted_at === null)
    .map((doc) => {
      const draft = workingContentDraft(content, doc.id);
      return {
        id: doc.id,
        kind: doc.kind,
        title: text.title(draft ?? undefined),
        status: doc.status,
        preview: previewOf(content, doc.kind, draft?.definition ?? ''),
      };
    });
}

function publishedEditions(
  content: ContentLibrary,
  index: PackIndex,
  page: {
    readonly gameId: string;
    readonly documents: ContentLibrary['documents'];
    readonly text: ContentText;
  }
) {
  const documents = page.documents;
  const editions = discoverContent({ ...content, documents }, page.gameId);
  const rank = new Map(
    documents.map((doc, index) => [doc.published_revision_id, index])
  );
  return editions
    .toSorted((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
    .map((edition) => withPreview({ content, index }, edition, page.text));
}

function useLibraryDenials() {
  const decision = useDecision(PERMISSION.puzzlesReadOwnContent);
  const personalDenial = useDeniedView({
    get decision() {
      return decision();
    },
  });
  const mayCreate = useDecision(PERMISSION.puzzlesCreateContent);
  const createDenial = useDeniedView({
    get decision() {
      return mayCreate();
    },
  });
  return { personalDenial, createDenial };
}

type LibraryListSource = Pick<
  ReturnType<typeof useContentLibraryState>,
  'content' | 'play'
> & {
  readonly pages: {
    readonly published: Pick<ContentPages['published'], 'documents'>;
    readonly owned: Pick<ContentPages['owned'], 'limit'>;
    readonly attempts: Pick<ContentPages['attempts'], 'limit'>;
  };
};

export function useLibraryLists(
  data: LibraryListSource,
  input: {
    readonly gameId: string;
    readonly game: PuzzleContent;
    readonly myId: Accessor<string>;
    readonly text: ContentText;
  }
) {
  const { gameId, myId, text } = input;
  const packIndex = createMemo(() =>
    indexPacks(data.content(), data.play(), {
      gameId,
      owner: myId(),
      rulesVersion: input.game.rulesVersion,
    })
  );
  const attemptList = (mode: 'ordinary' | 'playtest') =>
    createMemo(() =>
      savedAttempts({
        game: input.game,
        content: data.content(),
        play: data.play(),
        index: packIndex(),
        limit: data.pages.attempts.limit(),
        mode,
        text,
      })
    );
  const bundled = createMemo(() => {
    const content = data.content();
    const index = packIndex();
    const packs = shippedPacks(content, gameId);
    const recent = recentPackPuzzle(packs, index, input.game);
    return packs.map((pack) => {
      const puzzle = recent?.packId === pack.id ? recent.puzzle : undefined;
      return withPreview({ content, index }, pack, text, puzzle);
    });
  });
  const drafts = createMemo(() =>
    ownedDrafts(data.content(), myId(), data.pages.owned.limit(), text)
  );
  const published = createMemo(() =>
    publishedEditions(data.content(), packIndex(), {
      gameId,
      documents: data.pages.published.documents(),
      text,
    })
  );
  const attempts = attemptList('ordinary');
  const playtests = attemptList('playtest');
  return { bundled, drafts, attempts, playtests, published, packIndex };
}

const ROOM_PACK = 'room-puzzles';
function roomEdition(room: RoomPuzzlePack): ContentLibraryEdition {
  return {
    kind: 'pack',
    id: ROOM_PACK,
    document_id: ROOM_PACK,
    title: room.title,
    description: room.description,
    difficulty: '',
    progress: { completed: room.solved.length, total: room.items.length },
  };
}

type ContentLibraryScreenProps = {
  room?: RoomPuzzlePack | undefined;
  onRoom?: () => void;
};

/** The puzzle library: editions to start, challenges to take and what has been played. */
export function ContentLibraryScreen(
  props: ContentLibraryScreenProps = {}
): JSX.Element {
  const model = useLibraryHome(props);
  return (
    <LibraryPlayerProvider
      value={{
        ...model.player,
        packIndex: model.lists.packIndex,
        daily: model.daily,
      }}
    >
      <PuzzlePacksHomeScreenView
        gameId={model.game.id}
        status={model.data.isLoading() ? 'loading' : 'ready'}
        place={contentPlaceOf(model.game.section, model.nav.place())}
        onOpen={model.nav.open}
        title={model.game.title}
        create={model.creation.state()}
        createDenial={model.createDenial()}
        canCreatePuzzle={model.game.client.authoring !== undefined}
        onCreate={model.creation.create}
        bundledPacks={model.packs()}
        onContinuePack={model.resume}
        personalDenial={model.personalDenial()}
        drafts={model.lists.drafts()}
        attempts={model.lists.attempts()}
        bookmarks={model.bookmarks}
        playtests={model.lists.playtests()}
        published={model.lists.published()}
        syncing={model.data.isFetching()}
        more={{
          owned: model.pages.owned.hasMore(),
          attempts: model.pages.attempts.hasMore(),
          published: model.pages.published.hasMore(),
        }}
        renderPreview={
          model.preview === undefined
            ? undefined
            : (definition) => <model.Preview definition={definition} />
        }
        onOpenEdition={model.openEdition}
        onPlay={(revisionId) => model.player.play(revisionId, null)}
        starting={model.player.starting() ?? undefined}
        playFailure={model.player.failure()?.message}
        onRetryPlay={model.player.retry}
        onOpenDraft={(documentId) =>
          model.game.open({ kind: 'builder', documentId })
        }
        onOpenAttempt={(attemptId) =>
          model.game.open({ kind: 'attempt', attemptId })
        }
        onMoreOwned={model.pages.owned.more}
        onMoreAttempts={model.pages.attempts.more}
        onMorePublished={model.pages.published.more}
      />
    </LibraryPlayerProvider>
  );
}

export function libraryPacksWithRoom(
  starters: readonly ContentLibraryEdition[],
  room: RoomPuzzlePack | undefined
): readonly ContentLibraryEdition[] {
  return room === undefined ? starters : [...starters, roomEdition(room)];
}

function useLibraryHome(props: ContentLibraryScreenProps) {
  const game = useContentGame();
  const nav = useContentPlace();
  const data = useContentLibraryState();
  const myId = useMyId();
  const { personalDenial, createDenial } = useLibraryDenials();
  const creation = useContentCreate();
  const pages = data.pages;
  const lists = useLibraryLists(data, {
    gameId: game.id,
    game: game.content,
    myId,
    text: useContentText(),
  });
  const preview = game.client.Preview;
  const Preview = dynamicComponent(() => preview);
  const packs = createMemo(() =>
    libraryPacksWithRoom(lists.bundled(), props.room)
  );
  const { openEdition, player, resume } = usePackActions(props, lists);
  useQuickPuzzle({
    first: () => lists.bundled()[0]?.id,
    waiting: () => data.isLoading() || data.isFetching(),
    start: resume,
  });
  return {
    game,
    nav,
    data,
    personalDenial,
    daily: useLibraryDaily(),
    bookmarks: useAttemptBookmarks(),
    createDenial,
    creation,
    pages,
    lists,
    preview,
    Preview,
    packs,
    openEdition,
    player,
    resume,
  };
}

function useQuickPuzzle(args: {
  readonly first: Accessor<string | undefined>;
  readonly waiting: Accessor<boolean>;
  readonly start: (packRevisionId: string) => void;
}): void {
  const quick = useQuickStart();
  createEffect(
    () => {
      if (!quick.wants('puzzle')) return undefined;
      return args.first() ?? (args.waiting() ? undefined : null);
    },
    (pack) => {
      if (pack === undefined) return;
      quick.settle();
      if (pack !== null) untrack(() => args.start(pack));
    }
  );
}

function usePackActions(
  props: ContentLibraryScreenProps,
  lists: ReturnType<typeof useLibraryLists>
) {
  const game = useContentGame();
  const openEdition = (revisionId: string): void => {
    if (revisionId === ROOM_PACK && props.room) {
      props.onRoom?.();
      return;
    }
    game.open({ kind: 'edition', revisionId, packRevisionId: null });
  };
  const player = useContentPlay();
  const resume = (packRevisionId: string) => {
    if (packRevisionId === ROOM_PACK || !player.allowed()) {
      openEdition(packRevisionId);
      return;
    }
    const saved = lists
      .bundled()
      .find((pack) => pack.id === packRevisionId)?.resume;
    const next =
      saved ?? indexedPackProgress(lists.packIndex(), packRevisionId)?.next;
    if (!next) {
      openEdition(packRevisionId);
      return;
    }
    player.play(next.revisionId, packRevisionId);
  };
  return { openEdition, player, resume };
}
