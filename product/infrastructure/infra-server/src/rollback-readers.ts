// @io-wall-ok timers
import type { CloudflareCall } from '../scripts/rollback.ts';
import {
  type Deployment,
  deploymentsOf,
  latestDeployment,
  requireSameDeployment,
} from './cloudflare-wire.ts';
import { COMMIT_SHA, isRollbackMessage } from './promotion.ts';
import { githubRelation, sendReleaseRequest } from './release-context.ts';
import {
  dict,
  fieldOf,
  type Infer,
  list,
  literal,
  nonEmptyText,
  optional,
  parseShape,
  shape,
} from './wire-shape.ts';

const baseline = 'b2defd89c8e8b9b8862edebdc0475176e99916f4';
const ledger = shape({
  protocol: optional(literal(4)),
  mutations: list(nonEmptyText),
  queries: list(nonEmptyText),
  fingerprints: optional(dict(nonEmptyText)),
  editions: optional(list(nonEmptyText)),
});
type Ledger = Infer<typeof ledger>;
type Read = (commit: string) => Promise<unknown>;

function contracts(raw: unknown) {
  const parsed = parseShape(ledger, raw, 'rollback reader manifest');
  if (!parsed.mutations.length || !parsed.queries.length)
    throw new Error('Empty rollback reader manifest');
  if (parsed.protocol === 4 && (!parsed.fingerprints || !parsed.editions))
    throw new Error('Incomplete rollback reader manifest');
  return parsed;
}

function fingerprint(manifest: Ledger, key: string) {
  const identity = manifest.fingerprints?.[key];
  if (manifest.protocol === 4 && !identity)
    throw new Error('Missing rollback contract identity for ' + key);
  return identity;
}

function requireContract(
  source: Ledger,
  target: Ledger,
  field: 'queries' | 'mutations'
) {
  const supported = new Set(target[field]);
  for (const name of source[field]) {
    const key = field + ':' + name;
    const expected = fingerprint(source, key);
    const actual = fingerprint(target, key);
    if (!supported.has(name) || (expected && actual && expected !== actual))
      throw new Error('Missing compatible rollback reader for ' + key);
    if (!actual && name.includes('@'))
      throw new Error('Missing rollback contract identity for ' + key);
  }
}

function requireReaders(source: Ledger, target: Ledger) {
  requireContract(source, target, 'mutations');
  requireContract(source, target, 'queries');
  for (const edition of source.editions ?? []) {
    if (!target.editions?.includes(edition))
      throw new Error('Missing rollback rules for ' + edition);
  }
}

export async function readRollbackLedger(
  commit: string,
  repository: string,
  token: string
) {
  if (!COMMIT_SHA.test(commit)) throw new Error('Missing rollback commit');
  const response = await sendReleaseRequest(
    'https://api.github.com/repos/' +
      repository +
      '/contents/apps/api/contract-manifest.json?ref=' +
      commit,
    {
      headers: {
        authorization: 'Bearer ' + token,
        accept: 'application/vnd.github.raw+json',
      },
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) throw new Error('Unavailable rollback reader manifest');
  const result = contracts(await response.json());
  if (!result.protocol) {
    const relation = await githubRelation(repository, token)(baseline, commit);
    if (relation !== 'ahead' && relation !== 'identical')
      throw new Error('Unsupported legacy rollback version');
  }
  return result;
}

function resolvedCommits(history: readonly Deployment[], body: unknown) {
  const versions = fieldOf(body, 'versions');
  if (!Array.isArray(versions) || versions.length !== 1)
    throw new Error('Invalid rollback destination');
  const target = fieldOf(versions[0], 'version_id');
  const full = history.filter(
    (d) =>
      d.versions.length === 1 &&
      COMMIT_SHA.test(d.annotations?.['workers/message'] ?? '')
  );
  const latest = latestDeployment(full)?.annotations?.['workers/message'];
  const candidates = new Set(
    full
      .filter((d) => d.versions[0]?.version_id === target)
      .map((d) => d.annotations?.['workers/message'])
  );
  const [prior] = candidates;
  if (!latest || !prior || candidates.size !== 1)
    throw new Error('Unattributed rollback destination');
  return { latest, prior };
}

export function protectRollback(
  call: CloudflareCall,
  read: Read
): CloudflareCall {
  let observed: { path: string; value: unknown } | undefined;
  return async (method, path, body) => {
    if (
      method === 'POST' &&
      (path.endsWith('?force=true') ||
        isRollbackMessage(
          String(fieldOf(fieldOf(body, 'annotations'), 'workers/message'))
        ))
    ) {
      if (!observed || path !== observed.path + '?force=true')
        throw new Error('Missing rollback history');
      const history = deploymentsOf(observed.value);
      const { latest, prior } = resolvedCommits(history, body);
      const [source, target] = await Promise.all([read(latest), read(prior)]);
      requireReaders(contracts(source), contracts(target));
      const fresh = deploymentsOf(await call('GET', observed.path));
      requireSameDeployment(latestDeployment(fresh), latestDeployment(history));
    }
    const value = await call(method, path, body);
    if (method === 'GET' && path.endsWith('/deployments'))
      observed = { path, value };
    return value;
  };
}
