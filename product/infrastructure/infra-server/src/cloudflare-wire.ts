import { createHash } from 'node:crypto';
import { COMMIT_SHA, versionAnnotation } from './promotion.ts';
import {
  dict,
  fieldOf,
  type Infer,
  list,
  nonEmptyText,
  num,
  optional,
  parseShape,
  shape,
  text,
} from './wire-shape.ts';

export function sha256(input: Uint8Array | string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

const releaseInputs = shape({
  worker: isDigest,
  assets: isDigest,
  manifest: isDigest,
  configuration: isDigest,
});

const buildMaterials = shape({
  lockfile: isDigest,
  toolchain: isDigest,
  archiveTool: isDigest,
  productIdentity: isDigest,
  workflow: isDigest,
  wrangler: isDigest,
  bun: nonEmptyText,
  platform: nonEmptyText,
});

export function artifactDigest(inputs: Infer<typeof releaseInputs>): string {
  return sha256(
    JSON.stringify([
      inputs.worker,
      inputs.assets,
      inputs.configuration,
      inputs.manifest,
    ])
  );
}

const VERSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function verifiedVersions(data: unknown, commit: string) {
  const upload = fieldOf(data, 'upload');
  const version = fieldOf(upload, 'versionId');
  const previous = fieldOf(data, 'previous');
  if (
    !COMMIT_SHA.test(commit) ||
    fieldOf(data, 'message') !== commit ||
    fieldOf(upload, 'mode') !== 'version' ||
    typeof version !== 'string' ||
    !VERSION_ID.test(version) ||
    typeof previous !== 'string' ||
    !VERSION_ID.test(previous) ||
    previous === version
  ) {
    throw new Error(
      'Upload record does not identify a Worker version built for this commit'
    );
  }
  return { version, previous };
}

export function releaseTarget(
  record: Uint8Array,
  digest: string,
  commit: string
) {
  if (sha256(record) !== digest) throw new Error('Wrong release handoff');
  const data: unknown = JSON.parse(new TextDecoder().decode(record));
  const { version } = verifiedVersions(data, commit);
  const artifact = fieldOf(data, 'artifact');
  if (!isDigest(artifact))
    throw new Error('Missing immutable artifact identity');
  return { versionId: version, artifact };
}

const component = shape({
  input: isDigest,
  digest: isDigest,
  commit: (value: unknown): value is string =>
    typeof value === 'string' && COMMIT_SHA.test(value),
});
const releaseComponents = shape({ web: component, api: component });

export function verifiedUpload(
  record: Uint8Array,
  digest: string,
  commit: string
) {
  if (sha256(record) !== digest) {
    throw new Error('Release upload record digest mismatch');
  }
  const data: unknown = JSON.parse(new TextDecoder().decode(record));
  const { version, previous } = verifiedVersions(data, commit);
  const files = fieldOf(data, 'files');
  const artifact = fieldOf(data, 'artifact');
  const materials = fieldOf(data, 'materials');
  const components = fieldOf(data, 'components');
  if (
    !releaseInputs(files) ||
    !buildMaterials(materials) ||
    artifact !== artifactDigest(files)
  )
    throw new Error('Invalid release artifact or build materials');
  if (
    components !== undefined &&
    (!releaseComponents(components) ||
      components.web.digest !== files.assets ||
      components.api.digest !== files.worker)
  )
    throw new Error('Invalid component provenance');
  return {
    versionId: version,
    previous,
    artifact,
    manifest: files.manifest,
    materials,
  };
}

const deploymentVersion = shape({ version_id: text, percentage: num });

const deployment = shape({
  created_on: text,
  versions: list(deploymentVersion),
  annotations: optional(dict(text)),
});

export type Deployment = Infer<typeof deployment>;

const deploymentsResponse = shape({
  deployments: list(deployment),
});

export function deploymentsOf(response: unknown): readonly Deployment[] {
  const { deployments } = parseShape(
    deploymentsResponse,
    response,
    'Cloudflare deployments'
  );
  const timestamps = new Set<number>();
  for (const entry of deployments) {
    const time = Date.parse(entry.created_on);
    if (timestamps.has(time))
      throw new Error('Ambiguous Cloudflare deployment chronology');
    timestamps.add(time);
    const ids = new Set(entry.versions.map((version) => version.version_id));
    const total = entry.versions.reduce(
      (sum, version) => sum + version.percentage,
      0
    );
    if (
      !Number.isFinite(time) ||
      ids.size !== entry.versions.length ||
      entry.versions.some(
        (version) => !version.version_id || !(version.percentage > 0)
      ) ||
      !Number.isFinite(total) ||
      Math.abs(total - 100) > 0.000001
    )
      throw new Error('Invalid Cloudflare deployment history');
  }
  return deployments.map((entry) => ({
    ...entry,
    created_on: new Date(entry.created_on).toISOString(),
  }));
}

export function latestDeployment(
  history: readonly Deployment[]
): Deployment | undefined {
  return [...history].sort(
    (a, b) => Date.parse(b.created_on) - Date.parse(a.created_on)
  )[0];
}

export function requireSameDeployment(
  current: Deployment | undefined,
  expected: Deployment | undefined
): void {
  if (current === expected) return;
  if (
    !current ||
    !expected ||
    current.created_on !== expected.created_on ||
    current.annotations?.['workers/message'] !==
      expected.annotations?.['workers/message'] ||
    current.versions.length !== expected.versions.length ||
    !expected.versions.every((v) =>
      current.versions.some(
        (entry) =>
          entry.version_id === v.version_id && entry.percentage === v.percentage
      )
    )
  )
    throw new Error('production moved before the traffic switch');
}

const scheduleResponse = shape({
  schedules: list(shape({ cron: text })),
});

export function scheduledCrons(response: unknown): readonly string[] {
  return parseShape(
    scheduleResponse,
    response,
    'Cloudflare schedules'
  ).schedules.map((entry) => entry.cron);
}

type Candidate = {
  readonly versionId: string;
  readonly commit: string;
  readonly artifact: string;
  readonly manifest: string;
};

export function validateCandidate(
  request: Candidate,
  remote?: { readonly version: unknown }
): void {
  if (!isDigest(request.artifact) || !isDigest(request.manifest))
    throw new Error('Invalid release artifact digest');
  if (!VERSION_ID.test(request.versionId)) {
    throw new Error(`'${request.versionId}' is not a Worker version id`);
  }
  if (!COMMIT_SHA.test(request.commit)) {
    throw new Error(`'${request.commit}' is not a commit SHA`);
  }
  if (!remote) return;
  const { version } = remote;
  if (
    fieldOf(version, 'id') !== request.versionId ||
    fieldOf(fieldOf(version, 'annotations'), 'workers/message') !==
      versionAnnotation(request.commit, request.artifact)
  ) {
    throw new Error(
      'Cloudflare Worker version does not match the candidate commit and artifact'
    );
  }
}
