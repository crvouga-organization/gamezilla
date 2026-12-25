export interface Problem {
  readonly kind:
    | 'registry'
    | 'missing-source'
    | 'collision'
    | 'leftover'
    | 'unmapped'
    | 'text-edit';
  readonly message: string;
}

const QUOTED_CHARACTERS = 100;

export function quoteStart(text: string): string {
  return JSON.stringify(text.slice(0, QUOTED_CHARACTERS));
}

export function formatProblems(problems: readonly Problem[]): string {
  const lines = problems.map(
    ({ kind, message }) => `[reorg] ${kind}: ${message}`
  );
  return `${lines.join('\n')}\n[reorg] ${String(problems.length)} problems; nothing was changed\n`;
}
