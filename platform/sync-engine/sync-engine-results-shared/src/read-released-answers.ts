import type {
  QueryRequestItem,
  QueryResponse,
} from '@platform/sync-engine-shared/v2';
import {
  decodeReleasedAnswersIndex,
  decodeReleasedTables,
  RELEASED_ANSWERS_INDEX,
  type ReleasedAnswersIndex,
  releasedAnswerFile,
} from './released-answer-files';
import {
  noReleasedAnswer,
  type ReleasedAnswers,
  releasedQuestionKey,
  releasedResponse,
} from './released-answers';

type ReleasedAnswerFilesOptions = {
  readonly url: string;
  readonly queryNames: ReadonlySet<string>;
  readonly fetch: (url: string) => Promise<Response>;
};

export function createReleasedAnswerFiles(
  options: ReleasedAnswerFilesOptions
): ReleasedAnswers {
  let index: Promise<ReleasedAnswersIndex> | undefined;

  const read = async (file: string): Promise<string> => {
    const response = await options.fetch(`${options.url}/${file}`);
    if (!response.ok)
      throw new Error(`released answer ${file}: status ${response.status}`);
    return response.text();
  };

  const readIndex = (): Promise<ReleasedAnswersIndex> =>
    (index ??= read(RELEASED_ANSWERS_INDEX)
      .then(decodeReleasedAnswersIndex)
      .catch((error: unknown) => {
        index = undefined;
        throw error;
      }));

  const answer = async (request: QueryRequestItem): Promise<QueryResponse> => {
    const hash = (await readIndex()).get(releasedQuestionKey(request));
    if (hash === undefined) throw noReleasedAnswer(request);
    if (request.lastHash === hash) return { status: 'not_modified' };
    const tables = decodeReleasedTables(await read(releasedAnswerFile(hash)));
    return releasedResponse(request, { hash, tables });
  };

  return {
    covers: (queryName) => options.queryNames.has(queryName),
    has: async (request) =>
      (await readIndex()).has(releasedQuestionKey(request)),
    async answer(request) {
      try {
        return await answer(request);
      } catch {
        index = undefined;
        return answer(request);
      }
    },
  };
}
