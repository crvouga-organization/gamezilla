import { fieldOf } from './wire-shape.ts';

export const BUILD_JOB = 'Build and upload release';
export const QUICKEST_BUILD_MS = 20_000;
export const POLL_MS = 1_000;
export const REFUSED_POLL_MS = 5_000;
export const BUILD_CHECK_EVERY = 10;
export const LONGEST_WAIT_MS = 13 * 60_000;

export type ReleaseWaitPorts = {
  readonly readBuildJobs: () => Promise<unknown>;
  readonly readArtifacts: (name: string) => Promise<unknown>;
  readonly isSuperseded: () => Promise<boolean>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};

export type Handoff = {
  readonly artifactId: string;
  readonly sha256: string;
};

export type ReleaseWait =
  | ({ readonly kind: 'ready' } & Handoff)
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

export function handoffOf(listing: unknown, name: string): Handoff | undefined {
  const artifacts = fieldOf(listing, 'artifacts');
  if (!Array.isArray(artifacts)) throw new Error('Unreadable artifact listing');
  const match: unknown = artifacts.find(
    (entry) =>
      fieldOf(entry, 'name') === name && fieldOf(entry, 'expired') === false
  );
  if (match === undefined) return undefined;
  const id = fieldOf(match, 'id');
  const digest = fieldOf(match, 'digest');
  const sha256 =
    typeof digest === 'string'
      ? /^sha256:([0-9a-f]{64})$/.exec(digest)?.[1]
      : undefined;
  if (typeof id !== 'number' || sha256 === undefined)
    throw new Error('Unreadable artifact');
  return { artifactId: String(id), sha256 };
}

async function lookAtBuild(
  ports: ReleaseWaitPorts,
  build: BuildJob
): Promise<ReleaseWait | undefined> {
  const early = build.startedAtMs + QUICKEST_BUILD_MS - ports.now();
  if (early > 0 && !build.isOver) await ports.sleep(early);
  const name = `release-version-${String(build.attempt)}`;
  const handoff = handoffOf(await ports.readArtifacts(name), name);
  if (handoff !== undefined) return { kind: 'ready', ...handoff };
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
