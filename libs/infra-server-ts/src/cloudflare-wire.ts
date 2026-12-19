import {
  dict,
  type Infer,
  list,
  num,
  optional,
  parseShape,
  shape,
  text,
} from './wire-shape.ts';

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
  for (const entry of deployments) {
    const ids = new Set(entry.versions.map((version) => version.version_id));
    const total = entry.versions.reduce(
      (sum, version) => sum + version.percentage,
      0
    );
    if (
      !Number.isFinite(Date.parse(entry.created_on)) ||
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
