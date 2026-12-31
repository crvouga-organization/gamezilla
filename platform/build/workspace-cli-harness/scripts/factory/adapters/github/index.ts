import type { Allow } from '../../domain/edit-policy';
import type { GitHubApi } from './api';
import { branches } from './branches';
import { mergeQueue } from './merge-queue';
import { repositoryParts } from './naming';
import { pause } from './pause';
import { pipelines } from './pipelines';
import { requests } from './requests';
import { reviews } from './reviews';
import { settings } from './settings';
import { tracker } from './tracker';

export type GitHubOptions = {
  readonly repository: string;
  readonly runId: string | undefined;
  readonly allow: Allow;
};

export function github(api: GitHubApi, options: GitHubOptions) {
  const { repository } = options;
  repositoryParts(repository);
  return {
    name: 'github',
    links: {
      home: `https://github.com/${repository}`,
      settings: `https://github.com/${repository}/settings/variables/actions`,
    },
    tracker: () => tracker(api, repository),
    pause: () => pause(api, repository),
    host: (stop: () => Promise<boolean>) => ({
      branches: branches(api, repository, options.allow, stop),
      reviews: reviews(api, repository),
      requests: requests(api, repository),
      mergeQueue: mergeQueue(api, repository),
    }),
    pipelines: () => pipelines(api, repository, options.runId),
    settings: () => settings(api, repository),
  };
}
