import type { SqlClient } from '@platform/sql-client-shared/interface';
import { createPublicAnswers } from '@platform/sync-engine-results-shared/ask-public-answers';
import {
  firstReleasedAnswer,
  noReleasedAnswer,
  type ReleasedAnswers,
  type ReleasedQuestion,
  type ReleasedTables,
  releasedQuestionKey,
  releasedResponse,
} from '@platform/sync-engine-results-shared/released-answers';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import type { ClientEnv } from '@product/app-env-client/client-env';
import type { HarnessComposition } from './composition';
import type { ProductHarness } from './harness';

export type HarnessRelease = {
  readonly questions: readonly ReleasedQuestion[];
  readonly publicQuestions?: readonly ReleasedQuestion[];
  readonly packs?: ReleasedAnswers;
};

type ReleaseSource = {
  readonly db: Pick<SqlClient, 'query'>;
  readonly now: () => number;
};

function heldAnswers(
  answers: ReadonlyMap<string, ReleasedTables>,
  questions: readonly ReleasedQuestion[]
): ReleasedAnswers {
  const names = new Set(questions.map(({ name }) => name));
  return {
    covers: (queryName) => names.has(queryName),
    has: (request) =>
      Promise.resolve(answers.has(releasedQuestionKey(request))),
    answer: (request) => {
      const released = answers.get(releasedQuestionKey(request));
      return released === undefined
        ? Promise.reject(noReleasedAnswer(request))
        : Promise.resolve(releasedResponse(request, released));
    },
  };
}

export async function takeRelease(
  { app, release }: Pick<HarnessComposition, 'app' | 'release'>,
  { db, now }: ReleaseSource
): Promise<ReleasedAnswers | undefined> {
  if (release === undefined) return undefined;
  const questions = release.questions.filter(({ name }) => name in app.queries);
  const answers = new Map<string, ReleasedTables>();
  for (const question of questions)
    answers.set(
      releasedQuestionKey(question),
      await answerForEveryone(
        { db, registry: app.queries, now: () => new Date(now()) },
        question
      )
    );
  const held = heldAnswers(answers, questions);
  return release.packs === undefined
    ? held
    : firstReleasedAnswer([release.packs, held]);
}

export function answersForAnyone(
  { release }: Pick<HarnessComposition, 'release'>,
  released: ReleasedAnswers | undefined,
  { server, serverUrl }: Pick<ClientEnv, 'server' | 'serverUrl'>
): ReleasedAnswers | undefined {
  if (release?.publicQuestions === undefined || released === undefined)
    return released;
  return firstReleasedAnswer([
    released,
    createPublicAnswers({
      serverUrl,
      questions: release.publicQuestions,
      fetch: (url) => server(url),
    }),
  ]);
}

const FIRST_RELEASES = new WeakMap<
  HarnessComposition,
  Promise<ReleasedAnswers | undefined>
>();

export function firstRelease(
  composition: HarnessComposition,
  source: ReleaseSource
): Promise<ReleasedAnswers | undefined> {
  const known = FIRST_RELEASES.get(composition);
  if (known !== undefined) return known;
  const taken = takeRelease(composition, source);
  FIRST_RELEASES.set(composition, taken);
  return taken;
}

export async function makeNewRelease({
  harness,
}: ProductHarness): Promise<void> {
  harness.setRelease(
    await takeRelease(harness.composition, {
      db: harness.serverSql.sqlClient,
      now: harness.clock.now,
    })
  );
}
