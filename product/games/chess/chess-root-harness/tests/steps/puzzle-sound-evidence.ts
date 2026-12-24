import { readPuzzleBoardSounds } from '@product/chess-puzzle-harness/chess-board-audio';
import { readGameCuesHeard } from '@product/game-session-harness/game-cues-heard';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { recall, remember } from '@product/test-world-harness/spec-world';

const boardKey = (actor: Actor) => 'puzzle-audio-start:' + actor;
const cueKey = (actor: Actor) => 'puzzle-cue-start:' + actor;

export async function markPuzzleSoundBoundary(w: HarnessWorld, actor: Actor) {
  remember(
    w,
    boardKey(actor),
    (await w.s.read(readPuzzleBoardSounds, actor)).length
  );
  remember(w, cueKey(actor), (await w.s.read(readGameCuesHeard, actor)).length);
}

function boundary(w: HarnessWorld, key: string): number {
  const start = recall(w, key);
  if (typeof start !== 'number')
    throw new Error('No actual audio boundary recorded');
  return start;
}

export async function recentPuzzleSounds(w: HarnessWorld, actor: Actor) {
  const start = boundary(w, boardKey(actor));
  await w.s.advanceTime(1000);
  return (await w.s.read(readPuzzleBoardSounds, actor)).slice(start);
}

export async function recentPuzzleCues(w: HarnessWorld, actor: Actor) {
  const start = boundary(w, cueKey(actor));
  await w.s.advanceTime(1000);
  return (await w.s.read(readGameCuesHeard, actor)).slice(start);
}
