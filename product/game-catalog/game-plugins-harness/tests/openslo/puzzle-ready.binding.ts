import { join } from 'node:path';
import { isPlainRecord } from '@platform/message-shared/message';
import type { MeasureContext } from '@platform/openslo-shared/registry';
import { bindObjectives } from '@platform/openslo-shared/registry';
import { PUZZLE_READINESS_PROBE } from '@product/game-puzzle-client/puzzle-readiness-timing';
import {
  isNonEmptyString,
  isNonNegativeInteger,
  isNullOrNonNegativeInteger,
} from '@product/game-puzzle-shared/play-attr';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import { readPuzzleOnBoard } from '@product/game-session-harness/puzzle-probe';
import {
  moveOnWithoutWaiting,
  openGamePuzzles,
  skipGamePuzzle,
} from '@product/game-session-harness/puzzle-screen';
import { startSpace } from '@product/spaces-harness/space-actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { nodeText } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness, turnGamesHeldTo } from '../conformance-world';

const SOLVER = 'alice';
const MOVES_ON = 20;
const GIVE_UP_MS = 10_000;
const STEP_MS = 5;

type Sample = { readonly atMs: number; readonly value: number };

const MAX_POLLS = Math.ceil(GIVE_UP_MS / STEP_MS) + 1;

function validTransition(record: Record<string, unknown>, text: string) {
  const { to, shownMs, readyMs } = record;
  if (
    !isNonEmptyString(to) ||
    !isNonNegativeInteger(shownMs) ||
    !isNullOrNonNegativeInteger(readyMs) ||
    (readyMs !== null && readyMs < shownMs)
  )
    throw new Error(`Invalid puzzle timing: ${text}`);
  return { to, shownMs, readyMs };
}

async function readTransition(s: OpenHarness, from: string) {
  const text = await s.read(nodeText, SOLVER, [PUZZLE_READINESS_PROBE]);
  if (!text) return null;
  const raw: unknown = JSON.parse(text);
  if (raw === null) return null;
  if (!isPlainRecord(raw)) throw new Error(`Invalid puzzle timing: ${text}`);
  const { from: previous, to } = raw;
  if (previous !== from || to === from) return null;
  return validTransition(raw, text);
}

async function measureTransition(s: OpenHarness) {
  await s.apply(skipGamePuzzle, SOLVER);
  const from = await s.read(readPuzzleOnBoard, SOLVER);
  if (from === null)
    throw new Error('The finished puzzle has no board identity');
  const now = () => s.read((world) => world.harness.clock.now());
  const atMs = await now();
  await s.apply(moveOnWithoutWaiting, SOLVER);
  const deadline = (await now()) + GIVE_UP_MS;
  let reading: Awaited<ReturnType<typeof readTransition>> = null;
  for (let poll = 0; poll < MAX_POLLS; poll += 1) {
    reading = await readTransition(s, from);
    if (reading && reading.readyMs !== null) return { atMs, from, ...reading };
    if ((await now()) >= deadline) break;
    await s.advanceTime(STEP_MS);
  }
  return {
    atMs,
    from,
    to: reading?.to ?? null,
    shownMs: reading?.shownMs ?? null,
    readyMs: null,
  };
}

async function nextPuzzleReadyTimes(
  game: TurnHarnessGame,
  endMs: number
): Promise<readonly Sample[]> {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, SOLVER);
  await s.apply(startSpace, SOLVER);
  await s.apply(openGamePuzzles, SOLVER, game.shared.id);
  const transitions: Awaited<ReturnType<typeof measureTransition>>[] = [];
  try {
    for (let index = 0; index < MOVES_ON; index += 1)
      transitions.push(await measureTransition(s));
  } finally {
    const reportDir = process.env['HARNESS_REPORT_DIR'];
    if (reportDir)
      await Bun.write(
        join(reportDir, `puzzle-ready-${game.shared.id}.json`),
        JSON.stringify(transitions, null, 2)
      );
  }
  const endedAtMs = await s.read((world) => world.harness.clock.now());
  return transitions.map(({ atMs, readyMs }) => ({
    atMs: endMs - (endedAtMs - atMs),
    value: (readyMs ?? GIVE_UP_MS) / 1000,
  }));
}

async function readyTimes(context: MeasureContext) {
  const samples: Sample[] = [];
  for (const game of turnGamesHeldTo(
    'product/play/specs/puzzle-ready.openslo.yaml'
  ))
    samples.push(...(await nextPuzzleReadyTimes(game, context.endMs)));
  return { kind: 'samples' as const, samples };
}

bindObjectives({
  spec: 'puzzle-ready',
  measure: { 'next-puzzle-ready-time': readyTimes },
  nowMs: () => Date.UTC(2026, 9, 5, 12),
});
