import { createPublicAnswers } from '@platform/sync-engine-results-shared/ask-public-answers';
import { createReleasedAnswerFiles } from '@platform/sync-engine-results-shared/read-released-answers';
import { RELEASE_ANSWERS_DIRECTORY } from '@platform/sync-engine-results-shared/released-answer-files';
import {
  firstReleasedAnswer,
  type ReleasedAnswers,
  type ReleasedQuestion,
} from '@platform/sync-engine-results-shared/released-answers';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { releaseFilesUrl } from '@product/app-root-client/release-files-url';
import {
  COMMUNITY_PUZZLE_QUESTIONS,
  PUBLIC_QUESTIONS,
  SETTINGS_QUESTION,
} from '@product/app-shell-shared/public-questions';
import { loadBuiltInPacks } from '@product/game-plugins-shared/load-built-in-packs';
import { createBuiltInAnswers } from '@product/puzzle-import-shared/built-in-answers';

export type ReleaseSite = Pick<ClientEnv, 'origin' | 'server' | 'serverUrl'>;

export function releasedAnswerSources(
  site: ReleaseSite,
  queryNames: ReadonlySet<string>
): ReleasedAnswers {
  const read = (url: string) => site.server(url);
  const askedLive = (questions: readonly ReleasedQuestion[]) =>
    createPublicAnswers({ serverUrl: site.serverUrl, questions, fetch: read });
  const files = releaseFilesUrl(site.serverUrl, site.origin());
  if (files === null) return askedLive(PUBLIC_QUESTIONS);
  const packs = createBuiltInAnswers(loadBuiltInPacks);
  const elsewhere = [packs, askedLive(COMMUNITY_PUZZLE_QUESTIONS)];
  return firstReleasedAnswer([
    ...elsewhere,
    createReleasedAnswerFiles({
      url: `${files}/${RELEASE_ANSWERS_DIRECTORY}`,
      queryNames: new Set(
        [...queryNames].filter(
          (name) => !elsewhere.some((source) => source.covers(name))
        )
      ),
      fetch: read,
    }),
    askedLive([SETTINGS_QUESTION]),
  ]);
}
