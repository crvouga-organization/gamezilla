import type { PullRequest } from '../domain/merge-queue';
import type { PipelineRun } from '../domain/schedule';

export type PauseRecord = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
};
export type Pause = {
  readonly active: () => Promise<boolean>;
  readonly records: () => Promise<readonly PauseRecord[]>;
  readonly place: (reason: string, at: string) => Promise<PauseRecord>;
  readonly note: (id: string, text: string) => Promise<void>;
  readonly lift: (id: string, at: string) => Promise<void>;
};

export type Ticket = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly createdAt: string;
  readonly labels: readonly string[];
};
export type Backlog = {
  readonly queued: (limit: number) => Promise<readonly Ticket[]>;
  readonly waiting: (limit: number) => Promise<readonly Ticket[]>;
  readonly enqueue: (id: string) => Promise<void>;
  readonly dequeue: (id: string) => Promise<void>;
};

export type PullRequestSummary = {
  readonly id: string;
  readonly title: string;
  readonly url: string;
  readonly branch: string;
  readonly createdAt: string;
  readonly autoMerge: boolean;
  readonly author: 'factory' | 'person';
};
export type PullRequests = {
  readonly list: () => Promise<readonly PullRequestSummary[]>;
  readonly enableAutoMerge: (id: string) => Promise<void>;
  readonly disableAutoMerge: (id: string) => Promise<void>;
};

export type MergeQueueRead = {
  readonly requests: readonly PullRequest[];
  readonly errors: readonly string[];
};
export type MergeAction =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly final: boolean };
export type MergeQueue = {
  readonly open: () => Promise<MergeQueueRead>;
  readonly refresh: (id: string) => Promise<MergeQueueRead>;
  readonly merge: (request: PullRequest) => Promise<MergeAction>;
  readonly update: (request: PullRequest) => Promise<MergeAction>;
  readonly enableAutoMerge: (request: PullRequest) => Promise<MergeAction>;
};

export type Pipeline = 'factory' | 'monitors' | 'release';
export type Pipelines = {
  readonly current: () => Promise<PipelineRun>;
  readonly runs: (pipeline: Pipeline) => Promise<readonly PipelineRun[]>;
  readonly recent: (limit: number) => Promise<readonly PipelineRun[]>;
  readonly start: (
    pipeline: Exclude<Pipeline, 'release'>,
    inputs?: Readonly<Record<string, string>>
  ) => Promise<void>;
};

export type Setting = { readonly name: string; readonly value: string };
export type Settings = {
  readonly list: () => Promise<readonly Setting[]>;
  readonly enable: (enabled: boolean) => Promise<void>;
};
