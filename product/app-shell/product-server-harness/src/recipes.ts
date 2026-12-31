import { createHash } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type {
  Columns,
  Contents,
  Row,
} from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';

const TOKEN_KINDS = [
  'control',
  'count',
  'file',
  'fresh',
  'known',
  'long',
  'name',
  'odd',
  'oneself',
  'text',
] as const;
type TokenKind = (typeof TOKEN_KINDS)[number];

type Token = {
  readonly kind: TokenKind;
  readonly noun: string;
  readonly n: number;
};

const TOKEN = /^#([a-z]+)(?: ([a-z_]+))?$/;

export function token(kind: TokenKind, n: number, noun = ''): JsonValue {
  return { [noun === '' ? `#${kind}` : `#${kind} ${noun}`]: n };
}

function tokenIn(value: unknown): Token | null {
  if (typeof value !== 'object' || value === null) return null;
  const [entry, ...others] = Object.entries(value);
  if (entry === undefined || others.length > 0) return null;
  const [name, n] = entry;
  const [, named, noun = ''] = TOKEN.exec(name) ?? [];
  const kind = TOKEN_KINDS.find((known) => known === named);
  if (kind === undefined) return null;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0
    ? { kind, noun, n }
    : null;
}

function prepared(
  recipe: JsonValue,
  meaning: (found: Token) => JsonValue | undefined
): JsonValue {
  const whole: unknown = JSON.parse(
    JSON.stringify(recipe),
    (_key, value: unknown) => {
      const found = tokenIn(value);
      return found === null ? value : meaning(found);
    }
  );
  return assertJsonValue(whole);
}

export function isWellFormed(recipe: JsonValue): boolean {
  return !JSON.stringify(prepared(recipe, () => 0)).includes('"#');
}

function nth<T>(choices: readonly T[], n: number): T {
  const { length } = choices;
  assert.positive(length, 'there is something to choose from');
  return present(choices[n % length], 'a choice');
}

export const markOf = (person: string): string => `zq${person}`;

const TEXTS: readonly ((mark: string) => string)[] = [
  (mark) => `${mark} was here`,
  (mark) => mark,
  (mark) => `${mark} ÄÖ 你好 👩‍👩‍👧 \u202eabc\u202c`,
  (mark) => ['<', 'b title="1">', mark, '<', '/b>'].join(''),
  (mark) => `'; DROP TABLE spaces; -- ${mark}`,
  (mark) => ` \n\t${mark} `,
  (mark) => `{"${mark}": [1, 2`,
  () => '',
  () => ' ',
  (mark) => `${mark}\u0000`,
  (mark) => `${mark}\ud83d`,
];

const ONLY_FROM_A_PROGRAM = 2;
export const TEXT_KINDS = TEXTS.length;
export const TYPED_TEXT_KINDS = TEXT_KINDS - ONLY_FROM_A_PROGRAM;

function longText(person: string, length: number): string {
  return `${markOf(person)} `.repeat(Math.ceil(length / 4)).slice(0, length);
}

const ODD_IDS = [
  'x',
  '__proto__',
  'constructor',
  "o'brien",
  'a:b/c?d=e%20',
  '\u0000',
  'ä',
  'x'.repeat(160),
  'x'.repeat(3_000),
] as const;

export const ODD_ID_KINDS = ODD_IDS.length;

const EXAMPLES: Readonly<Record<TokenKind, (found: Token) => JsonValue>> = {
  known: () => freshId('known-somewhere', 0),
  control: () => ({ clientId: freshId('sits-somewhere', 0), token: 'first' }),
  count: () => 1,
  fresh: ({ n }) => freshId('made-somewhere', n),
  oneself: () => freshId('somebody', 0),
  text: ({ n }) => nth(TEXTS, n)(markOf('somebody')),
  long: ({ n }) => longText('somebody', n),
  odd: ({ n }) => nth(ODD_IDS, n),
  name: ({ n }) => `${markOf('somebody')}${String(n)}`,
  file: () => ({
    id: freshId('uploaded-somewhere', 0),
    size: 1,
    contentType: 'text/csv',
    sha256: createHash('sha256').digest('hex'),
  }),
};

