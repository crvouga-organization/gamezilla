import { expect, test } from 'bun:test';
import { assert } from '@platform/assert-shared/singleton';
import {
  measurePongFrames,
  pongFrameSystem,
} from '@product/pong-harness/pong-frame-probe';
import { PONG_FRAME_PROFILES } from '@product/pong-harness/pong-frame-profiles';
import type {
  FrameEvidence,
  PongFrameEvidence,
} from '@product/pong-harness/pong-frame-report';

const DISPLAYS_HZ = [59.94, 60, 120] as const;
const SEED = 4;

function shareWithin(evidence: readonly FrameEvidence[], most: number): number {
  assert.positive(evidence.length, 'a share needs something to count');
  return evidence.filter(({ value }) => value <= most).length / evidence.length;
}

async function play(displayHz: number): Promise<readonly PongFrameEvidence[]> {
  const games: PongFrameEvidence[] = [];
  for (const profile of Object.values(PONG_FRAME_PROFILES)) {
    const args = { ...profile, displayHz };
    await using run = await pongFrameSystem.run({ seed: SEED, args });
    const { errors, evidence } = await run.read(measurePongFrames);
    expect(errors).toBe(0);
    games.push(evidence);
  }
  return games;
}

// regression: the-ball-stood-still-in-every-tenth-refresh
test.each(DISPLAYS_HZ)(
  'the court moves by even steps at %p refreshes per second',
  async (displayHz) => {
    const games = await play(displayHz);
    const ball = games.flatMap(({ ballPace }) => ballPace);
    const paddle = games.flatMap(({ paddlePace }) => paddlePace);
    const contact = games.flatMap(({ bounceContact }) => bounceContact);
    expect(shareWithin(ball, 0.12)).toBeGreaterThanOrEqual(0.995);
    expect(shareWithin(paddle, 0.12)).toBeGreaterThanOrEqual(0.995);
    expect(shareWithin(contact, 1)).toBeGreaterThanOrEqual(0.99);
  }
);

test('the own paddle answers at the next refresh after a press at any moment', async () => {
  const answers = (await play(60)).flatMap(
    ({ paddleResponseSeconds }) => paddleResponseSeconds
  );
  expect(shareWithin(answers, 1 / 60 + 1e-6)).toBe(1);
});
