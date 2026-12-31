import type {
  CatalogHazard,
  CatalogHazardKind,
} from '@platform/db-schema-shared/types';

const RESERVED_HAZARD_WORDS: ReadonlyMap<string, CatalogHazardKind> = new Map([
  ['CHECK', 'check'],
  ['COLLATE', 'collation'],
  ['DEFAULT', 'default'],
  ['AS', 'generated'],
  ['REFERENCES', 'foreign_key'],
]);

const DDL_TOKENS = new RegExp(
  [
    '"(?:[^"]|"")*(?:"|$)',
    '`(?:[^`]|``)*(?:`|$)',
    "'(?:[^']|'')*(?:'|$)",
    '\\[[^\\]]*(?:\\]|$)',
    '--[^\\n]*',
    '/\\*[\\s\\S]*?(?:\\*/|$)',
    '([A-Za-z_][A-Za-z0-9_$]*)',
  ].join('|'),
  'g'
);

export function bareWordsOfDdl(ddl: string): readonly string[] {
  const words: string[] = [];
  for (const token of ddl.matchAll(DDL_TOKENS)) {
    const word = token[1];
    if (word !== undefined) words.push(word.toUpperCase());
  }
  return words;
}

export function tableDdlHazards(ddl: string): readonly CatalogHazard[] {
  const kinds = new Set<CatalogHazardKind>();
  const words = bareWordsOfDdl(ddl);
  for (const [i, word] of words.entries()) {
    const kind = RESERVED_HAZARD_WORDS.get(word);
    if (kind !== undefined) kinds.add(kind);
    if (word === 'CONFLICT' && words[i - 1] === 'ON') {
      kinds.add('conflict_clause');
    }
  }
  return [...kinds].sort().map((kind) => ({ kind }));
}
