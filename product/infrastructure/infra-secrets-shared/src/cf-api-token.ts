// @io-wall-ok timers network
import { fetchWithRetry } from '@platform/async-shared/fetch-with-retry';
import { wallTimers } from '@platform/clock-shared/wall-timers';
import { cliHttp } from './cli-io';
import { cfHeaders } from './cloudflare';
import type { SecretInput } from './secret';
import { Secret } from './secret';

interface PermissionCheck {
  readonly label: string;
  readonly url: string;
  readonly optionalResource?: true;
}

const NO_ACCOUNTS_ERROR =
  'Token has no accessible accounts — check account scope';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function firstResourceId(
  body: unknown,
  resource: 'accounts' | 'zones'
): string | undefined {
  const result = isRecord(body) ? body['result'] : undefined;
  if (Array.isArray(result)) {
    if (result.length === 0) return undefined;
    const item: unknown = result[0];
    const id = isRecord(item) ? item['id'] : undefined;
    if (typeof id === 'string' && id.trim().length > 0) return id;
  }
  throw new Error(`Cloudflare API returned an invalid list of ${resource}`);
}

function tokenStatus(body: unknown): string | undefined {
  const result = isRecord(body) ? body['result'] : undefined;
  const status = isRecord(result) ? result['status'] : undefined;
  return typeof status === 'string' ? status : undefined;
}

async function probeCfPermission(
  headers: Record<string, string>,
  check: PermissionCheck
): Promise<boolean> {
  const res = await cliHttp.fetch(check.url, { headers });
  await res.body?.cancel();
  if (res.status === 403) return false;
  if (res.status === 404 && check.optionalResource) return true;
  if (!res.ok)
    throw new Error(
      `Cloudflare API returned HTTP ${String(res.status)} for ${check.label}`
    );
  return true;
}

function accountChecks(accountId: string): PermissionCheck[] {
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}`;
  return [
    {
      label:
        'Account Settings Read  (Account permission — wrangler account discovery)',
      url: base,
    },
    {
      label: 'Cloudflare Pages Edit  (Account permission)',
      url: `${base}/pages/projects`,
    },
    {
      label: 'Workers Scripts Edit   (Account permission)',
      url: `${base}/workers/scripts`,
    },
    {
      label:
        'Workers KV Storage Edit (Account permission — wrangler deploy/delete)',
      url: `${base}/storage/kv/namespaces`,
    },
  ];
}

function zoneChecks(zoneId: string): PermissionCheck[] {
  const base = `https://api.cloudflare.com/client/v4/zones/${zoneId}`;
  return [
    {
      label: 'Zone Settings Write    (Zone permission — for redirect rulesets)',
      url: `${base}/rulesets`,
    },
    {
      label:
        'Zone WAF Write         (Zone permission — for WAF custom rules / bot-challenge skip)',
      url: `${base}/rulesets/phases/http_request_firewall_custom/entrypoint`,
      optionalResource: true,
    },
    {
      label:
        'Workers Routes Edit    (Zone permission — for custom domain routing)',
      url: `${base}/workers/routes`,
    },
  ];
}

async function lookupZoneChecks(
  headers: Record<string, string>,
  accountId: string
): Promise<PermissionCheck[]> {
  const zonesRes = await fetchWithRetry(
    `https://api.cloudflare.com/client/v4/zones?account.id=${accountId}&per_page=1`,
    { headers },
    { fetch: cliHttp.fetch, timers: wallTimers }
  );
  if (!zonesRes.ok) {
    await zonesRes.body?.cancel();
    if (zonesRes.status === 403) {
      throw missingPermissionsError([
        'Zone Read              (Zone permission — list zones)',
      ]);
    }
    throw new Error(
      `Cloudflare API returned HTTP ${String(zonesRes.status)} listing zones`
    );
  }
  const zoneId = firstResourceId(await zonesRes.json(), 'zones');
  return zoneId === undefined ? [] : zoneChecks(zoneId);
}

async function probeAccountPermissions(
  headers: Record<string, string>,
  accountId: string
): Promise<string[]> {
  const zones = await lookupZoneChecks(headers, accountId);
  const checks = [...accountChecks(accountId), ...zones];
  const results = await Promise.all(
    checks.map((check) => probeCfPermission(headers, check))
  );
  return checks.filter((_, i) => !results[i]).map((c) => c.label);
}

async function assertTokenActive(
  headers: Record<string, string>
): Promise<void> {
  const res = await fetchWithRetry(
    'https://api.cloudflare.com/client/v4/user/tokens/verify',
    { headers },
    { fetch: cliHttp.fetch, timers: wallTimers }
  );
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`Cloudflare API returned HTTP ${String(res.status)}`);
  }
  const status = tokenStatus(await res.json());
  if (status !== 'active') {
    throw new Error(
      `Token status is "${status ?? 'unknown'}", expected "active"`
    );
  }
}

async function firstAccountId(
  headers: Record<string, string>
): Promise<string> {
  const res = await fetchWithRetry(
    'https://api.cloudflare.com/client/v4/accounts',
    { headers },
    { fetch: cliHttp.fetch, timers: wallTimers }
  );
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(
      `Token cannot list accounts (HTTP ${String(res.status)}) — check permissions`
    );
  }
  const accountId = firstResourceId(await res.json(), 'accounts');
  if (accountId === undefined) throw new Error(NO_ACCOUNTS_ERROR);
  return accountId;
}

function missingPermissionsError(missing: readonly string[]): Error {
  return new Error(
    [
      'Token is missing permissions. Edit at:',
      'https://dash.cloudflare.com/profile/api-tokens',
      '',
      'Missing:',
      ...missing.map((p) => `  - ${p}`),
      '',
      'Tip: start with the "Edit Zone DNS" template, then add:',
      '  Zone: Zone WAF Write, Workers Routes Edit',
      '  Account: Cloudflare Pages Edit, Workers Scripts Edit,',
      '           Workers KV Storage Edit, Workers R2 Storage Edit,',
      '           Account API Tokens Edit, Account Settings Read',
      'Zone Resources → All zones  |  Account Resources → All accounts',
    ].join('\n')
  );
}

async function validateCfApiToken(input: SecretInput): Promise<void> {
  const token = input.secretValue.trim();
  try {
    const headers = cfHeaders(token);
    await assertTokenActive(headers);
    const accountId = await firstAccountId(headers);
    const missing = await probeAccountPermissions(headers, accountId);
    if (missing.length > 0) throw missingPermissionsError(missing);
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Token')) throw e;
    if (e instanceof Error && e.message.startsWith('Cloudflare')) throw e;
    throw new Error(
      `Cloudflare API unreachable: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

export const CLOUDFLARE_API_TOKEN = new Secret({
  name: 'CLOUDFLARE_API_TOKEN',
  hint: [
    'https://dash.cloudflare.com/profile/api-tokens → Create Token',
    'Start with the "Edit Zone DNS" template, then add:',
    '  Zone permissions:    DNS Edit, Zone Settings Write, Zone WAF Write,',
    '                       Workers Routes Edit',
    '  Account permissions: Cloudflare Pages Edit, Workers Scripts Edit,',
    '                       Workers KV Storage Edit, Workers R2 Storage Edit,',
    '                       Account API Tokens Edit, Account Settings Read',
    'Zone Resources: All zones  |  Account Resources: All accounts',
    'R2 Storage Edit creates buckets; Account API Tokens Edit mints S3 keys.',
  ].join('\n'),
  validate: validateCfApiToken,
});