export const exampleFrom = (recipe: JsonValue): JsonValue =>
  prepared(recipe, (found) => EXAMPLES[found.kind](found));

export function freshId(maker: string, n: number): string {
  const hex = createHash('sha256')
    .update(`${maker} ${String(n)}`)
    .digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

type Source = {
  readonly table: string;
  readonly column: string;
  readonly isNamed: boolean;
  readonly kind?: string;
};
type Value = string | number;
type Candidate = {
  readonly value: Value;
  readonly closeness: number;
  readonly isNamed: boolean;
  readonly changedAt: string;
};

type Wanted = {
  readonly noun: string;
  readonly chosen: readonly string[];
  readonly near: readonly string[];
};

export type KnownValues = (
  contents: Contents,
  wanted: Wanted
) => readonly Value[];

const OF_ONE_KIND: ReadonlyMap<string, Source> = new Map<string, Source>([
  [
    'pack_document_id',
    {
      table: 'puzzle_content_documents',
      column: 'id',
      isNamed: true,
      kind: 'pack',
    },
  ],
  ['hosted_space_id', { table: 'spaces', column: 'id', isNamed: true }],
]);
const MOST_WORDS = 6;
const MAY_BE_NAMED_AGAIN: ReadonlySet<string> = new Set([
  'owner_id',
  'working_draft_id',
]);

function isNamedAfter(table: string, noun: string): boolean {
  const base = noun.replace(/_id$/, '');
  return base !== noun && (table === `${base}s` || table.endsWith(`_${base}s`));
}

function sourcesOf(columns: Columns, noun: string): readonly Source[] {
  return [...columns].flatMap(([table, names]) => [
    ...(isNamedAfter(table, noun) && !names.includes(noun)
      ? [{ table, column: 'id', isNamed: true }]
      : []),
    ...names
      .filter((column) => column === noun || column.endsWith(`_${noun}`))
      .map((column) => ({ table, column, isNamed: false })),
  ]);
}

function nearestSources(columns: Columns, noun: string): readonly Source[] {
  const only = OF_ONE_KIND.get(noun);
  if (only !== undefined) return [only];
  const words = noun.split('_');
  for (let dropped = 0; dropped < MOST_WORDS; dropped += 1) {
    const rest = words.slice(dropped).join('_');
    if (rest === '' || rest === 'id') break;
    const sources = sourcesOf(columns, rest);
    if (sources.length > 0) return sources;
  }
  return [...columns.keys()].map((table) => ({
    table,
    column: 'id',
    isNamed: false,
  }));
}

const NEARNESS = 3;

function closenessOf(row: Row, { chosen, near }: Wanted): number {
  const values = new Set(Object.values(row));
  return (
    chosen.reduce(
      (sum, value, index) => (values.has(value) ? sum + 1 + index : sum),
      0
    ) +
    NEARNESS * near.filter((value) => values.has(value)).length
  );
}

function valueIn(row: Row, column: string): Value | null {
  const value = row[column];
  if (typeof value === 'bigint') return Number(value);
  return typeof value === 'number' ||
    (typeof value === 'string' && value !== '')
    ? value
    : null;
}

function better(one: Candidate, other: Candidate): number {
  if (one.closeness !== other.closeness) return other.closeness - one.closeness;
  if (one.isNamed !== other.isNamed) return one.isNamed ? -1 : 1;
  if (one.changedAt !== other.changedAt)
    return one.changedAt < other.changedAt ? 1 : -1;
  return String(one.value) < String(other.value) ? -1 : 1;
}

function asOne(
  value: Value,
  found: readonly Candidate[],
  isTaken: boolean
): Candidate {
  return {
    value,
    closeness: isTaken
      ? -1
      : found.reduce((sum, { closeness }) => sum + closeness, 0),
    isNamed: found.some(({ isNamed }) => isNamed),
    changedAt: found.reduce(
      (latest, { changedAt }) => (changedAt > latest ? changedAt : latest),
      ''
    ),
  };
}

function closestRow(
  { table, column, isNamed, kind }: Source,
  contents: Contents,
  wanted: Wanted
): readonly Candidate[] {
  const closest = new Map<Value, Candidate>();
  for (const row of contents.get(table)?.values() ?? []) {
    const value = valueIn(row, column);
    const isOther = kind !== undefined && row['kind'] !== kind;
    if (value === null || isOther) continue;
    const closeness = closenessOf(row, wanted);
    const changedAt = String(row['updated_at']);
    const candidate = { value, isNamed, closeness, changedAt };
    const other = closest.get(value);
    if (other === undefined || better(candidate, other) < 0)
      closest.set(value, candidate);
  }
  return [...closest.values()];
}

export function createKnownValues(columns: Columns): KnownValues {
  const sources = new Map<string, readonly Source[]>();
  const sourcesFor = (noun: string): readonly Source[] => {
    const found = sources.get(noun) ?? nearestSources(columns, noun);
    sources.set(noun, found);
    return found;
  };
  return (contents, wanted) => {
    const { noun, chosen } = wanted;
    const taken = new Set(MAY_BE_NAMED_AGAIN.has(noun) ? [] : chosen);
    const found = Map.groupBy(
      sourcesFor(noun).flatMap((source) =>
        closestRow(source, contents, wanted)
      ),
      ({ value }) => value
    );
    return [...found]
      .map(([value, rows]) => asOne(value, rows, taken.has(String(value))))
      .sort(better)
      .map(({ value }) => value);
  };
}

function fileFrom(contents: Contents, found: Token): JsonValue {
  const files = [...(contents.get('sync_engine_blobs')?.values() ?? [])];
  if (files.length === 0) return EXAMPLES.file(found);
  const file = nth(files, found.n);
  return {
    id: String(file['blob_id']),
    size: Number(file['size']),
    contentType: String(file['content_type']),
    sha256: String(file['sha256']),
  };
}

export type Stock = {
  readonly contents: Contents;
  readonly known: KnownValues;
  readonly nextNumber: () => number;
  readonly near?: readonly string[];
  readonly controls?: (member: string) => readonly JsonValue[];
};

const NO_CONTROL = (): readonly JsonValue[] => [];

export function argumentsFrom(
  { contents, known, nextNumber, near = [], controls = NO_CONTROL }: Stock,
  { member, person }: Pick<Device, 'member' | 'person'>,
  recipe: JsonValue
): JsonValue {
  const chosen = [member];
  const newId = (): string => freshId('made-in-a-scenario', nextNumber());
  const stored = ({ noun, n }: Token): Value => {
    const values = known(contents, { noun, chosen, near });
    const value = values.length === 0 ? newId() : nth(values, n);
    chosen.push(String(value));
    return value;
  };
  const control = ({ n }: Token): JsonValue | undefined => {
    const own = controls(member);
    return own.length === 0 ? undefined : nth(own, n);
  };
  const meanings: Readonly<
    Record<TokenKind, (found: Token) => JsonValue | undefined>
  > = {
    known: (found) => String(stored(found)),
    control,
    count: (found) => Number(stored(found)),
    fresh: newId,
    oneself: () => member,
    text: ({ n }) => nth(TEXTS, n)(markOf(person)),
    long: ({ n }) => longText(person, n),
    odd: ({ n }) => nth(ODD_IDS, n),
    name: ({ n }) => `${markOf(person)}${String(n)}`,
    file: (found) => fileFrom(contents, found),
  };
  return prepared(recipe, (found) => meanings[found.kind](found));
}
