import { describe, expect, test } from 'bun:test';
import { createSettableClock } from '@pkgs/clock-shared-ts/settable-clock';
import type { EvidenceRecord } from '@pkgs/conformance-shared-ts/evidence';
import { checkRecorder } from './health-recording';

const LANES = [
  'specs/runtime/serving-people.feature',
  'specs/runtime/reaching-the-app.feature',
];

const passed = (specUri: string): EvidenceRecord => ({
  specUri,
  kind: 'behavior',
  specSha256: 'x',
  packageName: '@apps/product-ts',
  obligations: [{ id: 'scenario:0', layer: 'release', status: 'pass' }],
});

describe('the results a health run records', () => {
  // regression: health-lanes-stamped-apart-can-never-pass-together
  test('carry one time, so an objective over two lanes can see the whole run', async () => {
    const clock = createSettableClock({ now: () => 0 });
    clock.freeze();
    clock.set(1_790_000_000_000);
    const bodies: string[] = [];
    const recorder = checkRecorder({
      cli: {
        specPaths: [],
        tags: undefined,
        objectives: false,
        synthetic: false,
        release: false,
        target: undefined,
        bunArgs: [],
      },
      environment: 'prd',
      secrets: new Map([
        ['OBSERVABILITY_COLLECTOR_URL', 'https://otlp.example/otlp/v1/traces'],
        ['OBSERVABILITY_COLLECTOR_USER', '42'],
        ['OBSERVABILITY_COLLECTOR_TOKEN', 'glc_write'],
      ]),
      sources: {
        now: clock.now,
        evidence: () => LANES.map(passed),
        fetch: (_url, init) =>
          new Promise((resolve) => {
            const body = init?.body;
            bodies.push(typeof body === 'string' ? body : '');
            resolve(new Response('{}', { status: 200 }));
          }),
      },
    });

    for (const lane of LANES) {
      clock.advance(27 * 60_000);
      await recorder.record([lane]);
    }

    const times = bodies.map(
      (body) => /"timeUnixNano":"?(\d+)/.exec(body)?.[1]
    );
    expect(times).toEqual(['1790000000000000000', '1790000000000000000']);
  });
});
