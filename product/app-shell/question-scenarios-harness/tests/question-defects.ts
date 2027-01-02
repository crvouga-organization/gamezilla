import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type { DefectSearch } from '@platform/exploratory-testing-shared/find-defect';
import { DEFECT_SEARCH } from '@platform/exploratory-testing-shared/find-defect';
import sql from '@platform/sql-shared/sql';
import type {
  QueryContract,
  QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type { Scope } from '@product/command-scenarios-harness/simulation';
import type { Parts } from '@product/product-server-harness/stage';
import { PRODUCTION_PARTS } from '@product/product-server-harness/stage';
import { withTampering } from '@product/product-server-harness/tampered-connection';
import { questionsTarget } from '../src/question-target';

export const QUICK_SEARCH: DefectSearch = {
  ...DEFECT_SEARCH,
  scenariosPerBatch: 10,
  minimizingReplays: 10,
};

type Planted = Pick<KnownDefect, 'name' | 'breaks'> & {
  readonly parts: Parts;
  readonly among: readonly string[];
};

export function planted({ name, breaks, parts, among }: Planted): KnownDefect {
  const scope: Scope = { actions: among, invariants: [breaks], maxSteps: 6 };
  return {
    name,
    breaks,
    faulty: questionsTarget({ ...scope, parts }),
    correct: questionsTarget(scope),
  };
}

const { app } = PRODUCTION_PARTS;

function rowsQuestion(name: string): QueryDef {
  const question: QueryContract = present(app.queries[name], name);
  assert.ok(!isResultQuery(question), `${name} returns rows`);
  return question;
}

function withQuestion(
  name: string,
  change: (question: QueryDef) => Partial<QueryDef>
): Parts {
  const question = rowsQuestion(name);
  return {
    ...PRODUCTION_PARTS,
    app: {
      ...app,
      queries: { ...app.queries, [name]: { ...question, ...change(question) } },
    },
  };
}

const orRefused = async (permission: Promise<boolean>): Promise<boolean> => {
  try {
    return await permission;
  } catch {
    return false;
  }
};

function refusingWhatFails(question: QueryContract): QueryContract {
  if (isResultQuery(question)) return question;
  const { authorize } = question;
  return authorize === undefined
    ? question
    : {
        ...question,
        authorize: (ctx, params) => orRefused(authorize(ctx, params)),
      };
}

const TAKES_TROUBLE_FOR_A_REFUSAL: Parts = {
  ...PRODUCTION_PARTS,
  app: {
    ...app,
    queries: Object.fromEntries(
      Object.entries(app.queries).map(([name, question]) => [
        name,
        refusingWhatFails(question),
      ])
    ),
  },
};

const NOBODY_HEARS_OF_SPACES: Parts = {
  ...PRODUCTION_PARTS,
  app: {
    ...app,
    topicMap: {
      ...app.topicMap,
      spaces: {
        ...present(app.topicMap['spaces'], 'who hears of spaces'),
        topics: () => [],
      },
    },
  },
};

export const QUESTION_DEFECTS: readonly KnownDefect[] = [
  planted({
    name: 'a column that the database does not have',
    breaks: 'questions.are-answered',
    parts: withTampering({
      on: 'FROM notifications',
      fails: 'column "sourceid" does not exist',
    }),
    among: ['opensApp', 'asks'],
  }),
  planted({
    name: 'keeping the sign-ins of a deleted account',
    breaks: 'questions.end-with-the-account',
    parts: withTampering(
      {
        on: 'DELETE FROM idp_',
        instead: <T>() => sql<T>`SELECT 1 AS kept`,
      },
      {
        on: 'UPDATE auth_users SET updated_at = ?, deleted_at = ?',
        instead: <T>() => sql<T>`SELECT id FROM auth_users WHERE 1 = 0`,
      }
    ),
    among: ['confirmAccountDeletion', 'signsInAgain', 'opensApp', 'asks'],
  }),
  planted({
    name: 'counting the changes of a person without ever counting up',
    breaks: 'questions.answers-are-current',
    parts: withTampering({
      on: 'INSERT INTO sync_engine_topic_seq',
      then: () =>
        sql`UPDATE sync_engine_topic_seq SET n = ${1} WHERE id LIKE ${'%#%'}`,
    }),
    among: ['opensApp', 'patchAvatar', 'claimUsername'],
  }),
  planted({
    name: 'marking what somebody looks at as seen',
    breaks: 'questions.asking-changes-nothing',
    parts: withTampering({
      on: 'FROM notifications',
      then: () => sql`UPDATE spaces SET title = ${'seen'}`,
    }),
    among: ['opensApp', 'asks'],
  }),
  planted({
    name: 'looking at one more table as soon as there is something to show',
    breaks: 'questions.name-what-they-read',
    parts: withQuestion('mySpaces', ({ run }) => ({
      run: async (ctx, params) => {
        const answer = await run(ctx, params);
        const isEmpty = Object.values(answer).every(
          (rows) => rows.length === 0
        );
        if (!isEmpty) await ctx.db.query(sql`SELECT id FROM notifications`);
        return answer;
      },
    })),
    among: ['opensApp', 'asks'],
  }),
  planted({
    name: 'telling nobody that a space has changed',
    breaks: 'questions.changes-are-announced',
    parts: NOBODY_HEARS_OF_SPACES,
    among: ['opensApp', 'renameSpace', 'startSpace'],
  }),
];

/**
 * A read that fails together with others is asked again on its own, so only a
 * permission read that travels alone can fail. That takes access rules in
 * force and trouble at one exact statement, which a sweep tries one by one.
 */
export const REFUSAL_DEFECTS: readonly KnownDefect[] = [
  planted({
    name: 'taking a permission that cannot be checked for a refusal',
    breaks: 'questions.answers-are-current',
    parts: TAKES_TROUBLE_FOR_A_REFUSAL,
    among: ['publishAccessRules', 'asks', 'nextQuestionTakesTooLong'],
  }),
];
