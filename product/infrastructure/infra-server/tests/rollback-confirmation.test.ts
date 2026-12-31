import { expect, test } from 'bun:test';
import {
  DEFAULT_CANARY_POLICY,
  versionOverride,
} from '@product/infra-server/canary';
import { sha256 } from '@product/infra-server/cloudflare-wire';
import { promote } from '@product/infra-server/promote';
import { createProbeContext } from '@product/infra-server/release-health';
import {
  type CloudflareCall,
  healthy,
  rollback,
} from '@product/infra-server/rollback';
import {
  deployed,
  NEW_VERSION,
  OLD_VERSION,
  REQUEST,
  readinessFixture,
  world,
} from './promotion-world.ts';

for (const fault of ['lag', 'persistent', 'foreign'] as const) {
  test(`an acknowledged rollback checks ${fault} traffic without repeating the write`, async () => {
    const before = [deployed(OLD_VERSION), deployed(NEW_VERSION)];
    let writes = 0;
    let reads = 0;
    const call: CloudflareCall = async (method) => {
      if (method === 'POST') {
        writes++;
        return {};
      }
      if (!writes) return { deployments: before };
      reads++;
      if (fault === 'foreign')
        return {
          deployments: [
            ...before,
            deployed(OLD_VERSION, 'rollback by another operator'),
          ],
        };
      if (fault === 'persistent' || reads === 1) return { deployments: before };
      return {
        deployments: [
          ...before,
          deployed(
            OLD_VERSION,
            `rollback from ${NEW_VERSION} to ${OLD_VERSION}`
          ),
        ],
      };
    };
    const result = rollback({
      call,
      accountId: 'acct',
      workerName: 'app',
      versionId: OLD_VERSION,
    });
    if (fault === 'lag')
      await expect(result).resolves.toEqual({
        from: NEW_VERSION,
        to: OLD_VERSION,
      });
    else await expect(result).rejects.toThrow('could not be confirmed');
    expect(writes).toBe(1);
    expect(reads).toBe(fault === 'foreign' ? 1 : 2);
  });
}

test('a mismatched manifest reports the observed digest without response content', async () => {
  const lines: string[] = [];
  const result = await healthy(
    'https://app.test/artifact-provenance.json?sha256=' + 'a'.repeat(64),
    5000,
    {},
    {
      send: async () => new Response('private-response'),
      report: (line) => lines.push(line),
    }
  );
  expect(result).toBe(false);
  expect(lines[0]).toMatch(/observed sha256:[0-9a-f]{64}/);
  expect(lines.join('')).not.toContain('private-response');
});

test('a single stale manifest among four canary samples still rolls back once the version was reached', async () => {
  const w = world({ relation: 'ahead' });
  const delays: number[] = [];
  let manifests = 0;
  const ports = {
    ...w.ports,
    sleep: async (ms: number) => {
      delays.push(ms);
    },
    probe: async (url: string) => {
      if (url.includes('/artifact-provenance.json')) return ++manifests !== 2;
      return true;
    },
  };
  await expect(
    promote(ports, { ...REQUEST, canary: DEFAULT_CANARY_POLICY })
  ).rejects.toThrow('failed canary');
  expect(delays).toContain(6000);
  expect(manifests).toBe(1 + DEFAULT_CANARY_POLICY.canarySamples);
  expect(w.posts.map((post) => post.versions)).toEqual([
    [
      { version_id: OLD_VERSION, percentage: 90 },
      { version_id: NEW_VERSION, percentage: 10 },
    ],
    [{ version_id: OLD_VERSION, percentage: 100 }],
  ]);
});

function releaseManifest(commit: string): string {
  return JSON.stringify({
    schemaVersion: 1,
    scope: 'release',
    commit,
    algorithm: 'sha256',
    files: [{ path: 'index.html', sha256: sha256(commit) }],
  });
}

const PRIOR_MANIFEST = releaseManifest('a'.repeat(40));
const CANDIDATE_MANIFEST = releaseManifest('b'.repeat(40));
const CANDIDATE_MANIFEST_URL = `https://app.test/artifact-provenance.json?sha256=${sha256(CANDIDATE_MANIFEST)}`;
const CANDIDATE_OVERRIDE = versionOverride('app-prod', NEW_VERSION);

test('a canary version-override manifest probe retries a previous-release manifest within its timeout', async () => {
  let clock = 10_000;
  let calls = 0;
  const delays: number[] = [];
  const lines: string[] = [];

  const ok = await healthy(CANDIDATE_MANIFEST_URL, 5000, CANDIDATE_OVERRIDE, {
    now: () => clock,
    sleep: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
    send: async () => {
      calls += 1;
      clock += 50;
      return new Response(calls === 1 ? PRIOR_MANIFEST : CANDIDATE_MANIFEST);
    },
    report: (line) => lines.push(line),
  });

  expect(ok).toBe(true);
  expect(calls).toBe(2);
  expect(delays).toEqual([400]);
  expect(lines).toEqual([]);
});

