import type { Change, WorkItem } from './work';

export type Source = {
  readonly files: () => Promise<ReadonlySet<string>>;
  readonly read: (path: string) => Promise<string>;
  readonly search: (text: string) => Promise<readonly string[]>;
};

export type QueueWorker = (
  item: WorkItem,
  notes: readonly string[]
) => Promise<readonly Change[]>;

export type Clock = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

export type Report = (message: string) => void;

export type Spawn = (
  name: string,
  args: readonly string[],
  input?: string
) => { status: number | null; stdout: string; stderr: string };
