import type { Job } from '../../domain/work';

export const FACTORY_BRANCH = 'factory/issue-';
export const TRUNK = 'main';

export function issueNumber(id: string): number {
  if (!/^[1-9]\d{0,9}$/.test(id))
    throw new Error(`#${id.slice(0, 20)} is not a GitHub issue number`);
  return Number(id);
}

export const itemBranch = (id: string): string =>
  `${FACTORY_BRANCH}${issueNumber(id)}`;

export const jobBranch = (job: Job): string =>
  `${itemBranch(job.item.id)}-${job.key}`;

export const commitTitle = (id: string): string =>
  `Factory change for #${issueNumber(id)}`;

export function repositoryParts(repository: string): {
  readonly owner: string;
  readonly name: string;
} {
  const [owner = '', name = ''] = repository.split('/');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository))
    throw new Error('Expected a repository as OWNER/NAME');
  return { owner, name };
}
