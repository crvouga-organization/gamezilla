import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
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
  indexPackAttempts,
  indexPackCompletions,
  type PackIndex,
  packDefinition,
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
import {
  packSegments,
  recentPackPuzzle,
  shippedPackItems,
  shippedPacks,
} from './content-packs';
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

function previewRevision(
  content: ContentLibrary,
  id: string | null,
  revisions?: PackIndex['revisions']
) {
  if (id === null) return;
  return revisions
    ? revisions.get(id)
    : content.revisions.find((entry) => entry.id === id);
}

function previewItems(source: string | ContentRevision) {
  const definition =
    typeof source === 'string'
      ? decodePackDefinition(source)
      : packDefinition(source);
  return definition?.items ?? [];
}

function previewOf(
  content: ContentLibrary,
  kind: ContentKind,
  source: string | ContentRevision,
  revisions?: PackIndex['revisions']
): string | undefined {
  if (kind === 'puzzle')
    return (
      (typeof source === 'string' ? source : source.definition) || undefined
    );
  for (const item of previewItems(source)) {
    const revision = previewRevision(content, item.revisionId, revisions);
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

function editionCard(
  content: ContentLibrary,
  revisions: PackIndex['revisions'],
  edition: ContentRevision,
  text: ContentText
) {
  let preview: { value: string | undefined } | undefined;
  return {
    ...edition,
    title: text.title(edition),
    description: text.description(edition),
    preview: () =>
      (preview ??= {
        value: previewOf(content, edition.kind, edition, revisions),
      }).value,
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
  page: {
    readonly gameId: string;
    readonly documents: ContentLibrary['documents'];
  }
) {
  const documents = page.documents;
  const editions = discoverContent({ ...content, documents }, page.gameId);
  const rank = new Map(
    documents.map((doc, index) => [doc.published_revision_id, index])
  );
  return editions.toSorted(
    (a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)
  );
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

function usePackIndex(
  data: LibraryListSource,
  player: Accessor<{ owner: string; gameId: string; rulesVersion: number }>
) {
  const revisions = createMemo(() => data.content().revisions);
  const attempts = createMemo(() => data.play().attempts);
  const completions = createMemo(() => data.play().completions);
  const positions = createMemo(() => data.play().positions);
  const editions = createMemo(
    () => new Map(revisions().map((row) => [row.id, row]))
  );
  const heads = createMemo(
    () => new Map(positions().map((row) => [row.id, row]))
  );
  const credit = createMemo(() =>
    indexPackCompletions(completions(), player().owner)
  );
  const recent = createMemo(() => indexPackAttempts(attempts(), player()));
  return createMemo(() => ({
    revisions: editions(),
    positions: heads(),
    completed: credit(),
    ...recent(),
  }));
}

function packDependencies(packs: readonly ContentRevision[]) {
  const containing = new Map<string, Set<string>>();
  for (const { pack, item } of shippedPackItems(packs)) {
    if (item.revisionId === null) continue;
    const ids = containing.get(item.revisionId) ?? new Set<string>();
    ids.add(pack.id);
    containing.set(item.revisionId, ids);
  }
  return containing;
}

function changedCards(
  containing: ReturnType<typeof packDependencies>,
  prev: PackIndex,
  next: PackIndex
) {
  const dirty = new Set<string>();
  function changed(id: string) {
    for (const pack of containing.get(id) ?? []) dirty.add(pack);
  }
  for (const key of ['completed', 'latestBySource'] as const) {
    if (prev[key] === next[key]) continue;
    for (const id of prev[key].keys()) if (!next[key].has(id)) changed(id);
    for (const id of next[key].keys()) if (!prev[key].has(id)) changed(id);
  }
  changedActive(prev.activeByPack, next.activeByPack, dirty);
  return dirty;
}

function changedActive(
  prev: PackIndex['activeByPack'],
  next: PackIndex['activeByPack'],
  dirty: Set<string>
) {
  if (prev === next) return;
  for (const [id, row] of prev)
    if (next.get(id)?.source_id !== row.source_id) dirty.add(id);
  for (const id of next.keys()) if (!prev.has(id)) dirty.add(id);
}

type Resume = { packId: string; puzzle: ContentRevision; title: string };
function projectCards(
  cards: ReturnType<typeof editionCard>[],
  containing: ReturnType<typeof packDependencies>
) {
  let prior:
    | {
        index: PackIndex;
        resume: Resume | undefined;
        rows: ContentLibraryEdition[];
      }
    | undefined;
  return (index: PackIndex, resume?: Resume) => {
    const previous = prior;
    const dirty = previous && changedCards(containing, previous.index, index);
    if (previous?.resume !== resume) {
      if (previous?.resume) dirty?.add(previous.resume.packId);
      if (resume) dirty?.add(resume.packId);
    }
    if (previous && dirty?.size === 0) return previous.rows;
    const rows = cards.map((card, i) => {
      const old = previous?.rows[i];
      if (old && !dirty?.has(card.id)) return old;
      const saved = resume?.packId === card.id ? resume : undefined;
      return {
        ...card,
        get preview() {
          return card.preview();
        },
        progress: progressOf(index, card, { resume: saved?.puzzle }),
        resume: saved && {
          revisionId: saved.puzzle.id,
          title: saved.title,
          preview: saved.puzzle.definition,
        },
      };
    });
    prior = { index, resume, rows };
    return rows;
  };
}

function useEditionCards(
  data: LibraryListSource,
  index: Accessor<PackIndex>,
  input: {
    editions: Accessor<readonly ContentRevision[]>;
    text: ContentText;
    game?: PuzzleContent;
  }
) {
  const listed = createMemo(input.editions);
  const revisions = createMemo(() => index().revisions);
  const project = createMemo(() => {
    const editions = listed();
    const cards = editions.map((row) =>
      editionCard(data.content(), revisions(), row, input.text)
    );
    return projectCards(
      cards,
      packDependencies(editions.filter((edition) => edition.kind === 'pack'))
    );
  });
  const selection = createMemo(
    () => input.game && recentPackPuzzle(listed(), index(), input.game)
  );
  const recent = createMemo(() => selection()?.puzzle);
  const pack = createMemo(() => selection()?.packId);
  const resume = createMemo(() => {
    const puzzle = recent();
    const packId = pack();
    return puzzle && packId
      ? { puzzle, packId, title: input.text.title(puzzle) }
      : undefined;
  });
  return createMemo(() => project()(index(), resume()));
}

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
  const packIndex = usePackIndex(
    data,
    createMemo(() => ({
      gameId,
      owner: myId(),
      rulesVersion: input.game.rulesVersion,
    }))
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
  const bundled = useEditionCards(data, () => packIndex(), {
    editions: () => shippedPacks(data.content(), gameId),
    text,
    game: input.game,
  });
  const drafts = createMemo(() =>
    ownedDrafts(data.content(), myId(), data.pages.owned.limit(), text)
  );
  const published = useEditionCards(data, () => packIndex(), {
    editions: () =>
      publishedEditions(data.content(), {
        gameId,
        documents: data.pages.published.documents(),
      }),
    text,
  });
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
