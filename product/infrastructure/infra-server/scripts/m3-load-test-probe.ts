import { fieldOf, isJsonRecord } from '@product/infra-server/wire-shape';
import {
  authorization,
  type ServiceToken,
} from '@product/infra-shared/planetscale-backups';
import type { FetchFn, TestTargets } from './m3-load-test-cleanup';

const CF_API = 'https://api.cloudflare.com/client/v4';
const CF_GRAPHQL = `${CF_API}/graphql`;
const PS_API = 'https://api.planetscale.com/v1';

export type ScopeProbeResult = {
  readonly scope: string;
  readonly endpoint: string;
  readonly ok: boolean;
  readonly status: string;
  readonly detail: string;
};

export function formatProbeTable(checks: readonly ScopeProbeResult[]): string {
  return [
    '### M3 zero-spend read-only token-scope probe',
    '',
    'Zero mutations performed ($0 cost). Read probes verify eligibility; write scopes (`POST`/`DELETE`) can only be confirmed during an approved run.',
    '',
    '| Scope | Endpoint | Status | Result | Detail |',
    '| --- | --- | --- | --- | --- |',
    ...checks.map(
      (c) =>
        `| ${c.scope} | \`${c.endpoint}\` | ${c.status} | ${c.ok ? 'pass' : 'FAIL'} | ${c.detail} |`
    ),
    '',
  ].join('\n');
}

function redact(textIn: string, secrets: readonly string[]): string {
  let out = textIn;
  for (const secret of secrets) {
    const trimmed = secret.trim();
    if (trimmed.length === 0) continue;
    out = out.replaceAll(trimmed, '[REDACTED]');
    const encoded = encodeURIComponent(trimmed);
    if (encoded !== trimmed) out = out.replaceAll(encoded, '[REDACTED]');
  }
  return out;
}

async function probeGet(
  fetchFn: FetchFn,
  input: {
    readonly scope: string;
    readonly endpoint: string;
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly secrets: readonly string[];
    readonly describe?: (json: unknown) => string;
  }
): Promise<ScopeProbeResult> {
  try {
    const res = await fetchFn(input.url, { headers: input.headers });
    const raw = await res.text();
    if (!res.ok)
      return {
        scope: input.scope,
        endpoint: input.endpoint,
        ok: false,
        status: `HTTP ${String(res.status)}`,
        detail: redact(raw.slice(0, 120) || 'request denied', input.secrets),
      };
    const detail = input.describe
      ? input.describe(JSON.parse(raw) as unknown)
      : 'accessible';
    return {
      scope: input.scope,
      endpoint: input.endpoint,
      ok: true,
      status: `HTTP ${String(res.status)}`,
      detail: redact(detail, input.secrets),
    };
  } catch (error) {
    return {
      scope: input.scope,
      endpoint: input.endpoint,
      ok: false,
      status: 'ERROR',
      detail: redact(
        error instanceof Error ? error.message : String(error),
        input.secrets
      ),
    };
  }
}

async function probeGraphQl(
  fetchFn: FetchFn,
  accountId: string,
  token: string,
  secrets: readonly string[]
): Promise<ScopeProbeResult> {
  const endpoint = 'POST /graphql (viewer.accounts)';
  if (token.trim().length === 0)
    return {
      scope: 'Cloudflare GraphQL analytics',
      endpoint,
      ok: false,
      status: 'MISSING',
      detail: 'CLOUDFLARE_ANALYTICS_TOKEN not set',
    };
  try {
    const res = await fetchFn(CF_GRAPHQL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query:
          'query($account:string!){ viewer { accounts(filter:{accountTag:$account}) { accountTag } } }',
        variables: { account: accountId },
      }),
    });
    const textBody = await res.text();
    if (!res.ok)
      return {
        scope: 'Cloudflare GraphQL analytics',
        endpoint,
        ok: false,
        status: `HTTP ${String(res.status)}`,
        detail: redact(textBody.slice(0, 120), secrets),
      };
    const parsed = JSON.parse(textBody) as {
      errors?: readonly { message?: string }[];
    };
    if (parsed.errors && parsed.errors.length > 0)
      return {
        scope: 'Cloudflare GraphQL analytics',
        endpoint,
        ok: false,
        status: 'HTTP 200 (GQL error)',
        detail: redact(
          parsed.errors.map((e) => e.message ?? 'error').join('; '),
          secrets
        ),
      };
    return {
      scope: 'Cloudflare GraphQL analytics',
      endpoint,
      ok: true,
      status: `HTTP ${String(res.status)}`,
      detail: 'viewer.accounts query succeeded',
    };
  } catch (error) {
    return {
      scope: 'Cloudflare GraphQL analytics',
      endpoint,
      ok: false,
      status: 'ERROR',
      detail: redact(
        error instanceof Error ? error.message : String(error),
        secrets
      ),
    };
  }
}

