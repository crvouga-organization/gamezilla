import { expect, test } from 'bun:test';
import {
  createHistory,
  type DialogueQuery,
  selectResponse,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import {
  companionRecordings,
  companionScript,
} from '@pkgs/tts-root-shared-ts/companion-script';
import { createCompanionDialogue } from '../src/companion-dialogue';
import { responseRules } from '../src/response-rules';

function selectResponseRule(query: DialogueQuery) {
  return selectResponse(
    query,
    responseRules,
    createHistory<keyof typeof companionScript>(),
    0
  ).rule;
}

test('the first pass covers every situation and every line is its own recording', () => {
  const groups = Object.values(companionScript);
  const recordings = [...companionRecordings()];
  expect(recordings.slice(0, groups.length)).toEqual(
    groups.map(([first]) => first)
  );
  expect(recordings.length).toBe(groups.flat().length);
  for (const group of groups) {
    expect(group.length).toBeGreaterThanOrEqual(3);
    for (const line of group) {
      expect(recordings).toContain(line);
      expect(line).not.toContain('!');
      expect(line.split(' ').length).toBeGreaterThanOrEqual(3);
      expect(line.split(' ').length).toBeLessThanOrEqual(10);
    }
  }
});

const solve = { concept: 'puzzleSolved' };
const move = { concept: 'movePlayed', ownMove: true };
const review = {
  concept: 'moveReviewed',
  perspective: 'player',
  mistake: true,
};

test('each authored rule is reachable and every response group has a trigger', () => {
  for (const rule of responseRules)
    expect(selectResponseRule(rule.criteria)).toBe(rule);
  expect(new Set<string>(responseRules.map((rule) => rule.response))).toEqual(
    new Set(Object.keys(companionScript))
  );
});

test('priority resolves conflicts before specificity', () => {
  expect(selectResponseRule(solve)?.response).toBe('puzzle');
  expect(selectResponseRule({ ...solve, multipleMoves: true })?.response).toBe(
    'sequence'
  );
  expect(
    selectResponseRule({ ...solve, multipleMoves: true, retried: true })
      ?.response
  ).toBe('solvedAfterRetry');
  expect(
    selectResponseRule({
      concept: 'lessonCompleted',
      courseComplete: true,
      usedHint: true,
      retried: true,
    })?.response
  ).toBe('course');
  expect(
    selectResponseRule({ ...move, strong: true, topic: 'forks' })?.response
  ).toBe('fork');
});

test('all criteria must match, including explicit false values', () => {
  const query = { concept: 'moveReviewed', perspective: 'player' };
  expect(selectResponseRule(query)?.response).toBe('review');
  expect(selectResponseRule({ ...query, mistake: false })?.response).toBe(
    'reviewStrong'
  );
  expect(selectResponseRule(review)?.response).toBe('reviewAlternative');
  expect(selectResponseRule({ ...review, missedCapture: true })?.response).toBe(
    'reviewCapture'
  );
  expect(
    selectResponseRule({ ...review, missedCapture: true, missedMate: true })
      ?.response
  ).toBe('reviewMate');
  expect(
    selectResponseRule({
      ...review,
      missedMate: true,
      perspective: 'spectator',
    })?.response
  ).toBe('review');
});

test('each game, variant, level and ending gets its own words', () => {
  const started = (facts: DialogueQuery | object) =>
    selectResponseRule({ concept: 'gameStarted', ...facts })?.response;
  expect(started({})).toBe('start');
  expect(started({ family: 'connect-four', game: 'connect-four' })).toBe(
    'connectFourStart'
  );
  expect(started({ family: 'quoridor', game: 'quoridor-hill' })).toBe(
    'quoridorHillStart'
  );
  expect(started({ family: 'light-cycles', crowd: true })).toBe(
    'lightCyclesCrowdStart'
  );
  const ended = (facts: object) =>
    selectResponseRule({ concept: 'gameEnded', ...facts })?.response;
  expect(ended({ outcome: 'win', family: 'battleship' })).toBe('battleshipWin');
  expect(ended({ outcome: 'win', family: 'chess', reason: 'checkmate' })).toBe(
    'chessMateWin'
  );
  expect(ended({ outcome: 'lose', family: 'chess', reason: 'checkmate' })).toBe(
    'chessMatedLose'
  );
  expect(ended({ outcome: 'draw', family: 'chess', reason: 'stalemate' })).toBe(
    'chessStalemate'
  );
  expect(ended({ outcome: 'draw', family: 'battleship' })).toBe('draw');
  expect(ended({ outcome: 'win', family: 'pong', level: 'hard' })).toBe(
    'winHard'
  );
  expect(
    selectResponseRule({ concept: 'botIdle', family: 'hearts' })?.response
  ).toBe('heartsIdle');
  expect(selectResponseRule({ ...solve, game: 'sokoban' })?.response).toBe(
    'crateSolved'
  );
  expect(
    selectResponseRule({ concept: 'puzzleStuck', game: 'sokoban' })?.response
  ).toBe('stuck');
  expect(selectResponseRule({ concept: 'lessonStruggle' })?.response).toBe(
    'struggle'
  );
});

test('time passing in a puzzle or lesson never has a line', () => {
  for (const concept of ['puzzleIdle', 'lessonIdle', 'puzzleRetry'])
    expect(selectResponseRule({ concept })).toBeNull();
});

test('a hint offer is made at most once every three minutes', () => {
  const say = createCompanionDialogue();
  const stuck = { concept: 'puzzleStuck', game: 'chess' };
  expect(say(stuck, 0).response).toBe('stuck');
  expect(say(stuck, 60_000).text).toBeNull();
  expect(say(stuck, 185_000).response).toBe('stuck');
});

test('a nudge to a harder level is offered once per session', () => {
  const say = createCompanionDialogue();
  const won = {
    concept: 'gameEnded',
    outcome: 'win',
    family: 'chess',
    level: 'easy',
  };
  expect(say(won, 0).response).toBe('winEasy');
  expect(say(won, 60_000).response).toBe('chessWin');
});

test('a game-specific situation speaks the general words until its own are recorded', () => {
  const ready = new Set<string>(companionScript.start);
  const say = createCompanionDialogue((text) => ready.has(text));
  const started = { concept: 'gameStarted', family: 'chess' };
  expect(say(started, 0)).toMatchObject({
    response: 'start',
    text: companionScript.start[0],
  });
  for (const line of companionScript.chessStart) ready.add(line);
  expect(say(started, 10_000).response).toBe('chessStart');
  expect(say({ ...solve, game: 'numberlink' }, 20_000)).toMatchObject({
    text: null,
    pending: true,
  });
});

test('unmatched events are silent and do not consume cooldowns', () => {
  const say = createCompanionDialogue();
  expect(say({ concept: 'movePlayed', topic: 'threat mate' }, 0).reason).toBe(
    'no matching rule'
  );
  expect(
    say({ ...move, topic: 'threat mate', viewerToMove: false }, 0).text
  ).toBeNull();
  expect(
    say({ ...move, topic: 'threat mate', viewerToMove: true }, 0).text
  ).toBe(companionScript.mateThreat[0]);
});

test('chatter waits its turn while threats, hints and results always get through', () => {
  const say = createCompanionDialogue();
  expect(say({ concept: 'gameStarted' }, 0).response).toBe('start');
  expect(say({ ...move, strong: true }, 5000).reason).toBe('global cooldown');
  const threat = { ...move, topic: 'threat', viewerToMove: true };
  expect(say(threat, 5000).response).toBe('threat');
  expect(say({ concept: 'hint' }, 5200).response).toBe('hint');
  expect(say({ ...move, topic: 'forks' }, 24_000).response).toBe('fork');
  expect(say({ ...move, topic: 'pins' }, 45_000).reason).toBe('rate limit');
  expect(say({ concept: 'gameEnded', outcome: 'win' }, 45_100).response).toBe(
    'win'
  );
  expect(say({ ...move, topic: 'pins' }, 82_000).response).toBe('pin');
});

test('strategy tips and idle nudges stay rare', () => {
  const say = createCompanionDialogue();
  const tip = (topic: string, at: number) =>
    say({ concept: 'board', topic, urgent: false }, at);
  expect(tip('wordStart', 0).response).toBe('wordStart');
  expect(tip('wordEndgame', 20_000).reason).toBe('rate limit');
  expect(tip('wordStart', 61_000).reason).toBe('group cooldown');
  expect(tip('wordEndgame', 61_000).response).toBe('wordEndgame');
  const idle = { concept: 'botIdle', family: 'connect-four' };
  expect(say(idle, 80_000).reason).toBe('rate limit');
  expect(say(idle, 122_000).response).toBe('connectFourIdle');
  expect(say(idle, 400_000).reason).toBe('group cooldown');
  expect(
    say({ concept: 'board', topic: 'discBlock', urgent: true }, 400_500)
      .response
  ).toBe('discBlock');
});

test('a sustained run of review prompts leaves openings for explicit actions', () => {
  const say = createCompanionDialogue();
  for (let index = 0; index < 4; index++) {
    const result = say(
      index % 2 === 0 ? review : { concept: 'replayStep' },
      index * 16_000
    );
    expect(result.text).toBeTruthy();
  }
  expect(say({ concept: 'reviewEnded' }, 49_000).reason).toBe('rate limit');
  expect(say({ concept: 'lessonCompleted' }, 49_500).text).toBeTruthy();
  expect(say({ concept: 'reviewEnded' }, 65_000).text).toBeTruthy();
});

test('wording rotates through a bank from a start that varies by session', () => {
  const lines = (start: number) => {
    const say = createCompanionDialogue();
    return Array.from(
      { length: companionScript.discBlock.length + 1 },
      (_, i) =>
        say(
          { concept: 'board', topic: 'discBlock', urgent: true },
          start + i * 19_000
        ).text
    );
  };
  expect(lines(0)).toEqual([
    ...companionScript.discBlock,
    companionScript.discBlock[0],
  ]);
  expect(lines(0)).toEqual(lines(0));
  expect(lines(2000)[0]).toBe(companionScript.discBlock[2]);
  expect(new Set(lines(2000).slice(0, -1))).toEqual(
    new Set(companionScript.discBlock)
  );
});

test('prefers verbatim text when recorded and blocks generic fallback under exactOnly', () => {
  const recorded = new Set<string>([
    ...companionScript.threat,
    "They're attacking the rook on a1.",
    'Move your knight on b1.',
  ]);
  const say = createCompanionDialogue((line) => recorded.has(line));
  const query = { ...move, topic: 'threat', viewerToMove: true };

  expect(say(query, 0, 'They’re attacking the rook on a1.', true)).toEqual({
    text: 'They’re attacking the rook on a1.',
    response: 'threat',
    reason: null,
  });

  expect(say(query, 1000, 'Move your knight on b1.', true).reason).toBe(
    'global cooldown'
  );

  expect(say(query, 25_000, 'An unrecorded coordinate tip.', true)).toEqual({
    text: null,
    response: null,
    reason: 'exact text unrecorded',
  });

  expect(say(query, 26_000, 'An unrecorded coordinate tip.', false)).toEqual({
    text: companionScript.threat[0],
    response: 'threat',
    reason: null,
  });
});
