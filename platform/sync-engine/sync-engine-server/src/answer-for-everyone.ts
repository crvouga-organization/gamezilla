import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  type ReleasedQuestion,
  type ReleasedTables,
  releasedQuestionKey,
} from '@platform/sync-engine-results-shared/released-answers';
import { applyHardLimit } from '@platform/sync-engine-shared/apply-hard-limit';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import type {
  QueryCtx,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import {
  DEFAULT_QUERY_LIMIT,
  isResultQuery,
} from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { snapshotEnforcedCtx } from './snapshot-topic-seq';

type AnswerForEveryoneDeps = {
  readonly db: Pick<SqlClient, 'query'>;
  readonly registry: QueryRegistry;
  readonly now: () => Date;
};

function askedByNobody(now: () => Date): QueryCtx['env'] {
  const personal = (): never => {
    throw new Error('an answer for everyone cannot depend on who asks');
  };
  return {
    get actorId() {
      return personal();
    },
    get deviceId() {
      return personal();
    },
    accountId: null,
    isAnon: true,
    now,
  };
}

export async function answerForEveryone(
  deps: AnswerForEveryoneDeps,
  question: ReleasedQuestion
): Promise<ReleasedTables> {
  const key = releasedQuestionKey(question);
  const def = deps.registry[question.name];
  assert.ok(
    def !== undefined && !isResultQuery(def) && def.params !== undefined,
    `${key}: only a list of rows can be answered for everyone`
  );
  const params = await parseStandardSchema(def.params, question.params);
  assert.ok(params.ok, `${key}: the question is not valid`);
  const limit = def.limit ?? DEFAULT_QUERY_LIMIT;
  const { ctx } = snapshotEnforcedCtx(
    deps.db,
    askedByNobody(deps.now),
    limit,
    undefined
  );
  const tables = applyHardLimit(await def.run(ctx, params.value), limit);
  return { hash: hashQueryTables(tables), tables };
}
