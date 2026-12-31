import { gameSessionLegalMoves } from '@product/game-session-shared/game-session-position';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { readGameSessionProbe } from './game-session-probe';
import { chooseGameSession, waitGameSessionSettled } from './game-session-ui';
import type { TurnHarnessGame } from './harness-game';
import { turnHarnessGameOf } from './harness-game-of';

export const GAME_SESSION_BOARD = 'game-session-board';

export function firstLegalMove(
  game: TurnHarnessGame,
  position: string
): string {
  const move =
    game.shared.turnGame.rules.legal(position)[0] ??
    game.fixtures.firstSideVictory[0];
  if (move === undefined)
    throw new Error(`${game.label}: the game offers no first move`);
  return move;
}

export async function gameSessionBoardTakes(
  s: ProductHarness,
  actor: string,
  action: string
): Promise<boolean> {
  const probe = await readGameSessionProbe(s, actor);
  return (
    probe?.current !== null &&
    probe?.current !== undefined &&
    probe.connected &&
    probe.live &&
    probe.current.status === 'active' &&
    probe.mySide === probe.current.turn &&
    gameSessionLegalMoves(
      probe.current,
      s.harness.composition.app.turnGames
    ).some((legal) => legal.startsWith(action)) &&
    (await (await actorUi(s, actor)).get(GAME_SESSION_BOARD).isVisible())
  );
}

export async function playOnGameSessionBoard(
  s: ProductHarness,
  actor: string,
  gesture: () => Promise<'made' | 'waiting'>
): Promise<string | null> {
  const before = await readGameSessionProbe(s, actor);
  if (before === null) throw new Error(`${actor} sees no Game Session screen`);
  if ((await gesture()) === 'waiting') return null;
  return waitGameSessionSettled(s, actor, before.settled);
}

async function sendsMove(
  s: ProductHarness,
  actor: string,
  move: { readonly uci: string; readonly ply: number }
): Promise<void> {
  await chooseGameSession(s, actor, { operation: 'move', ...move });
}

async function currentMove(
  s: ProductHarness,
  actor: string,
  gameId: string,
  move?: string
) {
  const game = turnHarnessGameOf(s, gameId);
  const probe = await readGameSessionProbe(s, actor);
  const current = probe?.current ?? probe?.cancelled;
  if (probe === null || current === null || current === undefined)
    throw new Error(`${game.label}: ${actor} sees no game session`);
  const uci = move ?? firstLegalMove(game, current.fen);
  return { game, probe, uci, ply: current.moves.length };
}

export const makeGameSessionMove = scenarioAction({
  name: 'makeGameSessionMove',
  act: async (s, actor: string, gameId: string, move?: string) => {
    const { game, probe, uci, ply } = await currentMove(s, actor, gameId, move);
    if (probe.gates['move'] !== true) return sendsMove(s, actor, { uci, ply });
    const { turns } = game.shared.automation;
    await turns.perform(await actorUi(s, actor), GAME_SESSION_BOARD, uci);
    await waitGameSessionSettled(s, actor, probe.settled);
  },
});

export const makeGameSessionMoveAtOnce = scenarioAction({
  name: 'makeGameSessionMoveAtOnce',
  act: async (s, actor: string, gameId: string) => {
    const { uci, ply } = await currentMove(s, actor, gameId);
    await sendsMove(s, actor, { uci, ply });
  },
});
