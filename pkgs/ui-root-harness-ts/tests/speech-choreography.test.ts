import { expect, test } from 'bun:test';
import {
  crownLightKeyframes,
  headSpeechKeyframes,
  mouthKeyframes,
  reactionKeyframes,
  tokenizeSpeechPhonetics,
} from '@pkgs/ui-root-client-ts/speaking-avatar/speech-choreography';

function scaleYFromTransform(value: unknown): number {
  const match = /scale\([^,]+,\s*([0-9.]+)\)/.exec(String(value));
  return match ? Number(match[1]) : 1;
}

test('tokenizeSpeechPhonetics identifies pauses, bilabials, and open vowels', () => {
  const tokens = tokenizeSpeechPhonetics('Mom, stop.');
  const shapes = tokens.map((token) => token.shape);
  expect(shapes).toContain('closed');
  expect(shapes).toContain('rest');
  expect(tokens.filter((token) => token.kind === 'pause').length).toBe(3);
});

test('mouthKeyframes emits monotonic offsets spanning zero to one and closes at rest endpoints', () => {
  const frames = mouthKeyframes('Look closely, then move.', 1800, 'calm');
  expect(frames.length).toBeGreaterThan(4);
  expect(frames[0]?.offset).toBe(0);
  expect(frames.at(-1)?.offset).toBe(1);
  let previous = -1;
  for (const frame of frames) {
    expect(typeof frame.offset).toBe('number');
    expect(frame.offset ?? -1).toBeGreaterThan(previous);
    previous = frame.offset ?? -1;
  }
  expect(scaleYFromTransform(frames[0]?.['transform'])).toBeCloseTo(0.36, 2);
  expect(scaleYFromTransform(frames.at(-1)?.['transform'])).toBeCloseTo(
    0.36,
    2
  );
});

test('mouthKeyframes closes mouth on silence gaps in the RMS envelope and opens on peaks', () => {
  const frames = mouthKeyframes('aaa', 1000, 'pleased', [0, 0, 1, 1, 0]);
  const transforms = frames.map((frame) =>
    scaleYFromTransform(frame['transform'])
  );
  expect(Math.max(...transforms)).toBeGreaterThan(1.0);
  const loudEnvelope = mouthKeyframes('aaa', 1000, 'pleased', [1, 1, 1]);
  const quietEnvelope = mouthKeyframes(
    'aaa',
    1000,
    'pleased',
    [0.02, 0.02, 0.02]
  );
  expect(scaleYFromTransform(loudEnvelope[2]?.['transform'])).toBeGreaterThan(
    1.0
  );
  expect(scaleYFromTransform(quietEnvelope[2]?.['transform'])).toBeCloseTo(
    0.36,
    2
  );
});

test('headSpeechKeyframes ends questions with an inquisitive upward tilt', () => {
  const questionFrames = headSpeechKeyframes('Ready?', 1400, 'curious');
  const statementFrames = headSpeechKeyframes('Ready.', 1400, 'curious');
  const penultimateQuestion = String(questionFrames.at(-2)?.['transform']);
  const penultimateStatement = String(statementFrames.at(-2)?.['transform']);
  expect(penultimateQuestion).toContain('translateY(-2%)');
  expect(penultimateQuestion).toContain('rotate(3.5deg)');
  expect(penultimateStatement).toContain('translateY(0%)');
});

test('crownLightKeyframes and reactionKeyframes produce bounded animation frames', () => {
  const crown = crownLightKeyframes('Good move.', 1200, [0.1, 0.9, 0.2]);
  expect(crown[0]?.offset).toBe(0);
  expect(crown.at(-1)?.offset).toBe(1);
  const reaction = reactionKeyframes('delighted');
  expect(reaction[0]?.['transform']).toBe('none');
  expect(reaction.at(-1)?.['transform']).toBe('none');
});
