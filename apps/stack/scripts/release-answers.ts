import { wallClock } from '@platform/clock-shared/wall';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { createPgPool } from '@platform/sql-client-postgres-server/connect';
import { connectPostgresProbe } from '@platform/sql-client-postgres-server/ping';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  encodeReleasedAnswersIndex,
  encodeReleasedTables,
  RELEASE_ANSWERS_DIRECTORY,
  RELEASED_ANSWERS_INDEX,
  releasedAnswerFile,
} from '@platform/sync-engine-results-shared/released-answer-files';
import { releasedQuestionKey } from '@platform/sync-engine-results-shared/released-answers';
import { answerForEveryone } from '@platform/sync-engine-server/answer-for-everyone';
import type { QueryTables } from '@platform/sync-engine-shared/queries-types';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { RELEASED_QUESTIONS } from '@product/app-shell-shared/released-questions';
import { appPostgresDbScope } from '@product/infra-storage-shared/scope';
import {
  installReleaseFiles,
  type ReleaseFile,
  textFile,
} from './release-files';

const CONNECTIONS = 3;
const CONNECT_TIMEOUT_MS = 10_000;
const QUERY_TIMEOUT_MS = 15_000;

function holdsRows(tables: QueryTables): boolean {
  return Object.values(tables).some((rows) => rows.length > 0);
}

export async function answersToRelease(
  db: Pick<SqlClient, 'query'>,
  now: () => Date
): Promise<readonly ReleaseFile[]> {
  const answers = await Promise.all(
    RELEASED_QUESTIONS.map(async (question) => ({
      name: question.name,
      key: releasedQuestionKey(question),
      ...(await answerForEveryone(
        { db, registry: APP_QUERIES, now },
        question
      )),
    }))
  );
  const kindsWithRows = new Set(
    answers.filter(({ tables }) => holdsRows(tables)).map(({ name }) => name)
  );
  const known = answers.filter(({ name }) => kindsWithRows.has(name));
  const files = new Map(
    known.map(({ hash, tables }) => [hash, encodeReleasedTables(tables)])
  );
  return [
    ...[...files].map(([hash, text]) =>
      textFile(releasedAnswerFile(hash), text)
    ),
    textFile(
      RELEASED_ANSWERS_INDEX,
      encodeReleasedAnswersIndex(
        new Map(known.map(({ key, hash }) => [key, hash]))
      )
    ),
  ];
}

export function answersFromDatabase(
  connectionString: string
): Promise<readonly ReleaseFile[]> {
  return connectPostgresProbe(async () => {
    const { pool, sqlClient } = createPgPool({
      connectionString,
      dbScope: appPostgresDbScope(),
      max: CONNECTIONS,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      query_timeout: QUERY_TIMEOUT_MS,
    });
    try {
      return await answersToRelease(sqlClient, () => new Date(wallClock.now()));
    } finally {
      await pool.end();
    }
  }, wallTimers);
}

export function installReleaseAnswers(
  answers: readonly ReleaseFile[],
  dist: string
) {
  return installReleaseFiles(dist, RELEASE_ANSWERS_DIRECTORY, answers);
}
