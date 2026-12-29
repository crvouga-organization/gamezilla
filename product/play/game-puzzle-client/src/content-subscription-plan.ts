import { assert } from '@platform/assert-shared/singleton';
import { createBoundedCache } from '@platform/cache-shared/bounded-cache';
import type { SyncEngineQuerySubscriptionSpec } from '@platform/sync-engine-client/sync-engine-port';
import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { isBundledContent } from '@product/game-puzzle-shared/bundled-content';
import { CONTENT_PAGE_SIZE } from '@product/game-puzzle-shared/content-query-scope';
import type { PackDefinition } from '@product/game-puzzle-shared/content-types';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import type { ContentSubject } from '@product/puzzle-draft-client/content-places';
import type { ContentPages } from '@product/puzzle-draft-client/use-content-pages';
import { publishedContentQuestion } from '@product/puzzle-import-shared/puzzle-questions';

type Plan = SyncEngineQuerySubscriptionSpec[];
type Selection = {
  gameId: string;
  subject: ContentSubject;
  content: PuzzlePacksLibrary;
  play: AttemptLibrary;
  pages: ContentPages;
  dailyEditionIds?: readonly string[] | undefined;
};
type Attempt = AttemptLibrary['attempts'][number];

function batches(name: string, ids: readonly string[], key = 'ids'): Plan {
  const sorted = [...new Set(ids)].sort();
  const pageCount = Math.ceil(sorted.length / CONTENT_PAGE_SIZE);
  assert.nonNegativeInteger(
    pageCount,
    'subscription batch pageCount must be a non-negative integer'
  );
  const starts = Array.from(
    { length: pageCount },
    (_, page) => page * CONTENT_PAGE_SIZE
  );
  return starts.map((start) => ({
    name,
    params: { [key]: sorted.slice(start, start + CONTENT_PAGE_SIZE) },
  }));
}

function openedRootIds(view: ContentSubject, attempt: Attempt | undefined) {
  if (view.kind === 'edition')
    return [
      view.revisionId,
      ...(view.packRevisionId === null ? [] : [view.packRevisionId]),
    ];
  if (attempt === undefined) return [];
  return [
    ...(attempt.mode === 'ordinary' ? [attempt.source_id] : []),
    ...(attempt.pack_revision_id === null ? [] : [attempt.pack_revision_id]),
  ];
}

function selectedDefinitions(selection: Selection, rootIds: readonly string[]) {
  const { content, subject: view } = selection;
  const packIds: string[] = [];
  const definitions: string[] = [];
  for (const id of rootIds) {
    const pack = content.revisions.find((edition) => edition.id === id);
    if (pack?.kind !== 'pack') continue;
    packIds.push(id);
    definitions.push(pack.definition);
  }
  if (view.kind === 'builder') {
    const doc = content.documents.find((entry) => entry.id === view.documentId);
    if (doc?.kind === 'pack') {
      const draft = content.drafts.find(
        (entry) => entry.id === doc.working_draft_id
      );
      if (draft) definitions.push(draft.definition);
    }
  }
  return { packIds, definitions };
}

function selectedRootIds(selection: Selection): string[] {
  const view = selection.subject;
  const attempt =
    view.kind === 'attempt'
      ? selection.play.attempts.find((entry) => entry.id === view.attemptId)
      : undefined;
  return openedRootIds(view, attempt);
}

function sharedRequests(selection: Selection): Plan {
  const { gameId, pages } = selection;
  return [
    { name: 'puzzleContentPlatformPacks', params: { gameId } },
    ...pages.published
      .cursors()
      .map((cursor) => publishedContentQuestion(gameId, cursor)),
    ...pages.owned.afterIds().map((afterId) => ({
      name: 'puzzleContentOwned',
      params: { gameId, afterId },
    })),
    ...pages.attempts.cursors().map((cursor) => ({
      name: 'puzzleContentAttemptsOwned',
      params: { gameId, ...cursor },
    })),
  ];
}

function viewRequests(selection: Selection): Plan {
  const { gameId, subject: view, pages } = selection;
  switch (view.kind) {
    case 'library':
      return [];
    case 'builder':
      return [
        {
          name: 'puzzleContentOwned',
          params: { gameId, documentId: view.documentId },
        },
        ...pages.drafts.afterIds().map((afterId) => ({
          name: 'puzzleContentDraftCopies',
          params: { documentId: view.documentId, afterId },
        })),
      ];
    case 'attempt':
      return [
        {
          name: 'puzzleContentAttemptsOwned',
          params: { gameId, attemptId: view.attemptId },
        },
        ...pages.positions.afterIds().map((afterId) => ({
          name: 'puzzleContentPositionsOwned',
          params: { attemptId: view.attemptId, afterId },
        })),
      ];
    case 'edition':
      return [
        {
          name: 'puzzleContentAttemptsOwned',
          params: { gameId, sourceId: view.revisionId },
        },
      ];
  }
}

function editionRequests(rootIds: readonly string[], items: PackItems): Plan {
  return [
    ...batches('puzzleContentEditions', editionIdsOf(rootIds, items)),
    ...batches(
      'puzzleContentDocumentsById',
      items
        .filter((item) => item.revisionId === null)
        .map((item) => item.puzzleId)
    ),
  ];
}

