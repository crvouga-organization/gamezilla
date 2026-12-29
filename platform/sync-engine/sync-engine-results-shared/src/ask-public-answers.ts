import {
  decodePublicAnswer,
  publicAnswerPath,
  publicQuestions,
} from './public-answers';
import {
  type ReleasedAnswers,
  type ReleasedQuestion,
  releasedQuestionKey,
  releasedResponse,
} from './released-answers';

type PublicAnswersOptions = {
  readonly serverUrl: string;
  readonly questions: readonly ReleasedQuestion[];
  readonly fetch: (url: string) => Promise<Response>;
};

export function createPublicAnswers(
  options: PublicAnswersOptions
): ReleasedAnswers {
  const questions = publicQuestions(options.questions);
  const queryNames = new Set(options.questions.map(({ name }) => name));
  const server = options.serverUrl.replace(/\/+$/u, '');
  return {
    covers: (queryName) => queryNames.has(queryName),
    has: async (request) => questions.has(releasedQuestionKey(request)),
    async answer(request) {
      const response = await options.fetch(
        `${server}${publicAnswerPath(request)}`
      );
      if (!response.ok)
        throw new Error(
          `public answer to ${request.name}: status ${response.status}`
        );
      return releasedResponse(
        request,
        decodePublicAnswer(await response.text())
      );
    },
  };
}
