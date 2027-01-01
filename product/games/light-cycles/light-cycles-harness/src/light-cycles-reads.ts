import { present } from '@platform/assert-shared/present';
import { gameSessionSeatName } from '@product/game-session-harness/game-session-reads';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  LIGHT_CYCLES_RIDER_NAMES,
  type LightCyclesRiderName,
  lightCyclesBoard,
  lightCyclesBoardShown,
  lightCyclesRider,
} from './light-cycles-board-view';
import { everyoneSeeing, lightCyclesObserver } from './light-cycles-lineup';

const SEATS = ['white', 'black', 'red', 'blue'] as const;

export async function riderShown(
  s: ProductHarness,
  rider: LightCyclesRiderName,
  actor?: string
) {
  return lightCyclesRider(s, rider, actor ?? lightCyclesObserver(s));
}

export async function steeringShown(
  s: ProductHarness,
  actor: string,
  rider: LightCyclesRiderName
): Promise<{ readonly offered: boolean; readonly status: string }> {
  const board = await lightCyclesBoard(s, actor);
  if (board === null) return { offered: false, status: 'none' };
  const index = LIGHT_CYCLES_RIDER_NAMES.indexOf(rider);
  const turn = (await actorUi(s, actor)).get(
    `${board.board}-arena-steer-${index}-up`
  );
  const offered =
    (await turn.isVisible()) && (await turn.attribute('disabled')) === null;
  return { offered, status: board.steering };
}

export async function seatShown(
  s: ProductHarness,
  actor: string,
  rider: LightCyclesRiderName
): Promise<{ readonly kind: string; readonly person: string } | null> {
  const game = (await readGameSessionScreen(s, actor))?.current;
  if (game == null) return null;
  return game[
    present(
      SEATS[LIGHT_CYCLES_RIDER_NAMES.indexOf(rider)],
      'SEATS[LIGHT_CYCLES_RIDER_NAMES.indexOf(rider)]'
    )
  ];
}

export async function gameSessionStatusShown(
  s: ProductHarness,
  actor: string
): Promise<string> {
  return (await readGameSessionScreen(s, actor))?.current?.status ?? 'none';
}

export async function arenaShown(s: ProductHarness, actor?: string) {
  return lightCyclesBoardShown(s, actor ?? lightCyclesObserver(s));
}

export async function roundWinsShown(
  s: ProductHarness,
  actor?: string
): Promise<Partial<Record<LightCyclesRiderName, number>>> {
  const board = await arenaShown(s, actor);
  return Object.fromEntries(
    board.riders.map((rider) => [rider.name, rider.score])
  );
}

export async function bannersShown(s: ProductHarness): Promise<string[]> {
  const shown: string[] = [];
  for (const person of await everyoneSeeing(s))
    shown.push((await lightCyclesBoardShown(s, person)).overlay);
  return shown;
}

export async function gameSeenBy(s: ProductHarness, actor: string) {
  const board = await lightCyclesBoardShown(s, actor);
  return {
    round: board.round,
    phase: board.phase,
    targetScore: board.targetScore,
    banner: board.overlay,
    crashes: board.crashes,
    riders: board.riders.map(({ steeredHere: _here, ...rider }) => rider),
  };
}

export async function gamesSeenBy(
  s: ProductHarness,
  first: string,
  second: string
) {
  return [await gameSeenBy(s, first), await gameSeenBy(s, second)] as const;
}

export async function botShown(
  s: ProductHarness,
  actor: string,
  rider: LightCyclesRiderName
): Promise<{ readonly bot: boolean; readonly level: string | null }> {
  const side = present(
    SEATS[LIGHT_CYCLES_RIDER_NAMES.indexOf(rider)],
    'SEATS[LIGHT_CYCLES_RIDER_NAMES.indexOf(rider)]'
  );
  const seat = await seatShown(s, actor, rider);
  const ui = await actorUi(s, actor);
  const difficulty = ui.get(`play-bots-${side}-difficulty`);
  if (await difficulty.isVisible()) {
    const selected = await difficulty.attribute('data-value');
    if (selected === 'easy' || selected === 'medium' || selected === 'hard')
      return { bot: seat?.kind === 'bot', level: selected };
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const option = ui.get(`play-bots-${side}-difficulty-${level}`);
      if (
        (await option.isVisible()) &&
        (await option.attribute('aria-checked')) === 'true'
      )
        return { bot: seat?.kind === 'bot', level };
    }
  }
  const text = (await gameSessionSeatName(s, actor, side)) ?? '';
  const level = text.match(/\((easy|medium|hard)\)/)?.[1] ?? null;
  return { bot: seat?.kind === 'bot' || text.startsWith('Bot'), level };
}

export async function identityShown(
  s: ProductHarness,
  actor: string
): Promise<string> {
  const me = (await readGameSessionScreen(s, actor))?.me;
  if (me === undefined) throw new Error(`${actor} sees no game session`);
  return me;
}