test('a persistent stale manifest exhausts bounded retries and logs its observed digest', async () => {
  let clock = 10_000;
  let calls = 0;
  const delays: number[] = [];
  const lines: string[] = [];

  const ok = await healthy(CANDIDATE_MANIFEST_URL, 5000, CANDIDATE_OVERRIDE, {
    now: () => clock,
    sleep: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
    send: async () => {
      calls += 1;
      clock += 50;
      return new Response(PRIOR_MANIFEST);
    },
    report: (line) => lines.push(line),
  });

  expect(ok).toBe(false);
  expect(calls).toBe(6);
  expect(delays).toEqual([400, 800, 1200, 800, 1000]);
  expect(lines).toEqual([
    `Probe failed (manifest, status 200, observed sha256:${sha256(PRIOR_MANIFEST)})`,
  ]);
});

test('an unpinned full-traffic manifest probe retries a previous-release manifest on fresh connections within its timeout', async () => {
  let clock = 10_000;
  let calls = 0;
  const delays: number[] = [];
  const connections: (string | null)[] = [];
  const lines: string[] = [];

  const ok = await healthy(
    CANDIDATE_MANIFEST_URL,
    5000,
    {},
    {
      now: () => clock,
      sleep: async (ms) => {
        delays.push(ms);
        clock += ms;
      },
      send: async (_url, init) => {
        calls += 1;
        clock += 50;
        connections.push(new Headers(init.headers).get('connection'));
        return new Response(calls < 3 ? PRIOR_MANIFEST : CANDIDATE_MANIFEST);
      },
      report: (line) => lines.push(line),
    }
  );

  expect(ok).toBe(true);
  expect(calls).toBe(3);
  expect(delays).toEqual([400, 800]);
  expect(connections).toEqual(['close', 'close', 'close']);
  expect(lines).toEqual([]);
});

test('a non-manifest body or manifest probe without a valid expected digest fails immediately without retrying', async () => {
  for (const scenario of [
    {
      url: CANDIDATE_MANIFEST_URL,
      body: '<html>unexpected</html>',
      headers: CANDIDATE_OVERRIDE,
    },
    {
      url: CANDIDATE_MANIFEST_URL,
      body: '<html>unexpected</html>',
      headers: {},
    },
    {
      url: 'https://app.test/artifact-provenance.json',
      body: PRIOR_MANIFEST,
      headers: {},
    },
  ]) {
    let calls = 0;
    const delays: number[] = [];
    const ok = await healthy(scenario.url, 5000, scenario.headers, {
      sleep: async (ms) => {
        delays.push(ms);
      },
      send: async () => {
        calls += 1;
        return new Response(scenario.body);
      },
      report: () => undefined,
    });
    expect(ok).toBe(false);
    expect(calls).toBe(1);
    expect(delays).toEqual([]);
  }
});

test('a manifest probe with insufficient remaining timeout never sleeps past its deadline', async () => {
  let clock = 10_000;
  let calls = 0;
  const delays: number[] = [];
  const ok = await healthy(CANDIDATE_MANIFEST_URL, 500, CANDIDATE_OVERRIDE, {
    now: () => clock,
    sleep: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
    send: async () => {
      calls += 1;
      clock += 100;
      return new Response(PRIOR_MANIFEST);
    },
    report: () => undefined,
  });
  expect(ok).toBe(false);
  expect(calls).toBe(1);
  expect(delays).toEqual([]);
});

test.each([
  { latency: 250, expectedDelays: [400, 800, 1200, 800] },
  { latency: 120, expectedDelays: [400, 800, 1200, 800, 600] },
  { latency: 50, expectedDelays: [400, 800, 1200, 800, 1000] },
])(
  'a pinned canary catches up after four seconds with $latency ms reads',
  async ({ latency, expectedDelays }) => {
    let clock = 0;
    let calls = 0;
    const delays: number[] = [];
    const ok = await healthy(CANDIDATE_MANIFEST_URL, 5000, CANDIDATE_OVERRIDE, {
      now: () => clock,
      sleep: async (ms) => {
        delays.push(ms);
        clock += ms;
      },
      send: async () => {
        calls++;
        clock += latency;
        return new Response(clock < 4000 ? PRIOR_MANIFEST : CANDIDATE_MANIFEST);
      },
      report: () => undefined,
    });
    expect(ok).toBe(true);
    expect(calls).toBe(expectedDelays.length + 1);
    expect(delays).toEqual([...expectedDelays]);
    expect(clock).toBeLessThan(5000);
  }
);

