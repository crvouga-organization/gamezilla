import { type Plugin, parseSync, Visitor } from 'vite';

const SQL_MODULE = '@platform/sql-shared/sql';
const INDENTATION = /\n[ \t]+/g;

type Edit = { readonly start: number; readonly end: number };

function hasTextAcrossLines(query: string): boolean {
  return query.split('\n').some((line) => line.split("'").length % 2 === 0);
}

export function compactSqlIndentation(code: string, file: string): string {
  const { program, errors } = parseSync(file, code);
  if (errors.length > 0) return code;
  const edits: Edit[] = [];
  new Visitor({
    TaggedTemplateExpression({ tag, quasi }) {
      if (tag.type !== 'Identifier' || tag.name !== 'sql') return;
      const query = quasi.quasis.map((part) => part.value.raw).join('?');
      if (!hasTextAcrossLines(query)) edits.push(...quasi.quasis);
    },
  }).visit(program);
  let compact = '';
  let copied = 0;
  for (const { start, end } of edits.toSorted((a, b) => a.start - b.start)) {
    compact += code.slice(copied, start);
    compact += code.slice(start, end).replace(INDENTATION, '\n');
    copied = end;
  }
  return compact + code.slice(copied);
}

export function compactSql(): Plugin {
  return {
    name: 'compact-sql',
    apply: 'build',
    enforce: 'pre',
    transform: {
      filter: { id: /\/src\/.*\.tsx?$/, code: SQL_MODULE },
      handler: (code, id) => {
        const [file = id] = id.split('?');
        return compactSqlIndentation(code, file);
      },
    },
  };
}
