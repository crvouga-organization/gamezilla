// @io-wall-ok environment
import { assert } from '@platform/assert-shared/singleton';

export type DatabaseUrlPolicyOptions = {
  readonly productionHostnames?: readonly string[];
};

export function productionDatabaseUrlTigerExceptionEnabled(): boolean {
  return process.env['ALLOW_PRODUCTION_DATABASE_URL'] === '1';
}

export function assertNonProductionSecretsEnv(
  secretsEnv: string,
  productionEnvs: readonly string[]
): void {
  if (secretsEnv.length > 0 && !productionEnvs.includes(secretsEnv)) return;
  assert.fail(
    'Tiger invariant: local / development database access requires a non-production secrets env. ' +
      `Got ${secretsEnv.length > 0 ? JSON.stringify(secretsEnv) : 'empty'} ` +
      `(production: ${productionEnvs.join(', ') || 'none'}). ` +
      'Set SECRETS_ENV to a non-production environment or run secrets-run.',
    { secretsEnv, productionEnvs }
  );
}

export function normalizeDatabaseUrlForCompare(url: string): string {
  const parsed = new URL(url);
  const host = databaseHostname(parsed);
  const database = decodeURIComponent(parsed.pathname);
  return `postgresql://${host}:${parsed.port || '5432'}/${encodeURIComponent(database.slice(1))}`;
}

function normalizeHostname(hostname: string): string {
  return decodeURIComponent(hostname).toLowerCase().replace(/\.$/, '');
}

function databaseHostname(parsed: URL): string {
  return normalizeHostname(parsed.hostname);
}

function isPostgresWireUrl(url: string): boolean {
  return url.startsWith('postgres://') || url.startsWith('postgresql://');
}

function assertValidDevPostgresWireUrl(
  url: string,
  context: Record<string, unknown>
): void {
  assert.nonEmptyString(
    url,
    'DATABASE_URL must be a non-empty string',
    context
  );
  if (!isPostgresWireUrl(url)) {
    assert.fail(
      'Tiger invariant: DATABASE_URL must be a postgres:// or postgresql:// wire URL',
      context
    );
  }
}

function parsePostgresHostname(
  url: string,
  context: Record<string, unknown>
): string {
  let hostname = '';
  assert.notThrows(
    () => {
      hostname = new URL(url).hostname;
    },
    'DATABASE_URL must parse as a URL',
    context
  );
  return normalizeHostname(hostname);
}

function assertHostnameNotProductionOnly(
  hostname: string,
  productionHostnames: readonly string[],
  context: Record<string, unknown>
): void {
  for (const denied of productionHostnames) {
    if (hostname === denied.toLowerCase().replace(/\.$/, '')) {
      assert.fail(
        'Tiger invariant: DATABASE_URL hostname is listed as production-only',
        { ...context, hostname, deniedHostname: denied }
      );
    }
  }
}

function assertDiffersFromProductionUrls(
  url: string,
  prodUrls: readonly string[],
  context: Record<string, unknown>
): void {
  const normalized = normalizeDatabaseUrlForCompare(url);
  for (const prodUrl of prodUrls) {
    if (!isPostgresWireUrl(prodUrl)) continue;
    if (normalized === normalizeDatabaseUrlForCompare(prodUrl)) {
      assert.fail(
        'Tiger invariant: DATABASE_URL matches a production `DATABASE_URL`. ' +
          'Non-deploy contexts must use a non-production secrets env only. ' +
          'If intentional, set ALLOW_PRODUCTION_DATABASE_URL=1.',
        context
      );
    }
  }
}

export async function assertNonProdDatabaseUrl(
  url: string,
  context: Record<string, unknown> = {},
  options?: {
    readonly productionUrls?: readonly string[];
    readonly productionHostnames?: readonly string[];
  }
): Promise<void> {
  if (productionDatabaseUrlTigerExceptionEnabled()) return;

  const productionHostnames = options?.productionHostnames ?? [];
  assertValidDevPostgresWireUrl(url, context);
  assertHostnameNotProductionOnly(
    parsePostgresHostname(url, context),
    productionHostnames,
    context
  );

  assertDiffersFromProductionUrls(url, options?.productionUrls ?? [], context);
}

function assertExplicitDatabase(url: string, name: string): void {
  const parsed = URL.parse(url);
  if (
    !isPostgresWireUrl(url) ||
    parsed === null ||
    !parsed.hostname ||
    parsed.hostname.includes(',') ||
    parsed.pathname.length < 2 ||
    parsed.pathname.slice(1).includes('/') ||
    parsed.hash
  ) {
    assert.fail(
      `db:wipe:dev requires an explicit PostgreSQL host and database in ${name}`
    );
  }
  for (const option of parsed.searchParams.keys()) {
    if (
      [
        'host',
        'hostaddr',
        'port',
        'database',
        'dbname',
        'service',
        'connectionstring',
      ].includes(option.toLowerCase())
    ) {
      assert.fail(`db:wipe:dev refuses connection target overrides in ${name}`);
    }
  }
}

export function assertDevelopmentWipeTarget(
  url: string,
  options: {
    readonly secretsEnv: string;
    readonly productionEnvs: readonly string[];
    readonly productionUrl: string | undefined;
    readonly productionHostnames: readonly string[];
  }
): void {
  const { secretsEnv, productionEnvs, productionHostnames } = options;
  assertNonProductionSecretsEnv(secretsEnv, productionEnvs);
  if (productionDatabaseUrlTigerExceptionEnabled()) {
    assert.fail(
      'db:wipe:dev refuses ALLOW_PRODUCTION_DATABASE_URL=1. Wiping production is never allowed.'
    );
  }
  if (productionEnvs.length !== 1) {
    assert.fail(
      'db:wipe:dev requires an independent URL for each production environment.'
    );
  }
  const productionUrl = options.productionUrl?.trim() ?? '';
  assertExplicitDatabase(productionUrl, 'PRODUCTION_DATABASE_URL');
  assertExplicitDatabase(url, 'DATABASE_URL');
  const context = { surface: 'api:wipe-dev', secretsEnv };
  assertHostnameNotProductionOnly(
    parsePostgresHostname(url, context),
    productionHostnames,
    context
  );
  assertDiffersFromProductionUrls(url, [productionUrl], context);
}