test('time spent reading a manifest body counts against the probe deadline', async () => {
  for (const manifest of [PRIOR_MANIFEST, CANDIDATE_MANIFEST]) {
    let clock = 0;
    const delays: number[] = [];
    const ok = await healthy(CANDIDATE_MANIFEST_URL, 5000, CANDIDATE_OVERRIDE, {
      now: () => clock,
      sleep: async (ms) => {
        delays.push(ms);
      },
      send: async () => {
        const response = new Response(manifest);
        const read = response.arrayBuffer.bind(response);
        response.arrayBuffer = async () => {
          clock += 5001;
          return read();
        };
        return response;
      },
      report: () => undefined,
    });
    expect(delays).toEqual([]);
    expect(ok).toBe(false);
  }
});

test('manifest confirmations reset on a stale manifest and succeed after four consecutive matches', async () => {
  let clock = 0;
  let calls = 0;
  const delays: number[] = [];
  const connections: (string | null)[] = [];
  const responses = [
    CANDIDATE_MANIFEST,
    CANDIDATE_MANIFEST,
    PRIOR_MANIFEST,
    CANDIDATE_MANIFEST,
    CANDIDATE_MANIFEST,
    CANDIDATE_MANIFEST,
    CANDIDATE_MANIFEST,
  ];
  const ok = await healthy(CANDIDATE_MANIFEST_URL, 10_000, CANDIDATE_OVERRIDE, {
    confirmations: 4,
    now: () => clock,
    sleep: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
    send: async (_url, init) => {
      connections.push(new Headers(init.headers).get('connection'));
      clock += 50;
      return new Response(responses[calls++] ?? CANDIDATE_MANIFEST);
    },
    report: () => undefined,
  });
  expect(ok).toBe(true);
  expect(calls).toBe(7);
  expect(delays).toEqual([500, 500, 400, 500, 500, 500]);
  expect(connections).toEqual(Array(7).fill('close'));
});

test('manifest confirmation fails immediately on HTTP 500 or non-manifest HTML', async () => {
  for (const second of [
    new Response('error', { status: 500 }),
    new Response('<html>bad</html>'),
  ]) {
    let calls = 0;
    const delays: number[] = [];
    const ok = await healthy(
      CANDIDATE_MANIFEST_URL,
      10_000,
      CANDIDATE_OVERRIDE,
      {
        confirmations: 4,
        sleep: async (ms) => {
          delays.push(ms);
        },
        send: async () =>
          calls++ === 0 ? new Response(CANDIDATE_MANIFEST) : second,
        report: () => undefined,
      }
    );
    expect(ok).toBe(false);
    expect(calls).toBe(2);
    expect(delays).toEqual([500]);
  }
});

test('manifest confirmation stops cleanly without sleeping past its deadline', async () => {
  let clock = 0;
  let calls = 0;
  const delays: number[] = [];
  const lines: string[] = [];
  const ok = await healthy(CANDIDATE_MANIFEST_URL, 700, CANDIDATE_OVERRIDE, {
    confirmations: 4,
    now: () => clock,
    sleep: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
    send: async () => {
      calls += 1;
      clock += 50;
      return new Response(CANDIDATE_MANIFEST);
    },
    report: (line) => lines.push(line),
  });
  expect(ok).toBe(false);
  expect(calls).toBe(1);
  expect(delays).toEqual([]);
  expect(lines).toEqual(['Probe failed (manifest deadline exceeded)']);
});

test('invalid probe confirmation counts are rejected', async () => {
  for (const confirmations of [0, -1, 11, 1.5]) {
    expect(() =>
      createProbeContext(CANDIDATE_MANIFEST_URL, 5000, CANDIDATE_OVERRIDE, {
        nowMs: 0,
        confirmations,
      })
    ).toThrow('Invalid probe confirmation count');
    let calls = 0;
    const ok = await healthy(CANDIDATE_MANIFEST_URL, 5000, CANDIDATE_OVERRIDE, {
      confirmations,
      send: async () => {
        calls += 1;
        return new Response(CANDIDATE_MANIFEST);
      },
      report: () => undefined,
    });
    expect(ok).toBe(false);
    expect(calls).toBe(0);
  }
});

const { requestStart, healthyChecks, readyHeaders } = readinessFixture();

test('the readiness deadline includes reading the full response body', async () => {
  for (const delay of [4999, 5000, 5001]) {
    let now = requestStart;
    const ready = await healthy(
      'https://app.test/api/health/ready',
      5000,
      {},
      {
        now: () => now,
        send: async () => {
          const response = Response.json(
            { status: 'pass', checks: healthyChecks },
            { headers: readyHeaders }
          );
          const read = response.json.bind(response);
          response.json = async () => {
            now += delay;
            return read();
          };
          return response;
        },
        report: () => undefined,
      }
    );
    expect(ready).toBe(delay <= 5000);
  }
});

test('a failed readiness probe releases the unread error stream', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const ready = await healthy(
    'https://app.test/api/health/ready',
    5000,
    {},
    {
      now: () => requestStart,
      send: async () => new Response(body, { status: 503 }),
      report: () => undefined,
    }
  );
  expect(ready).toBe(false);
  expect(cancelled).toBe(true);
});
