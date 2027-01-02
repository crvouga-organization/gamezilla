import { fieldOf } from './wire-shape.ts';

export const BUILD_JOB = 'Build and upload release';
export const QUICKEST_BUILD_MS = 30_000;
export const POLL_MS = 2_000;
export const REFUSED_POLL_MS = 5_000;
export const BUILD_CHECK_EVERY = 5;
export const LONGEST_WAIT_MS = 13 * 60_000;

export type ReleaseWaitPorts = {
  readonly readBuildJobs: () => Promise<unknown>;
  readonly readArtifacts: (name: string) => Promise<unknown>;
  readonly isSuperseded: () => Promise<boolean>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

export type ReleaseWait =
  | { readonly kind: 'ready'; readonly artifactId: string }
  | { readonly kind: 'skipped'; readonly reason: string };

type BuildJob = {
  readonly attempt: number;
  readonly startedAtMs: number;
  readonly isOver: boolean;
};

export function buildJobOf(listing: unknown): BuildJob | undefined {
  const jobs = fieldOf(listing, 'jobs');
  if (!Array.isArray(jobs)) throw new Error('Unreadable job listing');
  const job: unknown = jobs.find(
    (entry) => fieldOf(entry, 'name') === BUILD_JOB
  );
  if (job === undefined) return undefined;
  const attempt = fieldOf(job, 'run_attempt');
  if (typeof attempt !== 'number') throw new Error('Unreadable build job');
  const startedAt = fieldOf(job, 'started_at');
  return {
    attempt,
    startedAtMs: typeof startedAt === 'string' ? Date.parse(startedAt) : NaN,
    isOver: fieldOf(job, 'status') === 'completed',
  };
}

export function handoffOf(listing: unknown, name: string): string | undefined {
  const artifacts = fieldOf(listing, 'artifacts');
  if (!Array.isArray(artifacts)) throw new Error('Unreadable artifact listing');
  const match: unknown = artifacts.find(
    (entry) =>
      fieldOf(entry, 'name') === name && fieldOf(entry, 'expired') === false
  );
  const id = fieldOf(match, 'id');
  return typeof id === 'number' ? String(id) : undefined;
}

async function lookAtBuild(
  ports: ReleaseWaitPorts,
  build: BuildJob
): Promise<ReleaseWait | undefined> {
  const early = build.startedAtMs + QUICKEST_BUILD_MS - ports.now();
  if (early > 0 && !build.isOver) await ports.sleep(early);
  const name = `release-version-${String(build.attempt)}`;
  const artifactId = handoffOf(await ports.readArtifacts(name), name);
  if (artifactId !== undefined) return { kind: 'ready', artifactId };
  return build.isOver
    ? { kind: 'skipped', reason: 'the build made no release' }
    : undefined;
}

function createBuildWatch(ports: ReleaseWaitPorts) {
  let build: BuildJob | undefined;
  let looks = 0;
  return async (): Promise<ReleaseWait | undefined> => {
    if (build === undefined || looks % BUILD_CHECK_EVERY === 0) {
      build = buildJobOf(await ports.readBuildJobs());
      if (build?.isOver === false && (await ports.isSuperseded()))
        return { kind: 'skipped', reason: 'superseded' };
    }
    looks += 1;
    return build === undefined ? undefined : await lookAtBuild(ports, build);
  };
}

export async function waitForRelease(
  ports: ReleaseWaitPorts
): Promise<ReleaseWait> {
  const startedAt = ports.now();
  const look = createBuildWatch(ports);
  for (let wait = 0; wait < LONGEST_WAIT_MS / POLL_MS; wait += 1) {
    if (ports.now() - startedAt >= LONGEST_WAIT_MS) break;
    try {
      const outcome = await look();
      if (outcome !== undefined) return outcome;
      await ports.sleep(POLL_MS);
    } catch {
      await ports.sleep(REFUSED_POLL_MS);
    }
  }
  throw new Error('The build did not finish in time');
}
