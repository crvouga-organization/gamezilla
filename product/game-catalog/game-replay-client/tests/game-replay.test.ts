import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import { TURN_GAMES } from '@product/game-catalog-shared/turn-games';
import {
  openContinuationActor,
  openReplayActor,
} from '@product/game-session-client/replay-actor';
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

test('the replay registry matches each game’s position keys including the opening and skips unreadable boards', async () => {
  const uninstall = installReplay();
  const actor = openContinuationActor();
  try {
    if (!actor) throw new Error('Missing replay actor');
    for (const gameId of [
      'chess',
      'connect-four',
      'quoridor',
      'quoridor-four',
      'quoridor-hill',
    ]) {
      const initial = TURN_GAMES.byId(gameId).initial();
      const key = TURN_GAMES.capability(gameId, 'history')?.positionKey?.(
        initial
      );
      if (!key) throw new Error('Missing position key for ' + gameId);
      const page = await actor.ask({
        kind: 'continuations',
        key,
        start: null,
        suffix: [],
        games: [
          {
            gameId,
            notation: ['opening', 'skipped', 'other'],
            outcome: 'won',
            positions: [initial, 'invalid', initial, initial],
          },
        ],
      });
      expect(page.matches).toEqual([{ visits: [0, 2, 3], first: 0 }]);
      expect(page.choices.map(({ label }) => label)).toEqual([
        'opening',
        'other',
      ]);
    }
  } finally {
    actor?.stop();
    uninstall();
  }
});

test('transpositions and suffixes match only complete moves, counting each reply once per game', async () => {
  const uninstall = installReplay();
  const actor = openContinuationActor();
  try {
    if (!actor) throw new Error('Missing replay actor');
    const initial = TURN_GAMES.byId('chess').initial();
    const rules = TURN_GAMES.turnsForPosition(initial);
    const key = TURN_GAMES.capability('chess', 'history')?.positionKey?.(
      initial
    );
    if (!rules || !key) throw new Error('Missing chess replay rules');
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const actions = [...cycle, 'g1f3', 'e7e5'];
    const moves = rules.moves(
      rules.replay(actions, actions.length),
      '',
      actions
    );
    const line = {
      gameId: 'chess',
      notation: moves.map((move) => move.label),
      positions: [initial, ...moves.map((move) => move.after)],
      outcome: 'lost',
    } as const;
    const query = {
      kind: 'continuations',
      key,
      start: null,
      suffix: [],
      games: [line],
    } as const;
    const result = await actor.ask(query);
    expect(result.matches).toEqual([{ visits: [0, 4], first: 0 }]);
    expect(result.choices).toEqual([
      { label: 'Nf3', count: 1, won: 0, lost: 1, draw: 0 },
    ]);
    expect(await actor.ask({ ...query, suffix: ['Nf3', 'e5'] })).toEqual({
      matches: [{ visits: [0, 4], first: 6 }],
      choices: [],
    });
    expect(
      (await actor.ask({ ...query, suffix: ['Nf3', 'e'] })).matches[0]?.first
    ).toBeNull();
    await expect(actor.ask({ ...query, start: -1 })).rejects.toThrow(
      'Invalid actor input'
    );
    await expect(
      actor.ask({ ...query, games: [{ ...line, positions: [] }] })
    ).rejects.toThrow('Invalid actor input');
  } finally {
    actor?.stop();
    uninstall();
  }
});
