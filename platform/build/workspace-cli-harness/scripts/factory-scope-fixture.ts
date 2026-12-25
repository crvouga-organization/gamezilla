// @io-wall-ok process
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { listItems } from './workflow-yaml';
import { readYamlFixture, valueAt } from './yaml-fixture';

const HEAD = 'a'.repeat(40);
const scope = valueAt(
  listItems(
    valueAt(
      readYamlFixture(
        join(
          import.meta.dirname,
          '../../../../.github/workflows/factory-scope.yml'
        )
      ),
      'jobs',
      'factory-scope',
      'steps'
    ),
    'scope'
  )[0],
  'with',
  'script'
);
export const checks = Object.fromEntries(
  'correctness requirements security maintainability architecture tests regression performance accessibility integrity complexity scope sideEffects'
    .split(' ')
    .map((key) => [key, 'Fixture evidence for ' + key])
);
export const evidence = {
  schema: 1,
  role: 'general',
  base: 'base',
  head: HEAD,
  checks,
  findings: [],
};
export const review = {
  body: JSON.stringify(evidence),
  user: { id: 2 },
  state: 'APPROVED',
  commit_id: HEAD,
};
export const policy = {
  ...review,
  body: JSON.stringify({
    ...evidence,
    role: 'policy',
    impacts: Object.fromEntries(
      'governance data identity competition interface compatibility recovery blastRadius unknown'
        .split(' ')
        .map((key) => [key, 'Checked impact of ' + key])
    ),
  }),
  user: { id: 3 },
};
export const pr = {
  head: { sha: HEAD },
  base: { sha: 'base' },
  user: { id: 1 },
  commits: 1,
  changed_files: 1,
  number: 1,
};
export const commit = {
  sha: HEAD,
  author: pr.user,
  committer: pr.user,
  commit: { message: 'change' },
};

export function runScope(
  changes: Record<string, unknown>,
  policyId = '3',
  reviewerId = '2'
) {
  if (typeof scope !== 'string') throw new Error('Missing scope check');
  const data = {
    pr,
    current: changes['pr'] ?? pr,
    closing: { totalCount: 0, nodes: [] },
    closingHead: HEAD,
    commits: [commit],
    reviews: [review, policy],
    labels: [{ name: 'allow-governance-change' }],
    files: [{ filename: 'product/profile/profile-client/src/view.tsx' }],
    ...changes,
  };
  const fixture = `
    const data = JSON.parse(process.env.INPUT);
    const context = {repo:{owner:"owner",repo:"project"}, eventName:data.pages ? 'merge_group' : 'pull_request_target',
      payload:{pull_request:data.pr,merge_group:{head_sha:data.pr.head.sha,base_sha:'base'}}};
    const core = {info:()=>{},warning:()=>{},setFailed:msg=>{throw Error(msg)}};
    let reads = 0;
    const github = {
      graphql: async(query,vars)=>{
        if (data.apiError || vars.owner !== 'owner' || vars.repo !== 'project' || vars.number !== 1 ||
          !query.includes('closingIssuesReferences(') || !query.includes('headRefOid') ||
          !query.includes('labels(first: 100)')) throw Error('Invalid closing query');
        return {repository:{pullRequest:{headRefOid:data.closingHead,closingIssuesReferences:data.closing}}};
      },
      rest:{
        pulls:{get:async()=>({data: reads++ ? data.current : data.pr}),listCommits:'commits',listFiles:'files',listReviews:'reviews'},
        issues:{listLabelsOnIssue:'labels'},
        repos:{getContent:async()=>({data:{type:'file', encoding:'base64',content:Buffer.from(data.proposed).toString('base64')}}),compareCommitsWithBasehead:async({page})=>({data:data.pages[page-1]})}
      },
      paginate:async (key,args)=>key==='labels' && args.issue_number===42 ? [{name:'slo-failure'}] : data[key]
    };
    await (async()=>{${scope}})();
  `;
  const result = spawnSync(process.execPath, ['-e', fixture], {
    encoding: 'utf8',
    env: {
      INPUT: JSON.stringify(data),
      REVIEWER: reviewerId,
      POLICY_REVIEWER: policyId,
    },
  });
  if (result.error) throw result.error;
  return result.status;
}
