import { expect, test } from 'bun:test';
import { promote } from '@product/infra-server/promote';
import {
  currentVersionId,
  type ReleasePorts,
  uploadVersion,
  type WranglerResult,
} from '@product/infra-server/worker-release';
import {
  REQUEST as candidate,
  world as deployment,
  exerciseRecovery as recover,
} from './promotion-world';

const PREVIOUS = '11111111-1111-4111-8111-111111111111';
const NEXT = '22222222-2222-4222-8222-222222222222';
const WORKER = 'app-prod';

type World = {
  readonly calls: string[][];
  readonly ports: ReleasePorts;
};

function ok(
  stdout = '',
  output: WranglerResult['output'] = []
): WranglerResult {
  return { exitCode: 0, stdout, stderr: '', output };
}

function failed(stderr: string): WranglerResult {
  return { exitCode: 1, stdout: '', stderr, output: [] };
}

function status(versionId: string): string {
  return JSON.stringify({
    versions: [{ version_id: versionId, percentage: 100 }],
  });
}

function world(options: {
  readonly live?: string;
  readonly upload?: WranglerResult;
}): World {
  const calls: string[][] = [];
  const ports: ReleasePorts = {
    wrangler: async (args) => {
      calls.push([...args]);
      const command = args.slice(0, 2).join(' ');
      if (command === 'deployments status') {
        return options.live === undefined
          ? failed(`The Worker ${WORKER} has no deployments.`)
          : ok(status(options.live));
      }
      if (command === 'versions upload') {
        return (
          options.upload ??
          ok('', [{ type: 'version-upload', version_id: NEXT }])
        );
      }
      if (args[0] === 'deploy') {
        return ok('', [{ type: 'deploy', version_id: NEXT }]);
      }
      return ok();
    },
    log: () => {},
  };
  return { calls, ports };
}

const REQUEST = {
  workerName: WORKER,
  config: '/app/.cache/wrangler.prd.json',
  secretsFile: '/app/.cache/secrets.json',
  message: 'abc123',
};

function commands(calls: readonly string[][]): string[] {
  return calls.map((args) =>
    args[0] === 'deploy' ? 'deploy' : args.slice(0, 2).join(' ')
  );
}

test('upload never takes traffic, even when a migration is pending', async () => {
  for (const upload of [
    ok('', [{ type: 'version-upload', version_id: NEXT }]),
    failed('Pending Durable Object migration'),
  ]) {
    const { calls, ports } = world({ upload });
    const result = await uploadVersion(ports, REQUEST);
    expect(result.mode).toBe(upload.exitCode === 0 ? 'version' : 'migration');
    expect(commands(calls)).toEqual(['versions upload']);
  }
});

// regression: cd-rollback-unverified-recovery
test('asynchronous recovery verifies both hosts and reports an unhealthy rollback', async () => {
  const w = deployment({ relation: 'ahead' });
  await promote(w.ports, candidate);
  const probes: string[] = [];
  const ports = {
    ...w.ports,
    probe: async (url: string) => {
      if (w.live() === PREVIOUS) probes.push(url);
      return false;
    },
  };
  await expect(
    recover({ ...candidate, ports, call: ports.call })
  ).rejects.toThrow('does not answer ok');
  expect(new Set(probes)).toEqual(new Set(candidate.healthUrls));
  expect(w.posts).toHaveLength(2);
});

test('any other upload failure stops the release before traffic moves', async () => {
  const { calls, ports } = world({
    live: PREVIOUS,
    upload: failed('Authentication error [code: 10000]'),
  });
  await expect(uploadVersion(ports, REQUEST)).rejects.toThrow(
    'versions upload failed'
  );
  expect(
    calls.some((args) => args[0] === 'versions' && args[1] === 'deploy')
  ).toBe(false);
});

test('the live version is the one with the most traffic', async () => {
  const ports: ReleasePorts = {
    ...world({}).ports,
    wrangler: async () =>
      ok(
        JSON.stringify({
          versions: [
            { version_id: PREVIOUS, percentage: 10 },
            { version_id: NEXT, percentage: 90 },
          ],
        })
      ),
  };
  expect(await currentVersionId(ports, WORKER)).toBe(NEXT);
});
