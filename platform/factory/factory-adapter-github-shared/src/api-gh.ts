import type { Spawn } from '@platform/factory-shared/host-ports';
import { Unavailable } from '@platform/factory-shared/unavailable';
import {
  failure,
  type GitHubApi,
  graphqlData,
  parseBody,
  withPageSize,
} from './api';

function statusIn(detail: string): number | undefined {
  const found = /HTTP (\d{3})\b/.exec(detail)?.[1];
  return found === undefined ? undefined : Number(found);
}

function flatPages(value: unknown): readonly unknown[] {
  if (!Array.isArray(value) || !value.length || !value.every(Array.isArray))
    throw new Unavailable('GitHub answered with pages in an unknown shape');
  return value.flat();
}

export function ghApi(spawn: Spawn): GitHubApi {
  const call = (args: readonly string[], input?: string): string => {
    const result = spawn('gh', ['api', ...args], input);
    if (result.status === 0) return result.stdout;
    const detail = result.stderr || result.stdout;
    if (result.status === null)
      throw new Unavailable(
        `gh did not finish: ${detail.trim().slice(0, 300)}`
      );
    throw failure(detail, statusIn(detail));
  };
  return {
    rest: async (method, path, body) =>
      parseBody(
        body === undefined
          ? call([path, '--method', method])
          : call(
              [path, '--method', method, '--input', '-'],
              JSON.stringify(body)
            )
      ),
    pages: async (path) =>
      flatPages(parseBody(call(['--paginate', '--slurp', withPageSize(path)]))),
    graphql: async (query, variables) =>
      graphqlData(
        parseBody(
          call(
            ['graphql', '--input', '-'],
            JSON.stringify({ query, variables })
          )
        )
      ),
  };
}