function editionIdsOf(rootIds: readonly string[], items: PackItems): string[] {
  return [
    ...rootIds,
    ...items.flatMap((item) =>
      item.revisionId === null ? [] : [item.revisionId]
    ),
  ];
}

function rootBatchRequests(rootIds: readonly string[], items: PackItems): Plan {
  return [
    ...editionRequests(rootIds, items),
    ...batches(
      'puzzleContentCompletionsOwned',
      editionIdsOf(rootIds, items),
      'revisionIds'
    ),
  ];
}

function packItemsRequest(revisionId: string): Plan {
  return [{ name: 'puzzleContentPackItems', params: { revisionId } }];
}

function packRequests(gameId: string, revisionId: string): Plan {
  return [
    ...packItemsRequest(revisionId),
    {
      name: 'puzzleContentAttemptsOwned',
      params: { gameId, packRevisionId: revisionId, unfinishedOnly: true },
    },
  ];
}

type PackItems = readonly PackDefinition['items'][number][];

export function createPackDefinitionItemsCache(capacity = 256) {
  const cache = createBoundedCache<string, PackItems>(capacity);
  function items(definition: string): PackItems {
    const cached = cache.get(definition);
    if (cached) return cached;
    const decoded = decodePackDefinition(definition)?.items ?? [];
    cache.set(definition, decoded);
    return decoded;
  }
  return { items, clear: cache.clear };
}

function remember() {
  let last: { keys: readonly string[]; requests: Plan } | undefined;
  function read(keys: readonly string[], build: () => Plan) {
    const entry = last;
    if (
      entry?.keys.length === keys.length &&
      keys.every((key, index) => key === entry.keys[index])
    )
      return entry.requests;
    const requests = build();
    last = { keys, requests };
    return requests;
  }
  return {
    read,
    clear: () => {
      last = undefined;
    },
  };
}

type Items = ReturnType<typeof createPackDefinitionItemsCache>['items'];
type Reuse = ReturnType<typeof remember>['read'];

function subscribe(selection: Selection, items: Items, reuse: Reuse) {
  const rootIds = selectedRootIds(selection);
  const { packIds, definitions } = selectedDefinitions(selection, rootIds);
  const common = sharedRequests(selection);
  const view = viewRequests(selection);
  const daily = selection.dailyEditionIds ?? [];
  const key = JSON.stringify([rootIds, packIds, common, view, daily]);
  return reuse([key, ...definitions], () => [
    ...common,
    ...view,
    ...rootBatchRequests(rootIds, definitions.flatMap(items)),
    ...batches('puzzleContentEditions', daily),
    ...packIds.flatMap((id) => packRequests(selection.gameId, id)),
  ]);
}

const MAX_PRELOAD_EDITION_IDS = 80;

function preload({ content, gameId }: Selection, decode: Items, reuse: Reuse) {
  const loaded = new Set(content.revisions.map((edition) => edition.id));
  const packs: { id: string; items: PackItems }[] = [];
  const key = [gameId];
  let total = 0;
  let any = false;
  for (const pack of content.revisions) {
    if (pack.kind !== 'pack' || !isBundledContent(pack.id)) continue;
    any = true;
    const items = decode(pack.definition);
    if (
      items.length &&
      items.every(
        (item) => item.revisionId !== null && loaded.has(item.revisionId)
      )
    )
      continue;
    const count = new Set(editionIdsOf([pack.id], items)).size;
    if (total > 0 && total + count > MAX_PRELOAD_EDITION_IDS) break;
    total += count;
    packs.push({ id: pack.id, items });
    key.push(pack.id, pack.definition);
  }
  key.push(String(any));
  return reuse(key, () => {
    if (!any) return [];
    const requests: Plan = [
      { name: 'puzzleContentPackProgress', params: { gameId } },
    ];
    for (const pack of packs)
      requests.push(
        ...editionRequests([pack.id], pack.items),
        ...packItemsRequest(pack.id)
      );
    return requests;
  });
}

export function createContentPlanMemo() {
  const cache = createPackDefinitionItemsCache();
  const current = remember();
  const upcoming = remember();
  let latest:
    | {
        gameId: string;
        revisions: PuzzlePacksLibrary['revisions'];
        requests: Plan;
      }
    | undefined;
  function preloadRequests(selection: Selection) {
    const {
      gameId,
      content: { revisions },
    } = selection;
    if (latest?.revisions === revisions && latest.gameId === gameId)
      return latest.requests;
    const requests = preload(selection, cache.items, upcoming.read);
    latest = { gameId, revisions, requests };
    return requests;
  }
  return {
    subscription: (selection: Selection) =>
      subscribe(selection, cache.items, current.read),
    preload: preloadRequests,
    clear() {
      latest = undefined;
      current.clear();
      upcoming.clear();
      cache.clear();
    },
  };
}

export function contentSubscriptionPlan(selection: Selection) {
  return createContentPlanMemo().subscription(selection);
}

export function contentPreloadPlan(selection: Selection) {
  return createContentPlanMemo().preload(selection);
}
