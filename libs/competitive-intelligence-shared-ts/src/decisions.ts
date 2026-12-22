import { type ComparisonRow, compareFeatures, scoreOf } from './comparison';
import type { Decision, Knowledge } from './knowledge-model';
import { compareText } from './ordering';

export type { Decision } from './knowledge-model';

type Scope = Pick<Decision, 'feature' | 'game'>;

export const CHOICES: Readonly<Record<Decision['choice'], string>> = {
  fix: 'Being built, or next to be built.',
  fixed:
    'The code has changed. The gap stays open until the running app has been looked at and rated again.',
  leave: 'Not now, on purpose. The last column says when to look again.',
};

export function scopeName(scope: Scope): string {
  return scope.game === null ? scope.feature : `${scope.feature}/${scope.game}`;
}

function scopeOf(row: ComparisonRow): Scope {
  return { feature: row.feature.id, game: row.game };
}

export function isGap(row: ComparisonRow): boolean {
  return scoreOf([row]).behind > 0;
}

export function gapRows(knowledge: Knowledge): ComparisonRow[] {
  return compareFeatures(knowledge)
    .filter(isGap)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareText(scopeName(scopeOf(a)), scopeName(scopeOf(b)))
    );
}

export function decisionFor(
  knowledge: Knowledge,
  row: ComparisonRow
): Decision | null {
  const wanted = scopeName(scopeOf(row));
  const { decisions } = knowledge.decisions;
  return decisions.find((entry) => scopeName(entry) === wanted) ?? null;
}

function entryProblems(entry: Decision, open: boolean): string[] {
  const at = `decisions: ${scopeName(entry)}`;
  if (!open) return [`${at} is not a gap, so remove its decision`];
  if (entry.choice === 'leave' && entry.revisit === null)
    return [`${at} is left without saying when to look again`];
  if (entry.choice === 'fixed' && entry.pullRequests.length === 0)
    return [`${at} is fixed without naming a pull request`];
  return [];
}

export function decisionProblems(knowledge: Knowledge): string[] {
  const { decisions } = knowledge.decisions;
  const names = decisions.map(scopeName);
  const gaps = new Map(
    gapRows(knowledge).map((row) => [scopeName(scopeOf(row)), row.verdict])
  );
  const repeated = names.filter((name, at) => names.indexOf(name) !== at);
  return [
    ...[...new Set(repeated)].map((name) => `decisions: duplicate ${name}`),
    ...[...gaps]
      .filter(([name]) => !names.includes(name))
      .map(
        ([name, verdict]) =>
          `decisions: ${name} is ${verdict} and nobody decided what to do about it`
      ),
    ...decisions.flatMap((entry) =>
      entryProblems(entry, gaps.has(scopeName(entry)))
    ),
  ];
}