function cloudflareProbeRequests(input: {
  readonly fetchFn: FetchFn;
  readonly targets: TestTargets;
  readonly cfToken: string;
  readonly cfAnalyticsToken: string;
  readonly secrets: readonly string[];
}): readonly Promise<ScopeProbeResult>[] {
  const { fetchFn, targets, cfToken, cfAnalyticsToken, secrets } = input;
  const cfHeaders = {
    Authorization: `Bearer ${cfToken}`,
    Accept: 'application/json',
  };
  const part = encodeURIComponent;
  const acct = `/accounts/${part(targets.accountId)}`;
  return [
    probeGet(fetchFn, {
      scope: 'Cloudflare account read',
      endpoint: `GET ${acct}`,
      url: `${CF_API}${acct}`,
      headers: cfHeaders,
      secrets,
    }),
    probeGet(fetchFn, {
      scope: `Cloudflare zone read (${targets.zoneName})`,
      endpoint: 'GET /zones?name=<zone>',
      url: `${CF_API}/zones?account.id=${part(targets.accountId)}&name=${part(targets.zoneName)}`,
      headers: cfHeaders,
      secrets,
      describe: (json) => {
        const res = fieldOf(json, 'result');
        return `matched ${String(Array.isArray(res) ? res.length : 0)} zone(s)`;
      },
    }),
    probeGet(fetchFn, {
      scope: 'Cloudflare Workers scripts read',
      endpoint: `GET ${acct}/workers/scripts`,
      url: `${CF_API}${acct}/workers/scripts`,
      headers: cfHeaders,
      secrets,
    }),
    probeGet(fetchFn, {
      scope: 'Cloudflare Workers custom domains read',
      endpoint: `GET ${acct}/workers/domains`,
      url: `${CF_API}${acct}/workers/domains`,
      headers: cfHeaders,
      secrets,
    }),
    probeGet(fetchFn, {
      scope: 'Cloudflare Hyperdrive configs read',
      endpoint: `GET ${acct}/hyperdrive/configs`,
      url: `${CF_API}${acct}/hyperdrive/configs`,
      headers: cfHeaders,
      secrets,
    }),
    probeGraphQl(fetchFn, targets.accountId, cfAnalyticsToken, secrets),
  ];
}

function planetScaleProbeRequests(
  fetchFn: FetchFn,
  targets: TestTargets,
  psToken: ServiceToken,
  secrets: readonly string[]
): readonly Promise<ScopeProbeResult>[] {
  const psHeaders = {
    Authorization: authorization(psToken),
    Accept: 'application/json',
  };
  const part = encodeURIComponent;
  const dbPath = `/organizations/${part(targets.organization)}/databases/${part(targets.database)}`;
  return [
    probeGet(fetchFn, {
      scope: 'PlanetScale organization read',
      endpoint: `GET /organizations/${targets.organization}`,
      url: `${PS_API}/organizations/${part(targets.organization)}`,
      headers: psHeaders,
      secrets,
    }),
    probeGet(fetchFn, {
      scope: 'PlanetScale database read',
      endpoint: `GET ${dbPath}`,
      url: `${PS_API}${dbPath}`,
      headers: psHeaders,
      secrets,
    }),
    probeGet(fetchFn, {
      scope: 'PlanetScale branches list',
      endpoint: `GET ${dbPath}/branches`,
      url: `${PS_API}${dbPath}/branches`,
      headers: psHeaders,
      secrets,
      describe: (json) => {
        const data = fieldOf(json, 'data');
        const listData = Array.isArray(data) ? data : [];
        const collision = listData.some(
          (row) => isJsonRecord(row) && row['name'] === targets.branch
        );
        return `count=${String(listData.length)}, collision=${String(collision)}`;
      },
    }),
    probeGet(fetchFn, {
      scope: 'PlanetScale main branch eligibility',
      endpoint: `GET ${dbPath}/branches/main`,
      url: `${PS_API}${dbPath}/branches/main`,
      headers: psHeaders,
      secrets,
      describe: (json) => `ready=${String(fieldOf(json, 'ready'))}`,
    }),
    probeGet(fetchFn, {
      scope: 'PlanetScale backups metadata read',
      endpoint: `GET ${dbPath}/branches/main/backups?per_page=1`,
      url: `${PS_API}${dbPath}/branches/main/backups?per_page=1`,
      headers: psHeaders,
      secrets,
    }),
  ];
}

export async function runReadOnlyScopeProbe(
  fetchFn: FetchFn,
  targets: TestTargets,
  creds: {
    readonly cfToken: string;
    readonly cfAnalyticsToken: string;
    readonly psToken: ServiceToken;
  }
): Promise<readonly ScopeProbeResult[]> {
  const secrets = [
    creds.cfToken,
    creds.cfAnalyticsToken,
    creds.psToken.id,
    creds.psToken.token,
    authorization(creds.psToken),
  ];
  return Promise.all([
    ...cloudflareProbeRequests({
      fetchFn,
      targets,
      cfToken: creds.cfToken,
      cfAnalyticsToken: creds.cfAnalyticsToken,
      secrets,
    }),
    ...planetScaleProbeRequests(fetchFn, targets, creds.psToken, secrets),
  ]);
}
