import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Hint } from './argument-hints';
import { ARGUMENT_HINTS, isRarelyGiven } from './argument-hints';
import type { Command, Fields } from './commands';
import { COMMANDS, definitionOf, fieldsOf } from './commands';
import { QUESTION_HINTS } from './question-hints';
import { ODD_ID_KINDS, TEXT_KINDS, TYPED_TEXT_KINDS, token } from './recipes';

export function between(rng: Rng, least: number, most: number): number {
  return least + Math.floor(rng.next() * (most - least + 1));
}

export function mostlyEarly(rng: Rng, last: number): number {
  assert.positiveInteger(last, 'something can be reached');
  return Math.floor((last + 1) ** rng.next());
}

export function oneOf<T>(rng: Rng, choices: readonly T[]): T {
  const boxed = choices.map((choice) => ({ choice }));
  return present(boxed[between(rng, 0, boxed.length - 1)], 'a choice').choice;
}

export type Weighted<T> = readonly [weight: number, make: () => T];

export function weighted<T>(rng: Rng, choices: readonly Weighted<T>[]): T {
  const total = choices.reduce((sum, [weight]) => sum + weight, 0);
  const drawn = rng.next() * total;
  const chosen = choices.reduce<{
    readonly passed: number;
    readonly make: (() => T) | null;
  }>(
    ({ passed, make }, [weight, next]) => ({
      passed: passed + weight,
      make: make ?? (drawn < passed + weight ? next : null),
    }),
    { passed: 0, make: null }
  );
  return present(chosen.make, 'a weighted choice')();
}

const nearly = (rng: Rng): number =>
  weighted(rng, [
    [70, () => 0],
    [14, () => 1],
    [10, () => between(rng, 2, 3)],
    [6, () => between(rng, 4, 12)],
  ]);

type Argument = {
  readonly path: string;
  readonly schema: unknown;
  readonly place: (value: JsonValue) => void;
};
export type Manner = 'usual' | 'odd';
type Drawing = Argument & {
  readonly fields: Fields;
  readonly rng: Rng;
  readonly manner: Manner;
};
type Source = Pick<Drawing, 'rng' | 'manner'>;
type Draw = (drawing: Drawing) => readonly Argument[];

const MOST_ARGUMENTS = 1_000;
const LONGEST_FREE_TEXT = 3_000;
const SHORT_TEXT = 40;
const LARGEST_COLUMN_NUMBER = 2_147_483_647;
const USUAL_NUMBERS = 20;
const EMPTY_TEXTS: ReadonlySet<number> = new Set([7]);

type Limits = {
  readonly least: number | null;
  readonly most: number | null;
  readonly isWhole: boolean;
  readonly pattern: RegExp | null;
  readonly format: string | null;
};

function listOf(value: unknown): readonly unknown[] {
  assert.ok(Array.isArray(value), 'a schema definition lists its parts');
  return value;
}

function limitIn(check: Fields): number | null {
  const limit = check['minimum'] ?? check['maximum'] ?? check['value'];
  if (typeof limit !== 'number') return null;
  if (check['inclusive'] !== false) return limit;
  if (check['check'] === 'less_than') return Math.ceil(limit) - 1;
  if (check['check'] === 'greater_than') return Math.floor(limit) + 1;
  return limit;
}

function limitsOf(fields: Fields): Limits {
  const checks = [
    fields,
    ...listOf(fields['checks'] ?? []).map(
      (check) => definitionOf(check).fields
    ),
  ];
  const limit = (...kinds: readonly string[]): number | null =>
    checks
      .filter((check) => kinds.includes(String(check['check'])))
      .map(limitIn)
      .at(-1) ?? null;
  const pattern = checks.map((check) => check['pattern']).at(-1);
  const format = checks.map((check) => check['format']).find(Boolean);
  return {
    least: limit('min_length', 'greater_than'),
    most: limit('max_length', 'less_than'),
    isWhole: checks.some((check) => check['check'] === 'number_format'),
    pattern: pattern instanceof RegExp ? pattern : null,
    format: typeof format === 'string' ? format : null,
  };
}

