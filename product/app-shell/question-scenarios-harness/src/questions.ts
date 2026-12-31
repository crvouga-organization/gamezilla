import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { resolveQueryStubParams } from '@platform/sync-engine-shared/define-query';
import type {
  ObservableQuery,
  QueryContract,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { emptyObjectSchema } from '@platform/sync-engine-shared/standard-schema';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { APP } from '@product/app-shell-shared/app-subs';
import type { Manner } from '@product/product-server-harness/arguments';
import {
  assertHintsAreUsed,
  recipeFor,
} from '@product/product-server-harness/arguments';
import { QUESTION_HINTS } from '@product/product-server-harness/question-hints';
import { ONLINE_SPACE_HOSTS_LIMIT } from '@product/spaces-shared/open-space-sessions-query';
import * as z from 'zod';
import { tablesReadBy } from './reads';

export type Question = {
  readonly name: string;
  readonly takesArguments: boolean;
  readonly schema: unknown;
  readonly isComputed: boolean;
  readonly hearsOfNewRows: boolean;
  readonly looksAt: readonly string[];
  readonly alwaysAskedBy: (actorId: string) => unknown;
  readonly isValid: (params: unknown) => boolean;
};

const ALWAYS_OPEN: ReadonlySet<string> = new Set(APP.sessionQueries);

const isZod = (schema: unknown): boolean =>
  typeof schema === 'object' && schema !== null && '_zod' in schema;

const DESCRIBED: ReadonlyMap<string, z.ZodType> = new Map([
  [
    'onlineSpaceHosts',
    z.strictObject({
      spaceIds: z.array(z.string().min(1)).min(1).max(ONLINE_SPACE_HOSTS_LIMIT),
    }),
  ],
]);

function describedSchema(name: string, example: unknown): z.ZodType {
  const described = present(
    DESCRIBED.get(name),
    `what ${name} takes, in DESCRIBED: nothing can be read from its own check`
  );
  assert.ok(
    described.safeParse(example).success,
    `DESCRIBED knows every argument of ${name}`
  );
  return described;
}

function readableSchema(
  { name, params: schema }: QueryContract,
  example: unknown
): unknown {
  if (schema === undefined || schema === emptyObjectSchema) return null;
  return isZod(schema) ? schema : describedSchema(name, example);
}

async function questionFrom(
  name: string,
  query: QueryContract
): Promise<Question> {
  const example = await resolveQueryStubParams(query);
  assert.ok(
    typeof example === 'object' && example !== null,
    `${name} takes named arguments`
  );
  const schema = readableSchema(query, example);
  return {
    name,
    schema,
    takesArguments: schema !== null,
    isComputed: isResultQuery(query),
    hearsOfNewRows: query.entryChannel !== false,
    looksAt: await tablesReadBy(query),
    alwaysAskedBy: (actorId) => {
      if (ALWAYS_OPEN.has(name)) return {};
      return isResultQuery(query) ? query.prewarm?.({ actorId }) : null;
    },
    isValid: (params) => {
      const outcome = query.params?.['~standard'].validate(params);
      assert.ok(!(outcome instanceof Promise), 'arguments are checked at once');
      return outcome === undefined || outcome.issues === undefined;
    },
  };
}

const listed = await Promise.all(
  Object.entries(APP.queries)
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([name, query]) => questionFrom(name, query))
);

export const QUESTIONS: ReadonlyMap<string, Question> = new Map(
  listed.map((question) => [question.name, question])
);

assertHintsAreUsed(
  QUESTION_HINTS,
  listed.filter(({ takesArguments }) => takesArguments)
);

export const questionNamed = (name: string): Question =>
  present(QUESTIONS.get(name), `a registered question named ${name}`);

export function computedQuestion(name: string): ObservableQuery {
  const query = present(APP.queries[name], `a question named ${name}`);
  assert.ok(isResultQuery(query), `${name} has a computed answer`);
  return query;
}

export function recipeOf(
  { name, schema, takesArguments }: Question,
  rng: Rng,
  manner: Manner = 'usual'
): JsonValue {
  return takesArguments ? recipeFor({ name, schema }, rng, manner) : {};
}

export type Asked = { readonly question: string; readonly params: JsonValue };

export const keyOf = ({ question, params }: Asked): string =>
  `${question} ${JSON.stringify(params)}`;

export function standingQuestionsOf(actorId: string): readonly Asked[] {
  return listed.flatMap(({ name, alwaysAskedBy: paramsFor }) => {
    const params = paramsFor(actorId) ?? null;
    return params === null
      ? []
      : [{ question: name, params: assertJsonValue(params) }];
  });
}
