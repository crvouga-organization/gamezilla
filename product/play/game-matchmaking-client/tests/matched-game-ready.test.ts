import { expect, test } from 'bun:test';
import {
  createExperienceRecorder,
  installExperience,
  type Timers,
} from '@platform/observability-shared/experience-metrics';
import {
  createMatchedGameReady,
  type MatchedGameSeen,
} from '@product/game-matchmaking-client/use-matched-game-ready';

const silent = { play: () => undefined };

function listening() {
  const heard: string[] = [];
  return { heard, port: { play: (cue: string) => heard.push(cue) } };
}

function recordingOutcomes(
  now: () => number,
  body: (outcomes: string[]) => void,
  timers?: Timers
): void {
  const outcomes: string[] = [];
  const release = installExperience(
    createExperienceRecorder({
      os: 'android',
      now,
      ...(timers === undefined ? {} : { timers }),
      metric: (_value, dimensions) => {
        outcomes.push(dimensions['app.outcome'] ?? '');
        return true;
      },
    })
  );
  try {
    body(outcomes);
  } finally {
    release();
  }
}

const seen: MatchedGameSeen = {
  seeking: true,
  waiting: false,
  settled: true,
  gameId: null,
  playable: false,
};

test('a pairing is timed from the new game arriving until it can be played', () => {
  let now = 0;
  recordingOutcomes(
    () => now,
    (outcomes) => {
      const observe = createMatchedGameReady(silent);
      observe({ ...seen, waiting: true, gameId: 'finished-yesterday' });
      now = 9_000;
      observe({ ...seen, waiting: true, gameId: 'finished-yesterday' });
      observe({ ...seen, gameId: 'new' });
      now = 10_200;
      observe({ ...seen, gameId: 'new', playable: true });
      observe({ ...seen, gameId: 'new', playable: true });
      expect(outcomes).toEqual(['good']);
      observe({ ...seen, waiting: true, gameId: 'new' });
      observe({ ...seen, gameId: 'next' });
      now = 16_000;
      observe({ ...seen, gameId: 'next', playable: true });
      expect(outcomes).toEqual(['good', 'bad']);
    }
  );
});

test('reopening a game, or watching someone else search, is not a pairing', () => {
  recordingOutcomes(
    () => 0,
    (outcomes) => {
      const observe = createMatchedGameReady(silent);
      observe({ ...seen, gameId: 'ongoing', playable: true });
      const watcher = createMatchedGameReady(silent);
      watcher({ ...seen, seeking: false, waiting: true });
      watcher({ ...seen, seeking: false, gameId: 'theirs', playable: true });
      expect(outcomes).toEqual([]);
    }
  );
});

test('starting a search is heard once, finding the opponent is heard once', () => {
  const { heard, port } = listening();
  const observe = createMatchedGameReady(port);
  observe({ ...seen, gameId: 'finished-yesterday' });
  expect(heard).toEqual([]);
  observe({ ...seen, waiting: true, gameId: 'finished-yesterday' });
  observe({ ...seen, waiting: true, gameId: 'finished-yesterday' });
  expect(heard).toEqual(['searching']);
  observe({ ...seen, gameId: 'new' });
  observe({ ...seen, gameId: 'new', playable: true });
  expect(heard).toEqual(['searching', 'match-found']);
});

test('starting and stopping matchmaking queuing each play a sound, without firing stop when matched', () => {
  const { heard, port } = listening();
  const observe = createMatchedGameReady(port);
  observe({ ...seen });
  observe({ ...seen, waiting: true });
  observe({ ...seen, waiting: false });
  observe({ ...seen, waiting: true });
  observe({ ...seen, waiting: false });
  expect(heard).toEqual([
    'searching',
    'search-stopped',
    'searching',
    'search-stopped',
  ]);

  observe({ ...seen, waiting: true });
  observe({ ...seen, waiting: false, matched: true });
  observe({ ...seen, waiting: false, matched: true, gameId: 'new' });
  observe({
    ...seen,
    waiting: false,
    matched: true,
    gameId: 'new',
    playable: true,
  });
  expect(heard).toEqual([
    'searching',
    'search-stopped',
    'searching',
    'search-stopped',
    'searching',
    'match-found',
  ]);
});

test('reopening a search already under way is silent, and stopping it plays search-stopped', () => {
  const { heard, port } = listening();
  const observe = createMatchedGameReady(port);
  observe({ ...seen, settled: false });
  observe({ ...seen, waiting: true, settled: false });
  observe({ ...seen, waiting: true });
  observe({ ...seen, waiting: true });
  expect(heard).toEqual([]);
  observe({ ...seen, waiting: false });
  expect(heard).toEqual(['search-stopped']);
});

test("someone else's search is never heard", () => {
  const { heard, port } = listening();
  const observe = createMatchedGameReady(port);
  observe({ ...seen, seeking: false });
  observe({ ...seen, seeking: false, waiting: true });
  observe({ ...seen, seeking: false, gameId: 'theirs', playable: true });
  expect(heard).toEqual([]);
});

test('a match assignment starts the deadline even if its board arrives late', () => {
  let now = 0;
  recordingOutcomes(
    () => now,
    (outcomes) => {
      const observe = createMatchedGameReady(silent);
      observe({ ...seen, waiting: true, gameId: 'previous' });
      now = 90_000;
      const assigned = { ...seen, matched: true, matchId: 'new' };
      observe({ ...assigned, gameId: 'previous', playable: true });
      observe({ ...assigned, gameId: 'other', playable: true });
      expect(outcomes).toEqual([]);
      now += 3_000;
      observe({ ...assigned, gameId: 'new', playable: true });
      expect(outcomes).toEqual(['bad']);
    }
  );
});

test('a missing board times out once even if a late sync delivers it', () => {
  const deadlines: (() => void)[] = [];
  recordingOutcomes(
    () => 0,
    (outcomes) => {
      const observe = createMatchedGameReady(silent);
      observe({ ...seen, waiting: true });
      expect(deadlines).toHaveLength(0);
      const assigned = { ...seen, matched: true, matchId: 'assigned' };
      observe(assigned);
      observe(assigned);
      expect(deadlines).toHaveLength(1);
      for (const expire of deadlines) expire();
      expect(outcomes).toEqual(['bad']);
      observe({ ...assigned, gameId: 'assigned', playable: true });
      expect(outcomes).toEqual(['bad']);
    },
    {
      setTimeout: (expire) => deadlines.push(expire),
      clearTimeout: () => undefined,
    }
  );
});

test('leaving a space while queued plays the exit cue once, even across repeated teardown', () => {
  const { heard, port } = listening();
  const observe = createMatchedGameReady(port);
  observe(seen);
  observe({ ...seen, waiting: true });
  observe({ ...seen, seeking: false });
  observe({ ...seen, seeking: false });
  expect(heard).toEqual(['searching', 'search-stopped']);
});
