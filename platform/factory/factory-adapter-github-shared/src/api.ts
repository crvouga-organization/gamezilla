import { assert } from '@platform/assert-shared/singleton';
import { jsonField } from '@platform/factory-shared/checked-shape';
import { Unavailable } from '@platform/factory-shared/unavailable';

export type Variables = Readonly<Record<string, string | number | null>>;
export type GitHubApi = {
  readonly rest: (
    method: string,
    path: string,
    body?: unknown
  ) => Promise<unknown>;
  readonly pages: (path: string) => Promise<readonly unknown[]>;
  readonly graphql: (query: string, variables: Variables) => Promise<unknown>;
};

export class Declined extends Error {
  readonly status: number | undefined;
  constructor(message: string, status: number | undefined) {
    assert.ok(
      status === undefined || Number.isInteger(status),
      'An HTTP status is a whole number'
    );
    super(message);
    this.status = status;
  }
}

const TRANSIENT =
  /HTTP (?:408|429|5\d\d)|rate limit|timed out|ETIMEDOUT|ECONNRESET|connect|invalid character '<'|unexpected (?:EOF|end of JSON)/i;
const DETAIL = 300;

export function failure(detail: string, status: number | undefined): Error {
  const shown = detail.trim().slice(0, DETAIL);
  const transient =
    status === 408 ||
    status === 429 ||
    (status !== undefined && status >= 500) ||
    TRANSIENT.test(shown);
  if (transient) return new Unavailable(`GitHub is unavailable: ${shown}`);
  const code = status === undefined ? '' : ` (HTTP ${status})`;
  return new Declined(
    `GitHub rejected the request${code}. Check credentials, permissions and repository state. ${shown}`.trim(),
    status
  );
}

export function parseBody(text: string): unknown {
  try {
    return JSON.parse(text || 'null');
  } catch {
    throw new Unavailable('GitHub answered with text that is not JSON');
  }
}

export function graphqlData(body: unknown): unknown {
  const errors = jsonField(body, 'errors');
  if (Array.isArray(errors) && errors.length > 0)
    throw failure(JSON.stringify(errors[0]), undefined);
  return jsonField(body, 'data');
}

export function withPageSize(path: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}per_page=100`;
}
