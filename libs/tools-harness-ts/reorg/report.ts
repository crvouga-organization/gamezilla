import type { Edit } from './rewrite';

export interface Counts {
  readonly resolved: number;
  readonly heuristic: number;
  readonly manual: number;
  readonly allowed: number;
}

export function countKinds(edits: readonly Edit[], allowed: number): Counts {
  const count = (kind: Edit['kind']) =>
    edits.filter((edit) => edit.kind === kind).length;
  return {
    resolved: count('resolved'),
    heuristic: count('heuristic'),
    manual: count('manual'),
    allowed,
  };
}

type FileFindings = readonly [file: string, findings: readonly Edit[]];

export function manualByFile(edits: readonly Edit[]): readonly FileFindings[] {
  const byFile = new Map<string, Edit[]>();
  for (const edit of edits) {
    if (edit.kind !== 'manual') continue;
    const findings = byFile.get(edit.file) ?? [];
    findings.push(edit);
    byFile.set(edit.file, findings);
  }
  return [...byFile].sort(
    ([a, left], [b, right]) => right.length - left.length || (a < b ? -1 : 1)
  );
}

function heading([file, findings]: FileFindings): string {
  return `${String(findings.length).padStart(5)} ${file}\n`;
}

export function manualSummary(edits: readonly Edit[]): string {
  const files = manualByFile(edits);
  if (files.length === 0) return '';
  const total = files.reduce((sum, [, findings]) => sum + findings.length, 0);
  return `[reorg] ${String(total)} manual findings in ${String(files.length)} files\n${files.map(heading).join('')}`;
}

export function manualReport(edits: readonly Edit[]): string {
  return manualByFile(edits)
    .map(
      (entry) =>
        heading(entry) +
        entry[1]
          .map(({ line, token }) => `        ${String(line)}: ${token}\n`)
          .join('')
    )
    .join('');
}
