import { arrayOf, isString, parseChecked } from '../scripts/checked-shape';
import type { Problem } from './problems';
import type { Change, ExactChanges } from './text-edits';

const WORKSPACES = [
  'apps/*',
  'product/*/*',
  'product/games/*/*',
  'platform/*/*',
];

const ISOMORPHIC = /("category"\s*:\s*)"isomorphic"/g;

export function categoryChanges(source: string): readonly Change[] {
  return [...source.matchAll(ISOMORPHIC)].map((match) => ({
    start: match.index,
    token: match[0],
    replacement: `${match[1] ?? ''}"shared"`,
    kind: 'resolved',
  }));
}

export function workspaceChanges(
  source: string,
  partial: boolean
): ExactChanges {
  const match = /"workspaces"\s*:\s*(\[[^\]]*\])/.exec(source);
  const token = match?.[1];
  if (!match || token === undefined) {
    const problem: Problem = {
      kind: 'text-edit',
      message: 'package.json: the root workspaces array is missing',
    };
    return { changes: [], problems: [problem] };
  }
  const previous = parseChecked(
    arrayOf(isString),
    token,
    'package.json workspaces'
  );
  const list = partial
    ? [...new Set([...previous, ...WORKSPACES])]
    : WORKSPACES;
  const change: Change = {
    start: match.index + match[0].length - token.length,
    token,
    replacement: JSON.stringify(list, null, 2).replaceAll('\n', '\n  '),
    kind: 'resolved',
  };
  return { changes: [change], problems: [] };
}
