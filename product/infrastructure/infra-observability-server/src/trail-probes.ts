import { PROBE_ENVIRONMENT } from '@pkgs/observability-root-shared-ts/deployment-environment';
import {
  spanEnvironment,
  spanSource,
  type TraceArchive,
  type TrailWindow,
  trailSpans,
  trailTraces,
} from './app-trace-probe';

export type { TrailWindow };

const SOURCE_SAMPLE = 3;

export async function newestTrailAgeMs(
  archive: TraceArchive,
  window: TrailWindow
): Promise<number | null> {
  const refs = await trailTraces(archive, window, 'drain');
  const starts = refs.map((ref) => ref.startedAtMs).filter((ms) => ms > 0);
  return starts.length === 0 ? null : window.nowMs - Math.max(...starts);
}

export async function trailEnvironments(
  archive: TraceArchive,
  window: TrailWindow
): Promise<readonly string[]> {
  const names = new Set<string>();
  for (const span of await trailSpans(archive, window)) {
    const name = spanEnvironment(span);
    if (name !== undefined) names.add(name);
  }
  return [...names].sort();
}

export async function trailEnvironmentSources(
  archive: TraceArchive,
  input: { readonly claimed: string } & TrailWindow
) {
  const claiming = (await trailSpans(archive, input)).filter(
    (span) => spanEnvironment(span) === input.claimed
  );
  const traceIds = [...new Set(claiming.map((span) => span.traceId))].slice(
    0,
    SOURCE_SAMPLE
  );
  return traceIds.flatMap((traceId) =>
    claiming
      .filter((span) => span.traceId === traceId)
      .slice(0, SOURCE_SAMPLE)
      .map(spanSource)
  );
}

export function unknownEnvironments(
  found: readonly string[],
  deployed: readonly string[]
): readonly string[] {
  const known = new Set([...deployed, PROBE_ENVIRONMENT]);
  return found.filter((name) => !known.has(name)).sort();
}

export type SignedInRequests = {
  readonly answered: number;
  readonly nameless: number;
};

export async function signedInRequests(
  archive: TraceArchive,
  window: TrailWindow
): Promise<SignedInRequests> {
  const [answered, nameless] = await Promise.all([
    trailTraces(archive, window, 'answeredAccountRequest'),
    trailTraces(archive, window, 'namelessAccountRequest'),
  ]);
  return { answered: answered.length, nameless: nameless.length };
}

export type BackgroundWork = {
  readonly runs: number;
  readonly failed: number;
};

export async function backgroundWork(
  archive: TraceArchive,
  window: TrailWindow
): Promise<BackgroundWork> {
  const [runs, failed] = await Promise.all([
    trailTraces(archive, window, 'drain'),
    trailTraces(archive, window, 'failedDrain'),
  ]);
  return { runs: runs.length, failed: failed.length };
}
