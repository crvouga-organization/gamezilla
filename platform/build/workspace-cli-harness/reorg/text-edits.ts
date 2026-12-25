// @io-wall-ok filesystem
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  arrayOf,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  parseChecked,
} from '../scripts/checked-shape';
import { type Problem, quoteStart } from './problems';

export interface TextEdit {
  readonly file: string;
  readonly find: string;
  readonly replace: string;
  readonly count?: number;
}

export interface Change {
  readonly start: number;
  readonly token: string;
  readonly replacement: string;
  readonly kind: 'resolved' | 'heuristic' | 'manual';
}

export interface ExactChanges {
  readonly changes: readonly Change[];
  readonly problems: readonly Problem[];
}

const isTextEdits = arrayOf(
  objectOf({
    file: isString,
    find: isString,
    replace: isString,
    count: optional(isSafeInteger),
  })
);

export function loadTextEdits(directory: string): Map<string, TextEdit[]> {
  const byFile = new Map<string, TextEdit[]>();
  if (!existsSync(directory)) return byFile;
  const names = readdirSync(directory).filter((name) => name.endsWith('.json'));
  for (const name of names.sort()) {
    const path = `${directory}/${name}`;
    for (const edit of parseChecked(
      isTextEdits,
      readFileSync(path, 'utf8'),
      path
    )) {
      const edits = byFile.get(edit.file) ?? [];
      edits.push(edit);
      byFile.set(edit.file, edits);
    }
  }
  return byFile;
}

function occurrences(source: string, find: string): readonly number[] {
  const parts = source.split(find).slice(0, -1);
  const starts: number[] = [];
  let end = 0;
  for (const part of parts) {
    starts.push(end + part.length);
    end += part.length + find.length;
  }
  return starts;
}

export function countProblem(edit: TextEdit, found: number): Problem {
  return {
    kind: 'text-edit',
    message: `${edit.file}: expected ${String(edit.count ?? 1)} occurrences, found ${String(found)}: ${quoteStart(edit.find)}`,
  };
}

export function overlapProblems(
  file: string,
  ordered: readonly Change[]
): readonly Problem[] {
  return ordered.flatMap((change, index) => {
    const prior = ordered[index - 1];
    if (prior === undefined || prior.start + prior.token.length <= change.start)
      return [];
    return [
      {
        kind: 'text-edit' as const,
        message: `${file}: edits overlap: ${quoteStart(prior.token)} and ${quoteStart(change.token)}`,
      },
    ];
  });
}

export function exactChanges(
  source: string,
  edits: readonly TextEdit[]
): ExactChanges {
  const changes: Change[] = [];
  const problems: Problem[] = [];
  for (const edit of edits) {
    const { file, find, replace, count = 1 } = edit;
    if (find === '') {
      problems.push({
        kind: 'text-edit',
        message: `${file}: "find" must not be empty`,
      });
      continue;
    }
    const starts = occurrences(source, find);
    if (starts.length !== count)
      problems.push(countProblem(edit, starts.length));
    else
      for (const start of starts)
        changes.push({
          start,
          token: find,
          replacement: replace,
          kind: 'resolved',
        });
  }
  return { changes, problems };
}
