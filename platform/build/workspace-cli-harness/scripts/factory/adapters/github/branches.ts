import { arrayOf, checked, isString, objectOf } from '../../../checked-shape';
import { type Allow, MAX_CHANGES } from '../../domain/edit-policy';
import { InvalidProposal } from '../../domain/invalid-proposal';
import type { Job } from '../../domain/work';
import type { Branches } from '../../ports/work';
import type { GitHubApi } from './api';
import { commitTitle, jobBranch } from './naming';

const hasSha = objectOf({ sha: isString });
const isCommitTree = objectOf({ tree: hasSha });
const isRefs = arrayOf(objectOf({ ref: isString, object: hasSha }));
const isCommit = objectOf({
  parents: arrayOf(hasSha),
  commit: objectOf({ message: isString }),
  files: arrayOf(objectOf({ filename: isString, status: isString })),
});

function expected(job: Job, value: unknown, allow: Allow): boolean {
  if (!isCommit(value)) return false;
  const { parents, commit, files } = value;
  return (
    parents.length === 1 &&
    parents[0]?.sha === job.base &&
    commit.message === commitTitle(job.item.id) &&
    files.length > 0 &&
    files.length <= MAX_CHANGES &&
    files.every(
      ({ filename, status }) =>
        allow(filename) && ['added', 'modified'].includes(status)
    )
  );
}

export function branches(
  api: GitHubApi,
  repository: string,
  allow: Allow,
  stop: () => Promise<boolean>
): Branches {
  const at = (path: string) => `repos/${repository}/${path}`;
  const sha = async (path: string, body: unknown) =>
    checked(hasSha, await api.rest('POST', at(path), body), 'the saved object')
      .sha;
  return {
    async save(job, changes) {
      const base = checked(
        isCommitTree,
        await api.rest('GET', at(`git/commits/${job.base}`)),
        'the base commit'
      );
      const tree = await sha('git/trees', {
        base_tree: base.tree.sha,
        tree: changes.map((change) => ({
          ...change,
          mode: '100644',
          type: 'blob',
        })),
      });
      const commit = await sha('git/commits', {
        message: commitTitle(job.item.id),
        parents: [job.base],
        tree,
      });
      if (await stop()) return undefined;
      const branch = jobBranch(job);
      await api.rest('POST', at('git/refs'), {
        ref: `refs/heads/${branch}`,
        sha: commit,
      });
      return branch;
    },
    async existing(job) {
      const branch = jobBranch(job);
      const found = checked(
        isRefs,
        await api.pages(at(`git/matching-refs/heads/${branch}`)),
        'the saved branches'
      ).find((entry) => entry.ref === `refs/heads/${branch}`);
      if (!found) return undefined;
      const commit = await api.rest('GET', at(`commits/${found.object.sha}`));
      if (!expected(job, commit, allow))
        throw new InvalidProposal('Unexpected branch contents');
      return branch;
    },
  };
}
