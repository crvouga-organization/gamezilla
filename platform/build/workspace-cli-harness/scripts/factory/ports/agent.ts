import type { Change } from '../domain/work';

export type Message = Readonly<{
  role: 'system' | 'user' | 'assistant';
  content: string;
}>;
export type Model = (messages: readonly Message[]) => Promise<string>;

export type Sandbox = {
  readonly run: (
    changes: readonly Change[],
    command: string
  ) => Promise<string>;
  readonly tidy: (changes: readonly Change[]) => Promise<readonly Change[]>;
  readonly check: (changes: readonly Change[]) => Promise<string | undefined>;
};
