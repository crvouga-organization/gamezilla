import {
  arrayOf,
  checked,
  isAny,
  isSafeInteger,
  isString,
  jsonField,
  objectOf,
  optional,
} from '@platform/factory-shared/checked-shape';
import type { PullRequests } from '@platform/factory-shared/operations-ports';
import type { GitHubApi } from './api';
import { issueNumber, repositoryParts } from './naming';

const LIST = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){
pullRequests(states:OPEN,first:100,orderBy:{field:CREATED_AT,direction:DESC}){nodes{
id number title url headRefName createdAt autoMergeRequest{enabledAt}}}}}`;
const FIND = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){
pullRequest(number:$number){id}}}`;
const ENABLE = `mutation($id:ID!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:SQUASH}){
pullRequest{number}}}`;
const DISABLE = `mutation($id:ID!){disablePullRequestAutoMerge(input:{pullRequestId:$id}){
pullRequest{number}}}`;

const isNodes = arrayOf(
  objectOf({
    id: isString,
    number: isSafeInteger,
    title: isString,
    url: isString,
    headRefName: isString,
    createdAt: isString,
    autoMergeRequest: optional(isAny),
  })
);

export function requests(
  api: GitHubApi,
  repository: string,
  branchPrefix: string
): PullRequests {
  const target = repositoryParts(repository);
  const handles = new Map<string, string>();
  const handle = async (id: string): Promise<string> => {
    const known = handles.get(id);
    if (known !== undefined) return known;
    const data = await api.graphql(FIND, {
      ...target,
      number: issueNumber(id),
    });
    const found = jsonField(
      jsonField(jsonField(data, 'repository'), 'pullRequest'),
      'id'
    );
    if (typeof found !== 'string' || !found)
      throw new Error(`Pull request #${id} was not found`);
    return found;
  };
  return {
    async list() {
      const data = await api.graphql(LIST, target);
      const nodes = checked(
        isNodes,
        jsonField(
          jsonField(jsonField(data, 'repository'), 'pullRequests'),
          'nodes'
        ),
        'the open pull requests'
      );
      return nodes.map((node) => {
        handles.set(String(node.number), node.id);
        return {
          id: String(node.number),
          title: node.title,
          url: node.url,
          branch: node.headRefName,
          createdAt: node.createdAt,
          autoMerge:
            node.autoMergeRequest !== undefined &&
            node.autoMergeRequest !== null,
          author: node.headRefName.startsWith(branchPrefix)
            ? 'factory'
            : 'person',
        };
      });
    },
    async enableAutoMerge(id) {
      await api.graphql(ENABLE, { id: await handle(id) });
    },
    async disableAutoMerge(id) {
      await api.graphql(DISABLE, { id: await handle(id) });
    },
  };
}
