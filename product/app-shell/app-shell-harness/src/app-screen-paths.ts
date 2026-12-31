import { composeSubClients } from '@product/app-module-client/compose-client';
import { buildRouteTable } from '@product/app-root-client/route-table';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';

const LEADS_ELSEWHERE: ReadonlySet<string> = new Set([
  '/sso-callback',
  '/play',
]);
const SAMPLE_VALUE = 'sample';
const PARAMETER = /:[A-Za-z0-9_]+/g;

function concrete(path: string): string {
  return path.replace(PARAMETER, SAMPLE_VALUE);
}

export function appScreenPaths(): readonly string[] {
  const table = buildRouteTable(composeSubClients(APP_SUB_CLIENTS).routes);
  const paths = table
    .map((route) => route.path)
    .filter((path) => !LEADS_ELSEWHERE.has(path))
    .map(concrete);
  return [...new Set(paths)].sort();
}
