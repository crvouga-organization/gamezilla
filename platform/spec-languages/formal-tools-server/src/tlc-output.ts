function lastCount(output: string, pattern: RegExp): number | null {
  const value = [...output.matchAll(pattern)].at(-1)?.[1];
  return value === undefined ? null : Number(value.replaceAll(',', ''));
}

export function parseDistinctStates(output: string): number | null {
  return lastCount(output, /(\d[\d,]*) distinct states found/g);
}

export type TlcRun = {
  readonly config: string;
  readonly exitCode: number | null;
  readonly output: string;
  readonly violated: readonly string[];
  readonly statesGenerated: number | null;
  readonly distinctStates: number | null;
};

const VIOLATION_PATTERNS: readonly RegExp[] = [
  /Error: Invariant (\w+) is violated/g,
  /Error: Action property (\w+) is violated/g,
  /Error: Temporal properties were violated/g,
  /Error: Deadlock reached/g,
];

export function parseTlcOutput(
  config: string,
  exitCode: number | null,
  output: string
): TlcRun {
  const violated: string[] = [];
  for (const pattern of VIOLATION_PATTERNS) {
    for (const match of output.matchAll(pattern)) {
      violated.push(match[1] ?? match[0].replace('Error: ', ''));
    }
  }
  return {
    config,
    exitCode,
    output,
    violated,
    statesGenerated: lastCount(output, /(\d[\d,]*) states generated/g),
    distinctStates: parseDistinctStates(output),
  };
}
