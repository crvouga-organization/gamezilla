import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  type AttemptLibrary,
  projectAttemptPosition,
} from '@libs/game-puzzle-shared-ts/attempt-library';
import {
  type ContentLibrary,
  discoverContent,
  workingContentDraft,
} from '@libs/game-puzzle-shared-ts/content-library';
import { decodePackDefinition } from '@libs/game-puzzle-shared-ts/content-pack';
import type {
  ContentKind,
  ContentRevision,
} from '@libs/game-puzzle-shared-ts/content-types';
import { packProgress } from '@libs/game-puzzle-shared-ts/pack-progress';
import {
  type ContentText,
  useContentText,
} from '@libs/moderation-client-ts/use-content-text';
import { useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { contentPlaceOf } from '@libs/puzzle-draft-client-ts/content-places';
import {
  useContentGame,
  useContentPlace,
} from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import {
  byContentId,
  type ContentPages,
} from '@libs/puzzle-draft-client-ts/use-content-pages';
import { useDeniedView } from '@libs/puzzle-draft-client-ts/use-denied-view';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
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
import { packToContinue } from './content-library-hub-view';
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
  content: ContentLibrary,
  play: AttemptLibrary,
  edition: Pick<ContentRevision, 'id' | 'kind'>,
  sequence?: { resume: ContentRevision | undefined }
) {
  if (edition.kind !== 'pack') return undefined;
  const progress = packProgress({ content, play, packRevisionId: edition.id });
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
  source: { content: ContentLibrary; play: AttemptLibrary },
  edition: ContentRevision,
  text: ContentText,
  resume?: ContentRevision
) {
  const { content, play } = source;
  return {
    ...edition,
    title: text.title(edition),
    description: text.description(edition),
    preview: previewOf(content, edition.kind, edition.definition),
    progress: progressOf(content, play, edition, { resume }),
    resume: resume && {
      revisionId: resume.id,
      title: text.title(resume),
      preview: resume.definition,
    },
  };
}

function packOf(
  args: {
    readonly content: ContentLibrary;
    readonly play: AttemptLibrary;
    readonly text: ContentText;
  },
  packRevisionId: string | null
) {
  const { content, play } = args;
  const pack =
    packRevisionId === null
      ? undefined
      : content.revisions.find((entry) => entry.id === packRevisionId);
  const progress =
    pack === undefined ? undefined : progressOf(content, play, pack);
  return pack === undefined || progress === undefined
    ? undefined
    : { title: args.text.title(pack), ...progress };
}

function savedAttempts(args: {
  game: PuzzleContent;
  content: ContentLibrary;
  play: AttemptLibrary;
  limit: number;
  mode: 'ordinary' | 'playtest';
  text: ContentText;
}): readonly ContentLibraryAttempt[] {
  const positions = new Map(args.play.positions.map((row) => [row.id, row]));
  const completions = new Set(
    args.play.completions.map((row) => row.attempt_id)
  );
  return args.play.attempts
    .slice(0, args.limit)
    .filter((attempt) => attempt.mode === args.mode)
    .map((attempt) => {
      const source =
        args.mode === 'ordinary'
          ? args.content.revisions.find(
              (entry) => entry.id === attempt.source_id
            )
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
          (current?.complete ?? completions.has(attempt.id)),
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
  play: AttemptLibrary,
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
    .map((edition) => withPreview({ content, play }, edition, page.text));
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
  const attemptList = (mode: 'ordinary' | 'playtest') => {
    const list = createMemo(() =>
      savedAttempts({
        game: input.game,
        content: data.content(),
        play: data.play(),
        limit: data.pages.attempts.limit(),
        mode,
        text,
      })
    );
    return list;
  };
  const bundled = createMemo(() => {
    const content = data.content();
    const play = data.play();
    const packs = shippedPacks(content, gameId);
    const recent = recentPackPuzzle({
      packs,
      content,
      play,
      game: input.game,
      owner: myId(),
    });
    return packs.map((pack) => {
      const puzzle = recent?.packId === pack.id ? recent.puzzle : undefined;
      return withPreview({ content, play }, pack, text, puzzle);
    });
  });
  const drafts = createMemo(() =>
    ownedDrafts(data.content(), myId(), data.pages.owned.limit(), text)
  );
  const published = createMemo(() =>
    publishedEditions(data.content(), data.play(), {
      gameId,
      documents: data.pages.published.documents(),
      text,
    })
  );
  const attempts = attemptList('ordinary');
  const playtests = attemptList('playtest');
  return { bundled, drafts, attempts, playtests, published };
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

function usePackShortcut(
  model: ReturnType<typeof useLibraryHome>,
  takeStart?: () => boolean
) {
  const first = untrack(() =>
    takeStart?.() && model.game.section === 'play'
      ? packToContinue(model.lists.bundled())
      : undefined
  );
  if (first)
    createEffect(
      () => first.id,
      (id) => untrack(() => model.resume(id))
    );
  return first;
}

type ContentLibraryScreenProps = {
  room?: RoomPuzzlePack | undefined;
  onRoom?: () => void;
  takeStart?: () => boolean;
};

export function ContentLibraryScreen(
  props: ContentLibraryScreenProps = {}
): JSX.Element {
  const model = useLibraryHome(props);
  const first = usePackShortcut(model, props.takeStart);
  return (
    <LibraryPlayerProvider value={{ ...model.player, owner: model.myId }}>
      <PuzzlePacksHomeScreenView
        gameId={model.game.id}
        status={
          model.data.isLoading() || (first && model.player.starting() !== null)
            ? 'loading'
            : 'ready'
        }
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
  const openedWithRoom = untrack(() => props.room !== undefined);
  const packs = createMemo(() => {
    const starters = lists.bundled();
    if (!props.room) return starters;
    const shared = roomEdition(props.room);
    return openedWithRoom ? [shared, ...starters] : [...starters, shared];
  });
  const { openEdition, player, resume } = usePackActions(props, lists.bundled);
  return {
    game,
    myId,
    nav,
    data,
    personalDenial,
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

function usePackActions(
  props: ContentLibraryScreenProps,
  bundled: Accessor<readonly ContentLibraryEdition[]>
) {
  const game = useContentGame();
  const data = useContentLibraryState();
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
    const saved = bundled().find((pack) => pack.id === packRevisionId)?.resume;
    const next =
      saved ??
      packProgress({
        content: data.content(),
        play: data.play(),
        packRevisionId,
      })?.next;
    if (!next) {
      openEdition(packRevisionId);
      return;
    }
    player.play(next.revisionId, packRevisionId);
  };
  return { openEdition, player, resume };
}
