import { describe, expect, test } from 'bun:test';
import { laneRuns, runLanes } from './health';

const LANES = laneRuns(
  { browser: ['journeys'], browserFree: ['records', 'copies'] },
  { browser: ['sign-in'], browserFree: ['request-records', 'data-copies'] }
);

describe('the browser lane of a health run', () => {
  // regression: health-browser-checks-measured-while-every-lane-starts
  test('waits for the browser-free checks, so they do not slow the page it measures', async () => {
    const started: string[] = [];
    const records = Promise.withResolvers<number>();
    const copiesRecorded = Promise.withResolvers<void>();
    const run = runLanes({
      runs: LANES,
      run: ({ stubs }) => {
        started.push(stubs.join(' '));
        return stubs[0] === 'records' ? records.promise : Promise.resolve(0);
      },
      finished: async (features) => {
        if (features[0] === 'data-copies') copiesRecorded.resolve();
      },
    });
    await copiesRecorded.promise;
    expect(started).toEqual(['records', 'copies']);
    records.resolve(1);
    expect(await run).toEqual([0, 1, 0]);
    expect(started).toEqual(['records', 'copies', 'journeys']);
  });

  test('starts after its head start when a browser-free check hangs', async () => {
    const journeys = Promise.withResolvers<void>();
    void runLanes({
      runs: LANES,
      run: ({ browser }) => {
        if (browser) journeys.resolve();
        return new Promise<number>(() => undefined);
      },
      finished: async () => undefined,
      browserHeadStartMs: 1,
    });
    await journeys.promise;
  });
});
