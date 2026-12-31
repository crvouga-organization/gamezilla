import type { Allow } from '@platform/factory-shared/edit-policy';
import type { Provider } from '@platform/factory-shared/provider';
import type { GitHubApi } from './api';
import { branches } from './branches';
import { checkedConfig, type GitHubConfig } from './github-config';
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
  readonly config: GitHubConfig;
};

export function github(api: GitHubApi, options: GitHubOptions): Provider {
  const { repository, allow } = options;
  const config = checkedConfig(options.config);
  repositoryParts(repository);
  return {
    name: 'github',
    links: {
      home: `https://github.com/${repository}`,
      settings: `https://github.com/${repository}/settings/variables/actions`,
    },
    tracker: () => tracker(api, repository, config.labels),
    pause: () => pause(api, repository, config),
    host: (stop: () => Promise<boolean>) => ({
      branches: branches(api, {
        repository,
        prefix: config.branchPrefix,
        allow,
        stop,
      }),
      reviews: reviews(api, repository, config),
      requests: requests(api, repository, config.branchPrefix),
      mergeQueue: mergeQueue(api, repository, config),
    }),
    pipelines: () => pipelines(api, repository, config, options.runId),
    settings: () => settings(api, repository, config),
  };
}
