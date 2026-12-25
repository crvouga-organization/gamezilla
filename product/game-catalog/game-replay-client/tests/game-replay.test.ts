import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import { openReplayActor } from '@product/game-session-client/replay-actor';
import replay from '../src/game-replay.actor';

function installReplay() {
  return installActorHost((name) => {
    if (name !== 'game-replay') return null;
    const [caller, worker] = localPorts();
    replay(worker);
    return caller;
  });
}

test('the registry replays the same chess game from PGN or actions and checks every seek', async () => {
  const uninstall = installReplay();
  const actor = openReplayActor();
  try {
    const fen = TURN_GAMES.byId('chess').initial();
    const rules = TURN_GAMES.turnsForPosition(fen);
    if (!actor || !rules) throw new Error('Missing registered replay');
    const actions = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'];
    const game = {
      fen: rules.replay(actions, actions.length),
      actions,
      pgn: '',
    };
    const moves = rules.moves(game.fen, '', actions);
    const request = {
      kind: 'review',
      game,
      sides: ['white', 'black'],
    } as const;
    expect(await actor.ask(request)).toEqual([moves]);
    expect(
      await actor.ask({
        kind: 'history',
        gameId: rules.id,
        games: [
          { fen: game.fen, pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 *', actions: [] },
        ],
      })
    ).toEqual([moves]);
    for (let ply = 0; ply <= actions.length; ply++) {
      expect(await actor.ask({ ...request, ply })).toBe(
        rules.replay(actions, ply)
      );
    }
    await expect(
      actor.ask({ ...request, game: { ...game, fen } })
    ).rejects.toThrow('does not match');
    await expect(actor.ask({ ...request, ply: -1 })).rejects.toThrow(
      'Invalid actor input'
    );
  } finally {
    actor?.stop();
    uninstall();
  }
});
