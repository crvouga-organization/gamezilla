import type {
  Backlog,
  MergeQueue,
  Pause,
  Pipelines,
  PullRequests,
  Settings,
} from './operations-ports';
import type { Branches, Reviews, WorkQueue } from './work-ports';

export type Provider = {
  readonly name: string;
  readonly links: Readonly<Record<string, string>>;
  readonly tracker: () => {
    readonly queue: WorkQueue;
    readonly backlog: Backlog;
  };
  readonly pause: () => Pause;
  readonly host: (stop: () => Promise<boolean>) => {
    readonly branches: Branches;
    readonly reviews: Reviews;
    readonly requests: PullRequests;
    readonly mergeQueue: MergeQueue;
  };
  readonly pipelines: () => Pipelines;
  readonly settings: () => Settings;
};
