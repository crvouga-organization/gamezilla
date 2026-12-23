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
    const copiesRecorded = Promise.withResolvers<undefined>();
    const run = runLanes({
      runs: LANES,
      run: ({ stubs }) => {
        started.push(stubs.join(' '));
        return stubs[0] === 'records' ? records.promise : Promise.resolve(0);
      },
      finished: (features) => {
        if (features[0] === 'data-copies') copiesRecorded.resolve(undefined);
        return Promise.resolve();
      },
    });
    await copiesRecorded.promise;
    expect(started).toEqual(['records', 'copies']);
    records.resolve(1);
    expect(await run).toEqual([0, 1, 0]);
    expect(started).toEqual(['records', 'copies', 'journeys']);
  });

  test('starts after its head start when a browser-free check hangs', async () => {
    const journeys = Promise.withResolvers<undefined>();
    void runLanes({
      runs: LANES,
      run: ({ browser }) => {
        if (browser) journeys.resolve(undefined);
        return new Promise<number>(() => undefined);
      },
      finished: () => Promise.resolve(undefined),
      browserHeadStartMs: 1,
    });
    await journeys.promise;
  });
});

describe('the browser checks of a health run', () => {
  const uris = [
    'specs/battleship/battleship-health.feature',
    'specs/journeys/game-session.feature',
    'specs/spaces/live-updates.feature',
  ];
  const runs = laneRuns(
    { browser: ['battleship', 'journey', 'updates'], browserFree: [] },
    { browser: uris, browserFree: [] }
  );

  // regression: health-journey-deadline-discards-quick-browser-checks
  test('are recorded before the game journeys, which may outlive the run', async () => {
    const recorded: string[] = [];
    const journeysStarted = Promise.withResolvers<readonly string[]>();
    void runLanes({
      runs,
      run: ({ stubs }) => {
        if (!stubs.includes('journey')) return Promise.resolve(0);
        journeysStarted.resolve([...recorded]);
        return new Promise<number>(() => undefined);
      },
      finished: (features) =>
        new Promise<void>((resolve) => {
          recorded.push(...features);

          resolve();
        }),
      browserHeadStartMs: 1,
    });
    expect(await journeysStarted.promise).toEqual([
      'specs/spaces/live-updates.feature',
    ]);
  });

  test('keep every game check in one process with the journeys', () => {
    expect(runs.map((run) => run.stubs)).toEqual([
      ['updates'],
      ['battleship', 'journey'],
    ]);
  });
});
