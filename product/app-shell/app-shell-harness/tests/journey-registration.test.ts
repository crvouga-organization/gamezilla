import { expect, test } from 'bun:test';
import '@product/test-world-harness/define';
import { validateJourneySteps } from '@product/app-shell-harness/journeys.steps';
import { matchStep } from '@platform/gherkin-shared/registry';

test('shared journey discovery preserves existing families and registers every bot start', () => {
  const examples = [
    'they start a game session against a bot',
    'Alice and Bob play Connect Four from fresh devices',
    'White and Black open with e4 and e5 in multiplayer chess',
    'Alice authors, playtests and publishes a Numberlink pack from a fresh device',
    'Alice authors and playtests a Sokoban puzzle from a fresh device',
    'Alice and Bob play Pong from fresh devices',
  ];
  for (const game of [
    'Hearts',
    'Word Tiles',
    'Word Tiles for three',
    'Word Tiles for four',
    'Light Cycles Duel',
    'Light Cycles Trio',
    'Light Cycles Quad',
  ]) {
    examples.push(`Alice starts "${game}" with bots from a fresh device`);
    examples.push(`Alice sees "${game}" under way against bots`);
  }
  for (const example of examples) expect(matchStep(example).kind).toBe('match');
});

test('journeys must register named, distinct steps or already own a cached registration', () => {
  const file = 'open-journey.steps.ts';
  const step = {
    text: 'a device opens',
    body: () => undefined,
    location: '/src/' + file + ':1',
  };
  const previous = { ...step, location: '/src/unrelated.steps.ts:1' };
  expect(() => validateJourneySteps(file, 0, [])).toThrow('no journey');
  expect(() => validateJourneySteps(file, 1, [previous])).toThrow('no journey');
  expect(() => validateJourneySteps(file, 1, [step])).not.toThrow();
  expect(() => validateJourneySteps(file, 2, [step, step])).toThrow(
    'duplicate'
  );
  expect(() =>
    validateJourneySteps(file, 1, [
      { ...step, location: 'C:\\src\\' + file + ':1' },
    ])
  ).not.toThrow();
  expect(() => validateJourneySteps(file, 0, [step])).not.toThrow();
  expect(() => validateJourneySteps(file, 0, [{ ...step, text: ' ' }])).toThrow(
    'malformed'
  );
  expect(() => validateJourneySteps(file, 0, [step, step])).toThrow(
    'duplicate'
  );
  expect(() => validateJourneySteps(file, 1, [previous, step])).toThrow(
    'duplicate'
  );
});
