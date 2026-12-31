import type { Job } from '@platform/factory-shared/work';

export function issueNumber(id: string): number {
  if (!/^[1-9]\d{0,9}$/.test(id))
    throw new Error(`#${id.slice(0, 20)} is not a GitHub issue number`);
  return Number(id);
}

export const itemBranch = (prefix: string, id: string): string =>
  `${prefix}${issueNumber(id)}`;

export function branchItem(prefix: string, branch: string): string | undefined {
  if (!branch.startsWith(prefix)) return undefined;
  return /^([1-9]\d{0,9})-/.exec(branch.slice(prefix.length))?.[1];
}

export const jobBranch = (prefix: string, job: Job): string =>
  `${itemBranch(prefix, job.item.id)}-${job.key}`;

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
