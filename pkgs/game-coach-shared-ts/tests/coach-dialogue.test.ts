import { expect, test } from 'bun:test';
import {
  createHistory,
  type DialogueQuery,
  selectResponse,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import {
  coachRecordings,
  coachScript,
} from '@pkgs/tts-root-shared-ts/coach-script';
import { createCoachDialogue } from '../src/coach-dialogue';
import { responseRules } from '../src/response-rules';

function selectResponseRule(query: DialogueQuery) {
  return selectResponse(
    query,
    responseRules,
    createHistory<keyof typeof coachScript>(),
    0
  ).rule;
}

test('the first pass covers every situation and every script has a unique ready key', () => {
  const groups = Object.values(coachScript);
  const recordings = [...coachRecordings()];
  expect(recordings.slice(0, groups.length)).toEqual(
    groups.map(([first]) => first)
  );
  expect(recordings.length).toBe(groups.flat().length);
  for (const group of groups) {
    expect(group.length).toBeGreaterThanOrEqual(3);
    for (const line of group) expect(recordings).toContain(line);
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
    new Set(Object.keys(coachScript))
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

test('unmatched events are silent and do not consume cooldowns', () => {
  const say = createCoachDialogue();
  expect(say({ concept: 'movePlayed', topic: 'threat mate' }, 0).reason).toBe(
    'no matching rule'
  );
  expect(
    say({ ...move, topic: 'threat mate', viewerToMove: false }, 0).text
  ).toBeNull();
  expect(
    say({ ...move, topic: 'threat mate', viewerToMove: true }, 0).text
  ).toBe('How can you stop mate?');
});

test('pace by topic, reserve room for urgent tactics, hints and results', () => {
  const say = createCoachDialogue();
  const start = { concept: 'gameStarted' };
  expect(say(start, 0).text).toBe("Let's play.");
  expect(say({ ...move, strong: true }, 3000).reason).toBe('global cooldown');
  expect(say({ ...move, topic: 'forks' }, 4500).response).toBe('fork');
  expect(say({ ...move, topic: 'forks' }, 9000).reason).toBe('group cooldown');
  expect(say({ ...move, topic: 'pins' }, 10000).response).toBe('pin');
  const threat = { ...move, topic: 'threat mate', viewerToMove: true };
  expect(say(threat, 10500).text).toBeNull();
  expect(say(threat, 12000).response).toBe('mateThreat');
  expect(say({ concept: 'hint' }, 12200).response).toBe('hint');
  expect(say({ concept: 'gameEnded', outcome: 'win' }, 12500).response).toBe(
    'win'
  );
});

test('an unavailable group spends neither a variation nor the next opportunity', () => {
  const ready = new Set<string>();
  const say = createCoachDialogue((text) => ready.has(text));
  expect(say(solve, 0)).toMatchObject({ text: null, pending: true });
  ready.add(coachScript.puzzle[2]);
  expect(say(solve, 200).text).toBe(coachScript.puzzle[2]);
  for (const line of coachScript.puzzle) ready.add(line);
  expect(say(solve, 400).text).toBeNull();
  expect(say(solve, 2200).text).toBe(coachScript.puzzle[3]);
  expect(createCoachDialogue()(solve, 0).text).toBe(coachScript.puzzle[0]);
});

test('a failed attempt and a pack finish cannot fall back to ordinary praise', () => {
  const say = createCoachDialogue();
  const retried = {
    ...solve,
    retried: true,
    multipleMoves: true,
    usedHint: true,
  };
  expect(say(retried, 0).response).toBe('solvedAfterRetry');
  expect(say(retried, 500).text).toBeNull();
  expect(say({ ...retried, packComplete: true }, 3000).response).toBe('pack');
  expect(say({ ...retried, packComplete: true }, 3100).text).toBeNull();
});

test('a sustained run of commentary leaves openings for explicit actions', () => {
  const say = createCoachDialogue();
  const fork = { ...move, topic: 'forks' };
  for (let index = 0; index < 9; index++) {
    const result = say(index % 2 === 0 ? fork : review, index * 5100);
    expect(result.text).toBeTruthy();
  }
  expect(say({ concept: 'reviewEnded' }, 47000).reason).toBe('rate limit');
  expect(say({ concept: 'lessonCompleted' }, 47500).text).toBeTruthy();
  expect(say({ concept: 'reviewEnded' }, 61000).text).toBeTruthy();
});

test('the same board sequence produces the same words, including after rotation', () => {
  const lines = () => {
    const say = createCoachDialogue();
    return Array.from(
      { length: coachScript.discBlock.length + 1 },
      (_, i) =>
        say({ concept: 'board', topic: 'discBlock', urgent: true }, i * 8000)
          .text
    );
  };
  expect(lines()).toEqual([...coachScript.discBlock, coachScript.discBlock[0]]);
  expect(lines()).toEqual(lines());
});
