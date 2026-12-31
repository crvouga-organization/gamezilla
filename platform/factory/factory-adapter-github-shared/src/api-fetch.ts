import { Unavailable } from '@platform/factory-shared/unavailable';
import {
  failure,
  type GitHubApi,
  graphqlData,
  parseBody,
  withPageSize,
} from './api';

export type Send = (url: string, init: RequestInit) => Promise<Response>;

const ORIGIN = 'https://api.github.com/';
const MAX_PAGES = 50;

function nextPage(link: string | null): string | undefined {
  const next = /<([^>]+)>;\s*rel="next"/.exec(link ?? '')?.[1];
  return next?.startsWith(ORIGIN) ? next : undefined;
}

export function fetchApi(token: string, send: Send): GitHubApi {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'software-factory',
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const call = async (method: string, url: string, body?: unknown) => {
    const init = { method, headers, redirect: 'error' as const };
    const response = await send(
      url,
      body === undefined ? init : { ...init, body: JSON.stringify(body) }
    ).catch(() => {
      throw new Unavailable('GitHub connection failed');
    });
    const text = await response.text().catch(() => {
      throw new Unavailable('GitHub answer was interrupted');
    });
    if (!response.ok) throw failure(text, response.status);
    return {
      data: parseBody(text),
      next: nextPage(response.headers.get('link')),
    };
  };
  return {
    rest: async (method, path, body) =>
      (await call(method, `${ORIGIN}${path}`, body)).data,
    async pages(path) {
      const rows: unknown[] = [];
      let url = `${ORIGIN}${withPageSize(path)}`;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const read = await call('GET', url);
        if (!Array.isArray(read.data))
          throw new Unavailable(
            'GitHub answered with a page in an unknown shape'
          );
        rows.push(...read.data);
        if (read.next === undefined) return rows;
        url = read.next;
      }
      throw new Error('Too many pages to read');
    },
    graphql: async (query, variables) =>
      graphqlData(
        (await call('POST', `${ORIGIN}graphql`, { query, variables })).data
      ),
  };
}
