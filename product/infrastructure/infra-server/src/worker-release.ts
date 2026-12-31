import {
  type Guard,
  list,
  num,
  parseShape,
  shape,
  text,
} from './wire-shape.ts';

export type WranglerResult = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly output: readonly Readonly<Record<string, unknown>>[];
};

export type ReleasePorts = {
  readonly wrangler: (args: readonly string[]) => Promise<WranglerResult>;
  readonly log: (line: string) => void;
};

export type ReleaseRequest = {
  readonly workerName: string;
  readonly config: string;
  readonly secretsFile?: string;
  readonly message: string;
};

const PENDING_MIGRATION = /pending Durable Object migration/i;
const VERSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Traffic = { readonly version_id: string; readonly percentage: number };
type Deployment = { readonly versions: readonly Traffic[] };

const isDeploymentStatus: Guard<Deployment> = shape({
  versions: list(shape({ version_id: text, percentage: num })),
});

function failure(label: string, result: WranglerResult): Error {
  const detail = (result.stderr || result.stdout).trim().split('\n').slice(-5);
  return new Error(
    `wrangler ${label} failed (exit ${String(result.exitCode)}): ${detail.join(' | ')}`
  );
}

function liveVersion(deployment: Deployment): string | undefined {
  const top = [...deployment.versions].sort(
    (a, b) => b.percentage - a.percentage
  )[0];
  return top?.version_id;
}

function parseJson<T>(label: string, text: string, guard: Guard<T>): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`wrangler ${label} printed no JSON: ${text.slice(0, 200)}`);
  }
  return parseShape(guard, parsed, `wrangler ${label} output`);
}

export async function currentVersionId(
  ports: ReleasePorts,
  workerName: string
): Promise<string | undefined> {
  const args = ['deployments', 'status', '--name', workerName, '--json'];
  const result = await ports.wrangler(args);
  if (result.exitCode !== 0) {
    if (/has no deployments|does not exist|10007/i.test(result.stderr))
      return undefined;
    throw failure('deployments status', result);
  }
  return liveVersion(
    parseJson('deployments status', result.stdout, isDeploymentStatus)
  );
}

function outputVersionId(
  result: WranglerResult,
  type: 'version-upload' | 'deploy'
): string {
  const entry = result.output.find((e) => e['type'] === type);
  const id = entry?.['version_id'];
  if (typeof id !== 'string' || !VERSION_ID.test(id)) {
    throw new Error(`wrangler wrote no ${type} version id`);
  }
  return id;
}

function secretsArgs(request: ReleaseRequest): readonly string[] {
  return request.secretsFile === undefined
    ? []
    : ['--secrets-file', request.secretsFile];
}

export type Upload =
  | { readonly mode: 'version'; readonly versionId: string }
  | { readonly mode: 'migration' };

export async function uploadVersion(
  ports: ReleasePorts,
  request: ReleaseRequest
): Promise<Upload> {
  const upload = await ports.wrangler([
    'versions',
    'upload',
    '--config',
    request.config,
    ...secretsArgs(request),
    '--message',
    request.message,
  ]);
  if (upload.exitCode === 0) {
    return {
      mode: 'version',
      versionId: outputVersionId(upload, 'version-upload'),
    };
  }
  if (!PENDING_MIGRATION.test(`${upload.stderr}\n${upload.stdout}`)) {
    throw failure('versions upload', upload);
  }
  ports.log('This Worker needs a separate Durable Object migration.');
  return { mode: 'migration' };
}
