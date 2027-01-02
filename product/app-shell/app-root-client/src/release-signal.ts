export type Release = {
  readonly client: string;
  readonly sequence: number;
  readonly commit: string;
};

export type RunningBuild = Pick<Release, 'client' | 'sequence'>;

const ROLLBACK_SIGHTINGS = 3;

export function parseRelease(value: unknown): Release | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const client: unknown = Reflect.get(value, 'client');
  const sequence: unknown = Reflect.get(value, 'sequence');
  const commit: unknown = Reflect.get(value, 'commit');
  return typeof client === 'string' &&
    /^[a-f0-9]{32}$/.test(client) &&
    typeof sequence === 'number' &&
    Number.isSafeInteger(sequence) &&
    typeof commit === 'string'
    ? { client, sequence, commit }
    : undefined;
}

export function parseRunningBuild(
  content: string | null | undefined
): RunningBuild | undefined {
  const parts = /^([a-f0-9]{32})\.(\d{1,15})$/.exec(content ?? '');
  return parts?.[1] && parts[2]
    ? { client: parts[1], sequence: Number(parts[2]) }
    : undefined;
}

export function parsePublishedPage(page: string): RunningBuild | undefined {
  return parseRunningBuild(
    /<meta name="client-build" content="([^"]*)"/.exec(page)?.[1]
  );
}

export function createReleaseJudge(
  running: RunningBuild
): (release: Release) => boolean {
  let olderSightings = 0;
  return (release) => {
    if (release.client === running.client) {
      olderSightings = 0;
      return false;
    }
    if (release.sequence >= running.sequence) return true;
    olderSightings += 1;
    return olderSightings >= ROLLBACK_SIGHTINGS;
  };
}
