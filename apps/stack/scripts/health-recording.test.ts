import { describe, expect, test } from 'bun:test';
import { createSettableClock } from '@pkgs/clock-shared-ts/settable-clock';
import type { EvidenceRecord } from '@pkgs/conformance-shared-ts/evidence';
import { ObjectStoreImplInMemory } from '@pkgs/object-store-root-shared-ts/impl-in-memory';
import { checkRecorder } from './health-recording';

const LANES = [
  'specs/app-shell/serving-people.feature',
  'specs/app-shell/reaching-the-app.feature',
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
    const store = new ObjectStoreImplInMemory();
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
      secrets: new Map(),
      sources: {
        now: clock.now,
        evidence: () => LANES.map(passed),
        archive: () => store,
      },
    });

    for (const lane of LANES) {
      clock.advance(27 * 60_000);
      await recorder.record([lane]);
    }

    const bodies = await Promise.all(
      (await store.listKeys('telemetry/prd/metrics/')).map(async (key) =>
        new Response((await store.get(key))?.body).text()
      )
    );
    const times = bodies.map(
      (body) => /"timeUnixNano":"?(\d+)/.exec(body)?.[1]
    );
    expect(times).toEqual(['1790000000000000000', '1790000000000000000']);
  });
});
