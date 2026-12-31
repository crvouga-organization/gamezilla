import type { Change, Coverage, Job, WorkItem } from './work';

export type WorkQueue = {
  readonly list: () => Promise<readonly WorkItem[]>;
  readonly get: (id: string) => Promise<WorkItem>;
  readonly done: (id: string) => Promise<void>;
  readonly triage: (id: string, reason: string) => Promise<void>;
  readonly failed: (id: string, note: string) => Promise<number>;
  readonly notes: (id: string) => Promise<readonly string[]>;
};

export type Branches = {
  readonly existing: (job: Job) => Promise<string | undefined>;
  readonly save: (
    job: Job,
    changes: readonly Change[]
  ) => Promise<string | undefined>;
};

export type Reviews = {
  readonly snapshot: (
    owners?: boolean
  ) => Promise<(item: WorkItem) => Coverage>;
  readonly open: (job: Job, reference: string) => Promise<string>;
  readonly withdrawn: (reference: string) => Promise<boolean>;
  readonly mark: (id: string) => Promise<void>;
};

export type Source = {
  readonly revision: () => Promise<string>;
  readonly files: () => Promise<ReadonlySet<string>>;
  readonly read: (path: string) => Promise<string>;
  readonly search: (text: string) => Promise<readonly string[]>;
};

export type QueueWorker = (
  item: WorkItem,
  notes: readonly string[]
) => Promise<readonly Change[]>;
