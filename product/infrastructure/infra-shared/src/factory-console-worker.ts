import {
  PRODUCT,
  type ProductIdentity,
} from '@product/product-identity-shared/product-identity';
import type { WranglerConfig } from './wrangler';

export type ConsoleAccess = {
  readonly issuer: string;
  readonly audience: string;
};
export type ConsoleWorkerInput = {
  readonly repository: string;
  readonly access?: ConsoleAccess | undefined;
};

export const CONSOLE_APP = 'apps/factory-console';
export const CONSOLE_CONFIG = `${CONSOLE_APP}/.cache/wrangler.json`;
const ENTRY =
  'platform/build/workspace-cli-harness/scripts/factory/entry/console-worker.ts';

export function consoleWorkerName(identity: ProductIdentity = PRODUCT): string {
  return `${identity.technical.namespace}-factory-console`;
}

export function consoleAccess(
  issuer: string | undefined,
  audience: string | undefined
): ConsoleAccess | undefined {
  if (!issuer && !audience) return undefined;
  if (!issuer || !audience || !/^https:\/\/[a-z0-9.-]+$/.test(issuer))
    throw new Error(
      'Edge sign-in needs both an https issuer without a path and an audience'
    );
  return { issuer, audience };
}

export function consoleWorkerConfig(
  input: ConsoleWorkerInput,
  identity: ProductIdentity = PRODUCT
): WranglerConfig {
  const { repository, access } = input;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository))
    throw new Error('The console needs the repository as owner/name');
  return {
    name: consoleWorkerName(identity),
    main: `../../../${ENTRY}`,
    compatibility_date: '2026-09-21',
    compatibility_flags: ['nodejs_compat'],
    workers_dev: false,
    preview_urls: false,
    vars: {
      FACTORY_REPO: repository,
      ...(access === undefined
        ? {}
        : { ACCESS_ISSUER: access.issuer, ACCESS_AUDIENCE: access.audience }),
    },
    assets: {
      directory: './dist',
      binding: 'ASSETS',
      not_found_handling: 'single-page-application',
      run_worker_first: ['/api', '/api/*'],
    },
    observability: { logs: { enabled: true, invocation_logs: true } },
  };
}

export function consoleWorkerSecrets(
  values: Readonly<Record<string, string | undefined>>
): Readonly<Record<string, string>> {
  const named: readonly (readonly [string, string | undefined])[] = [
    ['GITHUB_TOKEN', values['FACTORY_CONSOLE_GITHUB_TOKEN']],
    ['CONSOLE_TOKEN', values['FACTORY_CONSOLE_TOKEN']],
  ];
  return Object.fromEntries(
    named.flatMap(([name, value]) => (value ? [[name, value]] : []))
  );
}
