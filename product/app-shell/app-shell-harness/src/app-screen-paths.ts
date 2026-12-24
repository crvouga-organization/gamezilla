import { buildRouteTable } from '@product/app-root-client/route-table';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { composeSubClients } from '@product/app-module-client/compose-client';

const SIGN_IN_RETURN_PATH = '/sso-callback';
const SAMPLE_VALUE = 'sample';
const PARAMETER = /:[A-Za-z0-9_]+/g;

function concrete(path: string): string {
  return path.replace(PARAMETER, SAMPLE_VALUE);
}

export function appScreenPaths(): readonly string[] {
  const table = buildRouteTable(composeSubClients(APP_SUB_CLIENTS).routes);
  const paths = table
    .map((route) => route.path)
    .filter((path) => path !== SIGN_IN_RETURN_PATH)
    .map(concrete);
  return [...new Set(paths)].sort();
}