function nounOf(path: string): string {
  const name = path.split('.').findLast((part) => part !== '*') ?? path;
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

function identifier({ rng, manner }: Source, noun: string): JsonValue {
  return weighted(rng, [
    [8, () => token('fresh', 0)],
    [92, () => token('known', nearly(rng), noun)],
    [
      manner === 'odd' ? 20 : 0,
      () => token('odd', between(rng, 0, ODD_ID_KINDS - 1)),
    ],
  ]);
}

function newIdentifier(source: Source, noun: string): JsonValue {
  const isNew = source.manner === 'usual' || source.rng.next() < 0.7;
  return isNew ? token('fresh', 0) : identifier(source, noun);
}

function freeText({ rng, manner }: Source, { least, most }: Limits): JsonValue {
  const longest = most ?? LONGEST_FREE_TEXT;
  if (longest < SHORT_TEXT)
    return 'zq'.repeat(longest).slice(0, between(rng, least ?? 0, longest));
  const isOdd = manner === 'odd';
  const kind = between(rng, 0, (isOdd ? TEXT_KINDS : TYPED_TEXT_KINDS) - 1);
  const isEmptyAllowed = isOdd || (least ?? 0) === 0;
  return weighted(rng, [
    [50, () => token('text', 0)],
    [
      40,
      () => token('text', isEmptyAllowed || !EMPTY_TEXTS.has(kind) ? kind : 0),
    ],
    [10, () => token('long', longest)],
    [isOdd ? 10 : 0, () => token('long', longest + 1)],
  ]);
}

function anyNumber(
  { rng, manner }: Source,
  { least, most, isWhole }: Limits
): number {
  const from = least ?? (manner === 'odd' ? -USUAL_NUMBERS : 0);
  const to = most ?? Number.MAX_SAFE_INTEGER;
  const usual = Math.min(to, from + USUAL_NUMBERS);
  const rare = manner === 'odd' ? 1 : 0;
  return weighted(rng, [
    [60, () => between(rng, from, usual)],
    [20, () => from],
    [most === null ? 20 * rare : 20, () => Math.min(to, LARGEST_COLUMN_NUMBER)],
    [20 * rare, () => to],
    [10 * rare, () => Math.min(to, LARGEST_COLUMN_NUMBER + 1)],
    [10 * rare, () => (isWhole ? from : from + rng.next())],
  ]);
}

function controlOver(source: Source): JsonValue {
  const { rng } = source;
  const madeUp = () => ({
    clientId: identifier(source, 'client_id'),
    token: token('text', 0),
  });
  return weighted(rng, [
    [92, () => token('control', nearly(rng))],
    [8, madeUp],
  ]);
}

function wordsOf(
  source: Source,
  fields: Drawing['fields'],
  words: readonly string[]
): JsonValue {
  const { rng, manner } = source;
  return weighted(rng, [
    [92, () => oneOf(rng, words)],
    [manner === 'odd' ? 20 : 0, () => freeText(source, limitsOf(fields))],
  ]);
}

function fromHint(
  source: Source,
  { path, fields }: Pick<Drawing, 'path' | 'fields'>,
  hint: Hint
): JsonValue {
  const { rng } = source;
  switch (hint.source) {
    case 'made here':
      return newIdentifier(source, nounOf(path));
    case 'oneself':
      return weighted(rng, [
        [85, () => token('oneself', 0)],
        [15, () => identifier(source, 'user_id')],
      ]);
    case 'stored':
      return identifier(source, hint.noun);
    case 'stored number':
      return weighted(rng, [
        [80, () => token('count', nearly(rng), hint.noun)],
        [20, () => anyNumber(source, limitsOf(fields))],
      ]);
    case 'numbers':
      return weighted(rng, [
        [92, () => oneOf(rng, hint.numbers)],
        [8, () => anyNumber(source, limitsOf(fields))],
      ]);
    case 'uploaded file':
      return token('file', nearly(rng));
    case 'control':
      return controlOver(source);
    case 'user name':
      return weighted(rng, [
        [60, () => token('name', between(rng, 0, USUAL_NUMBERS))],
        [25, () => token('known', nearly(rng), 'username')],
        [15, () => freeText(source, limitsOf(fields))],
      ]);
    case 'words':
      return wordsOf(source, fields, hint.words);
  }
}

const SAMPLES: readonly string[] = [
  'zq',
  'usd',
  'eur',
  'USD',
  'zq-sample',
  'zq_sample',
  'zqSample',
  '7',
  '1.5',
  '2023-11-14',
  '12:30',
  'zq@example.test',
  'https://app.example.test/',
];

function textMatching(path: string, pattern: RegExp, rng: Rng): string {
  const matching = SAMPLES.filter((text) => text.search(pattern) >= 0);
  assert.ok(
    matching.length > 0,
    `there is a text for ${path} that matches ${String(pattern)}: add one to SAMPLES in arguments.ts or the argument to commands.ts`
  );
  return oneOf(rng, matching);
}

const drawString: Draw = ({ path, fields, rng, manner, place }) => {
  const source = { rng, manner };
  const limits = limitsOf(fields);
  const noun = nounOf(path);
  const isIdentifier = limits.format === 'uuid' || /(^|_)(id|key)$/.test(noun);
  if (isIdentifier) place(identifier(source, noun));
  else if (limits.pattern !== null)
    place(textMatching(path, limits.pattern, rng));
  else place(freeText(source, limits));
  return [];
};

const inner: Draw = ({ path, fields, place }) => [
  { path, schema: fields['innerType'], place },
];

const MOSTLY_ABSENT = 0.95;

const isAbsent = ({ path, rng }: Drawing, usually: number): boolean =>
  rng.next() < (isRarelyGiven(path) ? MOSTLY_ABSENT : usually);

const ANYTHING: readonly JsonValue[] = [null, true, 7, 'zq', [], { zq: 1 }];

const KINDS: Readonly<Record<string, Draw>> = {
  object: ({ path, fields, place }) => {
    const whole: Record<string, JsonValue> = {};
    place(whole);
    return Object.entries(fieldsOf(fields['shape']))
      .sort(([one], [other]) => (one < other ? -1 : 1))
      .map(([key, schema]) => ({
        path: `${path}.${key}`,
        schema,
        place: (value) => {
          whole[key] = value;
        },
      }));
  },
  array: ({ path, fields, rng, place }) => {
    const { least, most } = limitsOf(fields);
    const items: JsonValue[] = [];
    place(items);
    const length = Math.min(Math.max(least ?? 0, nearly(rng)), most ?? 12);
    return Array.from({ length }, (_, index) => ({
      path: `${path}.*`,
      schema: fields['element'],
      place: (value: JsonValue) => {
        items[index] = value;
      },
    }));
  },
  record: ({ path, fields, rng, place }) => {
    const whole: Record<string, JsonValue> = {};
    place(whole);
    return ['seed', 'style', 'zq'].slice(0, between(rng, 0, 3)).map((key) => ({
      path: `${path}.*`,
      schema: fields['valueType'],
      place: (value: JsonValue) => {
        whole[key] = value;
      },
    }));
  },
  union: ({ path, fields, rng, place }) => [
    { path, schema: oneOf(rng, listOf(fields['options'])), place },
  ],
  pipe: ({ path, fields, place }) => [{ path, schema: fields['in'], place }],
  optional: (drawing) => (isAbsent(drawing, 0.4) ? [] : inner(drawing)),
  default: (drawing) => (isAbsent(drawing, 0.6) ? [] : inner(drawing)),
  nullable: (drawing) => {
    if (!isAbsent(drawing, 0.3)) return inner(drawing);
    drawing.place(null);
    return [];
  },
  string: drawString,
  number: ({ fields, rng, manner, place }) => {
    place(anyNumber({ rng, manner }, limitsOf(fields)));
    return [];
  },
  boolean: ({ rng, place }) => {
    place(rng.next() < 0.5);
    return [];
  },
  enum: ({ fields, rng, place }) => {
    place(String(oneOf(rng, Object.values(fieldsOf(fields['entries'])))));
    return [];
  },
  literal: ({ fields, rng, place }) => {
    const value = oneOf(rng, listOf(fields['values']));
    place(typeof value === 'boolean' ? value : String(value));
    return [];
  },
  unknown: ({ rng, place }) => {
    place(oneOf(rng, ANYTHING));
    return [];
  },
};

function drawOne(argument: Argument, source: Source): readonly Argument[] {
  const { path } = argument;
  const { kind, fields } = definitionOf(argument.schema);
  const hint = ARGUMENT_HINTS.get(path) ?? QUESTION_HINTS.get(path);
  const isWrapped = 'innerType' in fields;
  const fixedChoices = kind === 'enum' || kind === 'literal';
  if (hint !== undefined && !isWrapped && !fixedChoices) {
    argument.place(fromHint(source, { path, fields }, hint));
    return [];
  }
  const draw = present(
    KINDS[kind],
    `a way to make the argument ${path}, whose schema is of the kind "${kind}": add the kind to KINDS in arguments.ts or the argument to commands.ts`
  );
  return draw({ ...argument, ...source, fields });
}

type Taker = Pick<Command, 'name' | 'schema'>;

export function recipeFor(
  { name, schema }: Taker,
  rng: Rng,
  manner: Manner = 'usual'
): JsonValue {
  const source = { rng, manner };
  const drawn: { recipe: JsonValue } = { recipe: null };
  const waiting: Argument[] = [
    {
      path: name,
      schema,
      place: (recipe) => {
        drawn.recipe = recipe;
      },
    },
  ];
  for (let count = 0; count < MOST_ARGUMENTS; count += 1) {
    const next = waiting.pop();
    if (next === undefined) return drawn.recipe;
    waiting.push(...drawOne(next, source).toReversed());
  }
  throw new Error(
    `${name} takes more than ${String(MOST_ARGUMENTS)} arguments`
  );
}

function partsOf(schema: unknown): readonly (readonly [string, unknown])[] {
  const { kind, fields } = definitionOf(schema);
  if (kind === 'object')
    return Object.entries(fieldsOf(fields['shape'])).map(([key, part]) => [
      `.${key}`,
      part,
    ]);
  if (kind === 'array') return [['.*', fields['element']]];
  if (kind === 'record') return [['.*', fields['valueType']]];
  if (kind === 'union')
    return listOf(fields['options']).map((part) => ['', part]);
  if (kind === 'pipe') return [['', fields['in']]];
  return 'innerType' in fields ? [['', fields['innerType']]] : [];
}

function argumentsOf({ name, schema }: Taker): readonly string[] {
  const found: (readonly [string, unknown])[] = [[name, schema]];
  for (let index = 0; index < MOST_ARGUMENTS; index += 1) {
    const next = found[index];
    if (next === undefined) return found.map(([path]) => path);
    const [path, part] = next;
    found.push(
      ...partsOf(part).map(([more, inside]) => [path + more, inside] as const)
    );
  }
  throw new Error(
    `${name} takes more than ${String(MOST_ARGUMENTS)} arguments`
  );
}

export function assertHintsAreUsed(
  hints: ReadonlyMap<string, Hint>,
  takers: Iterable<Taker>
): void {
  const slots = new Set([...takers].flatMap(argumentsOf));
  const stale = [...hints.keys()].filter((slot) => !slots.has(slot));
  assert.ok(
    stale.length === 0,
    `there are hints for arguments that nothing takes: ${stale.join(', ')}`
  );
}

assertHintsAreUsed(ARGUMENT_HINTS, COMMANDS.values());
