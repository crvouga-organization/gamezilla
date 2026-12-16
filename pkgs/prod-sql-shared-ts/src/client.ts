import {
  createEnvelopeKeyPair,
  exportPrivateKey,
  open,
  seal,
  type WebCrypto,
} from './envelope';
import {
  type ProdSqlResult,
  parseProdSqlResult,
  prodSqlRequest,
} from './protocol';
import { PROD_SQL_RUNNER_PUBLIC_KEY } from './runner-key';

export const PROD_SQL_WORKFLOW = 'prod-sql.yml';
export const PROD_SQL_ENVIRONMENT = 'production';
export const PROD_SQL_RUNNER_SECRET = 'PROD_SQL_RUNNER_PRIVATE_KEY';

const FIND_ATTEMPTS = 45;
const FIND_INTERVAL_MS = 2_000;
const FINISH_ATTEMPTS = 200;
const FINISH_INTERVAL_MS = 3_000;

export type Gh = (args: readonly string[], stdin?: string) => Promise<string>;

export type ClientPorts = {
  readonly gh: Gh;
  readonly webCrypto: WebCrypto;
  readonly sleep: (ms: number) => Promise<void>;
  readonly downloadArtifact: (
    repo: string,
    runId: string,
    name: string
  ) => Promise<string>;
  readonly progress: (line: string) => void;
};

export async function requirePushAccess(gh: Gh): Promise<string> {
  const repo = await gh([
    'repo',
    'view',
    '--json',
    'nameWithOwner',
    '--jq',
    '.nameWithOwner',
  ]);
  const push = await gh(['api', `repos/${repo}`, '--jq', '.permissions.push']);
  if (push !== 'true')
    throw new Error(
      `Your gh login cannot push to ${repo}, so it is not authorized to read production.`
    );
  return repo;
}

export async function rotateRunnerKey(
  ports: Pick<ClientPorts, 'gh' | 'webCrypto'>
): Promise<string> {
  const repo = await requirePushAccess(ports.gh);
  const pair = await createEnvelopeKeyPair(ports.webCrypto);
  await ports.gh(
    [
      'secret',
      'set',
      PROD_SQL_RUNNER_SECRET,
      '--env',
      PROD_SQL_ENVIRONMENT,
      '--repo',
      repo,
    ],
    await exportPrivateKey(ports.webCrypto, pair.privateKey)
  );
  return pair.publicKey;
}

async function findRun(
  ports: ClientPorts,
  repo: string,
  requestId: string
): Promise<string> {
  for (let attempt = 0; attempt < FIND_ATTEMPTS; attempt += 1) {
    const id = await ports.gh([
      'run',
      'list',
      '--repo',
      repo,
      '--workflow',
      PROD_SQL_WORKFLOW,
      '--event',
      'workflow_dispatch',
      '--limit',
      '30',
      '--json',
      'databaseId,displayTitle',
      '--jq',
      `.[] | select(.displayTitle | endswith("${requestId}")) | .databaseId`,
    ]);
    if (id !== '') return id;
    await ports.sleep(FIND_INTERVAL_MS);
  }
  throw new Error(
    `The workflow run did not appear. Check that ${PROD_SQL_WORKFLOW} exists on main.`
  );
}

async function waitForRun(
  ports: ClientPorts,
  repo: string,
  runId: string
): Promise<void> {
  for (let attempt = 0; attempt < FINISH_ATTEMPTS; attempt += 1) {
    const state = await ports.gh([
      'run',
      'view',
      runId,
      '--repo',
      repo,
      '--json',
      'status,conclusion',
      '--jq',
      '.status + " " + .conclusion',
    ]);
    const [status, conclusion] = state.split(' ');
    if (status === 'completed' && conclusion === 'success') return;
    if (status === 'completed')
      throw new Error(
        `The workflow run ended as ${conclusion}. See gh run view ${runId} --repo ${repo} --log-failed`
      );
    await ports.sleep(FINISH_INTERVAL_MS);
  }
  throw new Error(`Timed out waiting for run ${runId}.`);
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function queryProduction(
  ports: ClientPorts,
  input: { readonly sql: string; readonly maxRows?: number | undefined }
): Promise<ProdSqlResult> {
  const repo = await requirePushAccess(ports.gh);
  const reply = await createEnvelopeKeyPair(ports.webCrypto);
  const request = prodSqlRequest({ ...input, reply: reply.publicKey });
  const sealed = await seal(
    ports.webCrypto,
    PROD_SQL_RUNNER_PUBLIC_KEY,
    JSON.stringify(request)
  );
  const requestId = hex(ports.webCrypto.getRandomValues(new Uint8Array(12)));
  await ports.gh(
    [
      'workflow',
      'run',
      PROD_SQL_WORKFLOW,
      '--repo',
      repo,
      '--ref',
      'main',
      '--json',
    ],
    JSON.stringify({ request: sealed, request_id: requestId })
  );
  ports.progress(`prod-sql: queued ${requestId}, waiting for the runner…`);
  const runId = await findRun(ports, repo, requestId);
  await waitForRun(ports, repo, runId);
  const result = await ports.downloadArtifact(
    repo,
    runId,
    `prod-sql-${requestId}`
  );
  return parseProdSqlResult(
    await open(ports.webCrypto, reply.privateKey, result)
  );
}
