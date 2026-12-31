import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import type { QueryTables } from '@platform/sync-engine-shared/queries-types';
import type {
  QueryRequestItem,
  QueryResponse,
} from '@platform/sync-engine-shared/v2';

export type ReleasedAnswers = {
  readonly covers: (queryName: string) => boolean;
  readonly has: (request: QueryRequestItem) => Promise<boolean>;
  readonly answer: (request: QueryRequestItem) => Promise<QueryResponse>;
};

export type ReleasedQuestion = Pick<QueryRequestItem, 'name' | 'params'>;

export type ReleasedTables = {
  readonly hash: string;
  readonly tables: QueryTables;
};

const BEFORE_ANY_SERVER_ANSWER = '0';

export function releasedQuestionKey(question: ReleasedQuestion): string {
  return canonicalJson([question.name, question.params]);
}

export function releasedResponse(
  request: QueryRequestItem,
  released: ReleasedTables
): QueryResponse {
  if (request.lastHash === released.hash) return { status: 'not_modified' };
  return {
    status: 'ok',
    checkpoint: BEFORE_ANY_SERVER_ANSWER,
    hash: released.hash,
    tables: released.tables,
  };
}

export function noReleasedAnswer(question: ReleasedQuestion): Error {
  return new Error(`no released answer to ${releasedQuestionKey(question)}`);
}

export function firstReleasedAnswer(
  sources: readonly ReleasedAnswers[]
): ReleasedAnswers {
  const sourceOf = async (
    request: QueryRequestItem
  ): Promise<ReleasedAnswers | undefined> => {
    for (const source of sources)
      if (source.covers(request.name) && (await source.has(request)))
        return source;
    return undefined;
  };
  return {
    covers: (queryName) => sources.some((source) => source.covers(queryName)),
    has: async (request) => (await sourceOf(request)) !== undefined,
    async answer(request) {
      const source = await sourceOf(request);
      if (source === undefined) throw noReleasedAnswer(request);
      return source.answer(request);
    },
  };
}

export function releasedAnswersOnceLoaded(
  queryNames: ReadonlySet<string>,
  load: () => Promise<ReleasedAnswers>
): ReleasedAnswers {
  let loading: Promise<ReleasedAnswers> | undefined;
  const loaded = (): Promise<ReleasedAnswers> =>
    (loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));
  return {
    covers: (queryName) => queryNames.has(queryName),
    has: async (request) => (await loaded()).has(request),
    answer: async (request) => (await loaded()).answer(request),
  };
}
