import { expect, test } from 'bun:test';
import {
  BUILD_JOB,
  buildJobOf,
  handoffOf,
  LONGEST_WAIT_MS,
  QUICKEST_BUILD_MS,
  type ReleaseWaitPorts,
  waitForRelease,
} from '@product/infra-server/release-wait';
import { workflowJobs } from './workflow-jobs.ts';

const DIGEST = 'a'.repeat(64);
const START = Date.parse('2027-01-02T00:00:00Z');

function github(options: {
  readonly uploadedAtMs?: number;
  readonly endsAtMs?: number;
  readonly attempt?: number;
  readonly supersededAtMs?: number;
  readonly failures?: number;
}) {
  const { uploadedAtMs = Infinity, endsAtMs = Infinity, attempt = 1 } = options;
  let elapsed = 0;
  let failures = options.failures ?? 0;
  const asked: string[] = [];
  const answer = <T>(what: string, value: T): Promise<T> => {
    asked.push(`${what} @${String(elapsed)}`);
    if (failures <= 0) return Promise.resolve(value);
    failures -= 1;
    return Promise.reject(new Error('rate limited'));
  };
  const ports: ReleaseWaitPorts = {
    readBuildJobs: () =>
      answer('jobs', {
        jobs: [
          { name: 'Publish schema and switch traffic', run_attempt: 9 },
          {
            name: BUILD_JOB,
            run_attempt: attempt,
            started_at: new Date(START).toISOString(),
            status: elapsed >= endsAtMs ? 'completed' : 'in_progress',
          },
        ],
      }),
    readArtifacts: (name) =>
      answer(name, {
        artifacts:
          elapsed >= uploadedAtMs
            ? [{ id: 7, name, expired: false, digest: `sha256:${DIGEST}` }]
            : [],
      }),
    isSuperseded: () =>
      Promise.resolve(elapsed >= (options.supersededAtMs ?? Infinity)),
    now: () => START + elapsed,
    sleep: (ms) => {
      elapsed += ms;
      return Promise.resolve();
    },
  };
  return { ports, asked, elapsed: () => elapsed };
}

test('promotion starts within one second of the handoff, without waiting for the rest of the build', async () => {
  const world = github({ uploadedAtMs: 35_000 });
  expect(await waitForRelease(world.ports)).toEqual({
    kind: 'ready',
    artifactId: '7',
    sha256: DIGEST,
  });
  expect(world.elapsed()).toBeLessThanOrEqual(36_000);
  expect(world.asked.length).toBeLessThan(28);
  expect(world.asked[1]).toBe(
    `release-version-1 @${String(QUICKEST_BUILD_MS)}`
  );
});

test('a retried promotion takes the handoff of the attempt that built it', async () => {
  const world = github({ uploadedAtMs: 0, endsAtMs: 0, attempt: 3 });
  expect((await waitForRelease(world.ports)).kind).toBe('ready');
  expect(world.asked).toEqual(['jobs @0', 'release-version-3 @0']);
});

test('a failed build and a newer commit both free the production lock early', async () => {
  const failed = github({ endsAtMs: 40_000 });
  expect(await waitForRelease(failed.ports)).toEqual({
    kind: 'skipped',
    reason: 'the build made no release',
  });
  expect(failed.elapsed()).toBeLessThan(55_000);
  const superseded = github({ supersededAtMs: 40_000, uploadedAtMs: 120_000 });
  expect(await waitForRelease(superseded.ports)).toEqual({
    kind: 'skipped',
    reason: 'superseded',
  });
  expect(superseded.elapsed()).toBeLessThan(55_000);
});

test('refused reads are retried, and a build that never ends is an error', async () => {
  const refused = github({ uploadedAtMs: 0, failures: 3 });
  expect((await waitForRelease(refused.ports)).kind).toBe('ready');
  const endless = github({});
  expect(waitForRelease(endless.ports)).rejects.toThrow('in time');
  await Promise.resolve();
  expect(() => buildJobOf({})).toThrow('job listing');
  expect(() => handoffOf({}, 'x')).toThrow('artifact listing');
});

test('only an exact, unexpired handoff counts', () => {
  const listing = (name: string, expired: boolean) => ({
    artifacts: [{ id: 1, name, expired, digest: `sha256:${DIGEST}` }],
  });
  expect(
    handoffOf(listing('release-version-1', true), 'release-version-1')
  ).toBeUndefined();
  expect(
    handoffOf(listing('release-version-11', false), 'release-version-1')
  ).toBeUndefined();
  expect(
    handoffOf(listing('release-version-1', false), 'release-version-1')
  ).toEqual({ artifactId: '1', sha256: DIGEST });
  for (const digest of [undefined, '', 'sha256:', `md5:${DIGEST}`])
    expect(() =>
      handoffOf(
        { artifacts: [{ id: 1, name: 'x', expired: false, digest }] },
        'x'
      )
    ).toThrow('Unreadable artifact');
  expect(buildJobOf({ jobs: [] })).toBeUndefined();
});

test('the workflow names the build it waits for and gives it time to finish', () => {
  const jobs = workflowJobs('deploy-web.yml');
  expect(jobs['release-build']?.name).toBe(BUILD_JOB);
  const upload = jobs['release-build']?.steps.find((step) =>
    step.name?.startsWith('Hand the')
  );
  expect(upload?.with?.['name']).toBe(
    'release-version-${{ github.run_attempt }}'
  );
  expect(LONGEST_WAIT_MS).toBeGreaterThan(12 * 60_000);
});
