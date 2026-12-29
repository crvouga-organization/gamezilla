import {
  noReleasedAnswer,
  type ReleasedAnswers,
  type ReleasedQuestion,
  releasedResponse,
} from '@platform/sync-engine-results-shared/released-answers';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import {
  DEFAULT_QUERY_LIMIT,
  type QueryDef,
  type QueryTables,
} from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  builtInEditions,
  bundledGameId,
} from '@product/game-puzzle-shared/bundled-content';
import { compareCodeUnit } from '@product/game-puzzle-shared/code-unit-compare';
import {
  puzzleContentEditions,
  puzzleContentPackItems,
} from '@product/game-puzzle-shared/content-detail-queries';
import { puzzleContentBuiltInPacks } from '@product/game-puzzle-shared/content-queries';
import type {
  ContentDocument,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import { builtInPackItems } from './built-in-pack-items';

export type BuiltInPacks = {
  readonly rulesVersion: number;
  readonly packs: readonly BundledPuzzlePack[];
};

export type LoadBuiltInPacks = (
  gameId: string
) => Promise<BuiltInPacks | undefined>;

type Edition = {
  readonly document: ContentDocument;
  readonly revision: ContentRevision;
};

type BuiltInGame = {
  readonly editions: ReadonlyMap<string, Edition>;
  readonly packs: readonly Edition[];
};

type OpenGame = (gameId: string) => Promise<BuiltInGame>;

function builtInGame(
  gameId: string,
  built: BuiltInPacks | undefined
): BuiltInGame {
  if (built === undefined) return { editions: new Map(), packs: [] };
  const { documents, revisions: all } = builtInEditions(
    gameId,
    built,
    built.packs
  );
  const revisions = new Map(all.map((revision) => [revision.id, revision]));
  const editions = documents.flatMap((document) => {
    const revision = revisions.get(document.published_revision_id ?? '');
    return revision === undefined ? [] : [{ document, revision }];
  });
  return {
    editions: new Map(
      editions.map((edition) => [edition.revision.id, edition])
    ),
    packs: editions.filter(({ document }) => document.kind === 'pack'),
  };
}

function writtenAt({ document }: Edition) {
  return {
    created_at: document.published_at,
    updated_at: document.published_at,
    deleted_at: null,
  };
}

function publicationRow(edition: Edition) {
  const { working_draft_id: _draft, ...publication } = edition.document;
  return { ...publication, ...writtenAt(edition), synthetic_at: null };
}

function revisionRow(edition: Edition) {
  return { ...edition.revision, ...writtenAt(edition) };
}

function byId<Row extends { readonly id: string }>(
  rows: readonly Row[]
): readonly Row[] {
  return rows.toSorted((a, b) => compareCodeUnit(a.id, b.id));
}

async function editionOf(
  open: OpenGame,
  revisionId: string
): Promise<Edition | undefined> {
  const gameId = bundledGameId(revisionId);
  if (gameId === null) return undefined;
  return (await open(gameId)).editions.get(revisionId);
}

type FindTables = (
  open: OpenGame,
  params: unknown
) => Promise<QueryTables | undefined>;

function answersTo<P>(
  query: QueryDef<P>,
  find: (open: OpenGame, params: P) => Promise<QueryTables | undefined>
): readonly [string, FindTables] {
  const { params: schema, limit = DEFAULT_QUERY_LIMIT } = query;
  return [
    query.name,
    async (open, params) => {
      if (schema === undefined) return undefined;
      const asked = await parseStandardSchema(schema, params);
      if (!asked.ok) return undefined;
      const found = await find(open, asked.value);
      return found && applyHardLimit(found, limit);
    },
  ];
}

const ANSWERS: ReadonlyMap<string, FindTables> = new Map([
  answersTo(puzzleContentBuiltInPacks, async (open, { gameId }) => {
    const { packs } = await open(gameId);
    return {
      puzzle_content_publications: packs.map(publicationRow),
      puzzle_content_revisions: byId(packs.map(revisionRow)),
    };
  }),
  answersTo(puzzleContentEditions, async (open, { ids }) => {
    const found = await Promise.all(
      [...new Set(ids)].map((id) => editionOf(open, id))
    );
    const editions = found.filter((edition) => edition !== undefined);
    if (editions.length < found.length) return undefined;
    return {
      puzzle_content_revisions: byId(editions.map(revisionRow)),
      puzzle_content_publications: byId(editions.map(publicationRow)),
    };
  }),
  answersTo(puzzleContentPackItems, async (open, { revisionId }) => {
    const pack = await editionOf(open, revisionId);
    if (pack === undefined) return undefined;
    return {
      puzzle_content_pack_items: builtInPackItems(pack.revision).map(
        (item) => ({ ...item, ...writtenAt(pack) })
      ),
    };
  }),
]);

export const BUILT_IN_QUERY_NAMES: readonly string[] = [...ANSWERS.keys()];

export function createBuiltInAnswers(load: LoadBuiltInPacks): ReleasedAnswers {
  const opened = new Map<string, Promise<BuiltInGame>>();
  const open: OpenGame = (gameId) => {
    const known = opened.get(gameId);
    if (known !== undefined) return known;
    const opening = load(gameId)
      .then((built) => builtInGame(gameId, built))
      .catch((error: unknown) => {
        opened.delete(gameId);
        throw error;
      });
    opened.set(gameId, opening);
    return opening;
  };
  const find = async ({
    name,
    params,
  }: ReleasedQuestion): Promise<QueryTables | undefined> =>
    ANSWERS.get(name)?.(open, params);
  return {
    covers: (queryName) => ANSWERS.has(queryName),
    has: async (request) => (await find(request)) !== undefined,
    async answer(request) {
      const tables = await find(request);
      if (tables === undefined) throw noReleasedAnswer(request);
      const hash = hashQueryTables(tables);
      return releasedResponse(request, { hash, tables });
    },
  };
}
