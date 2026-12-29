import { PUBLIC_ANSWERS_PATH } from './public-answers-path';
import { isAnswerHash, isQueryTables } from './released-answer-files';
import {
  type ReleasedQuestion,
  type ReleasedTables,
  releasedQuestionKey,
} from './released-answers';

const QUESTION = 'ask';

export type PublicQuestions = ReadonlyMap<string, ReleasedQuestion>;

export function publicQuestions(
  questions: readonly ReleasedQuestion[]
): PublicQuestions {
  return new Map(
    questions.map((question) => [releasedQuestionKey(question), question])
  );
}

export function publicAnswerPath(question: ReleasedQuestion): string {
  const asked = new URLSearchParams({
    [QUESTION]: releasedQuestionKey(question),
  });
  return `${PUBLIC_ANSWERS_PATH}?${asked.toString()}`;
}

export function askedPublicQuestion(
  questions: PublicQuestions,
  url: string
): ReleasedQuestion | undefined {
  return questions.get(new URL(url).searchParams.get(QUESTION) ?? '');
}

export function decodePublicAnswer(text: string): ReleasedTables {
  const value: unknown = JSON.parse(text);
  if (typeof value === 'object' && value !== null) {
    const hash: unknown = Reflect.get(value, 'hash');
    const tables: unknown = Reflect.get(value, 'tables');
    if (isAnswerHash(hash) && isQueryTables(tables)) return { hash, tables };
  }
  throw new Error('a public answer holds no tables');
}
