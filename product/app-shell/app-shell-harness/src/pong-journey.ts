import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { hostSpace, tap } from './journey-gestures';
import type { JourneyHost } from './journey-types';
import {
  expectMultiplayerLoss,
  expectMultiplayerWin,
  prepareMultiplayerPair,
  tapFindOpponent,
} from './multiplayer-journey';
import { retirePreviousMultiplayer } from './multiplayer-search-recovery';
import { openMultiplayerFind } from './multiplayer-time-control-gesture';
import {
  createPongJourneyGuide,
  type PongJourneyStart,
  pongJourneyCourt,
  pongJourneyStart,
} from './pong-journey-court';

async function findPong(host: JourneyHost): Promise<PongJourneyStart> {
  await prepareMultiplayerPair(host);
  const find = async (ui: Driver) => {
    await hostSpace(ui);
    await tap(ui, 'game-menu-pong');
    await tap(ui, 'game-choice-multiplayer');
    await retirePreviousMultiplayer(ui);
    await openMultiplayerFind(ui);
    await tapFindOpponent(ui);
  };
  await host.act('findPongOpponent', find);
  await host.actAsGuest('findPongOpponent', find);
  let first: PongJourneyStart | null = null;
  await host.act('readPongAssignment', async (ui) => {
    first = await pongJourneyStart(ui);
  });
  validation.ok(first !== null, 'Alice has no Pong assignment');
  const start: PongJourneyStart = first;
  await host.actAsGuest('readPongAssignment', async (ui) => {
    const second = await pongJourneyStart(ui);
    validation.ok(
      second.gameId === start.gameId,
      'The people found different Pong games'
    );
    validation.ok(
      second.side !== start.side,
      'Both people received the same paddle'
    );
  });
  return start;
}

const PONG_TARGET_MS = 90_000;
const PONG_GUIDE_ROUND_MS = 80;
const PONG_GUIDE_ROUNDS = Math.ceil(PONG_TARGET_MS / PONG_GUIDE_ROUND_MS);

async function guidePongRound(
  host: JourneyHost,
  lead: ReturnType<typeof createPongJourneyGuide>,
  follow: ReturnType<typeof createPongJourneyGuide>
): Promise<boolean> {
  let finished = false;
  await host.act('guidePongBall', async (ui) => {
    finished = await lead(ui);
  });
  if (finished) return true;
  await host.actAsGuest('guidePongBall', async (ui) => {
    await follow(ui);
  });
  await host.elapse(PONG_GUIDE_ROUND_MS);
  return false;
}

export async function playPongJourney(
  host: JourneyHost
): Promise<PongJourneyStart> {
  const start = await findPong(host);
  const other = start.side === 'white' ? 'black' : 'white';
  const lead = createPongJourneyGuide(start.court, start.side, start.side);
  const follow = createPongJourneyGuide(start.court, other, start.side);
  const deadline = (await host.now()) + PONG_TARGET_MS;
  for (let round = 0; round < PONG_GUIDE_ROUNDS; round += 1) {
    if ((await host.now()) >= deadline) break;
    if (await guidePongRound(host, lead, follow)) return start;
  }
  throw new Error('Pong did not reach its target score within 90 seconds');
}

export async function observePongVictory(
  host: JourneyHost,
  start: PongJourneyStart
): Promise<void> {
  let first: Awaited<ReturnType<typeof pongJourneyCourt>> | null = null;
  await host.act('observePongVictory', async (ui) => {
    await expectMultiplayerWin(ui);
    first = await pongJourneyCourt(ui);
    validation.ok(first.stage === 'finished', 'Pong did not finish');
    const side = start.side === 'white' ? 'left' : 'right';
    validation.ok(first.winner === side, 'Alice did not win Pong');
    validation.ok(
      first.score[side] === start.targetScore,
      'Pong ended before its target'
    );
  });
  await host.actAsGuest('observePongDefeat', async (ui) => {
    await expectMultiplayerLoss(ui);
    const second = await pongJourneyCourt(ui);
    validation.ok(
      second.stage === 'finished' && second.winner === first?.winner,
      'The people see different Pong winners'
    );
    validation.ok(
      JSON.stringify(second.score) === JSON.stringify(first?.score),
      'The people see different final Pong scores'
    );
  });
}
