import type { GitHubAccess } from '@libs/exploratory-findings-server-ts/gh-command';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';

export type WorkflowIdentity = {
  readonly campaign: string;
  readonly branch: string;
  readonly url: string | null;
};

export type CommandSurroundings = {
  readonly clock: Clock;
  readonly timers: Timers;
  readonly stopRequested: () => boolean;
  readonly github: () => GitHubAccess;
  readonly workflow: WorkflowIdentity;
  readonly print: (text: string) => void;
  readonly summarize: (markdown: string) => void;
  readonly output: (values: Readonly<Record<string, string>>) => void;
};

export type Command = (
  args: string[],
  surroundings: CommandSurroundings
) => Promise<number>;

export function wholeNumber(
  name: string,
  value: string | undefined,
  { min, max }: { readonly min: number; readonly max: number }
): number {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max)
    throw new Error(
      `--${name} is a whole number from ${String(min)} to ${String(max)}`
    );
  return number;
}

export function required(name: string, value: string | undefined): string {
  if (value === undefined || value === '')
    throw new Error(`--${name} is missing`);
  return value;
}
