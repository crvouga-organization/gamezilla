import { expect, test } from 'bun:test';
import { completeGameSessionParty } from '@product/app-shell-harness/game-session-party-journey';
import { requirePresent } from '@product/app-shell-harness/present-value';
import { QUORIDOR_HILL_PLAYABLE } from '@product/quoridor-harness/quoridor-playable';
import { delayedPartyHost } from './game-session-party-fixture';

// regression: party-journey-replays-stale-peer-turn
test('the party waits for the last accepted turn before choosing the next person', async () => {
  const { host, players, moves } = delayedPartyHost();
  const result = await completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE);
  expect(moves.slice(0, 4)).toEqual(['e2', 'b5', 'e8', 'h5']);
  expect(moves[9]).toBe('d4h');
  expect(result.status).toBe('completed');
  expect(result.outcome).not.toBe('');
  expect(result.ply).toBe(moves.length);
  expect(players).toEqual(
    players.map((_, i) => (i % 2 === 0 ? 'white' : 'black'))
  );
});

test('the recorded Hill position chooses a legal move past the occupied f5', () => {
  const game = QUORIDOR_HILL_PLAYABLE.shared;
  const actions = [
    'e2',
    'b5',
    'e8',
    'h5',
    'e3',
    'c5',
    'e7',
    'g5',
    'e4',
    'd4h',
    'e6',
    'd5h',
    'f4',
    'e4v',
    'd6',
    'f5',
  ];
  const position = game.turnGame.rules.replay(actions, actions.length);
  const action = game.automation.turns.choose(position, () => 0.25, null);
  expect(action).not.toBe('f5');
  if (action === null) throw new Error('the Hill position has no bot move');
  expect(game.turnGame.rules.legal(position)).toContain(action);
});

test('the party returns from review15 to live16 before choosing a human move', async () => {
  const { host, moves, returnsLive } = delayedPartyHost('reviewed');
  const result = await completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE);
  expect(returnsLive()).toBe(1);
  expect(moves.slice(0, 16)).toEqual([
    'e2',
    'b5',
    'e8',
    'h5',
    'e3',
    'c5',
    'e7',
    'g5',
    'e4',
    'd4h',
    'e6',
    'd5h',
    'f4',
    'e4v',
    'd6',
    'f5',
  ]);
  expect(moves[16]).toBe('f6');
  expect(result.status).toBe('completed');
  expect(result.ply).toBe(moves.length);
});

// regression: party-journey-chooses-before-bot-rebase
test('the party re-reads the acting board after Blue g6 rebases to f5', async () => {
  const { host, moves, rebased } = delayedPartyHost('rebased');
  const result = await completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE);
  expect(rebased()).toBe(true);
  expect(moves.slice(0, 16).join(',')).toBe(
    'e2,b5,e8,h5,e3,c5,e7,g5,e4,d4h,e6,d5h,f4,e4v,d6,f5'
  );
  expect(moves[16]).toBe('f6');
  expect(result.status).toBe('completed');
  expect(result.ply).toBe(moves.length);
});

test('both provisional g6 and authoritative f5 are real bot choices', () => {
  const game = QUORIDOR_HILL_PLAYABLE.shared;
  const actions = 'e2,b5,e8,h5,e3,c5,e7,g5,e4,d4h,e6,d5h,f4,e4v,d6'.split(',');
  const position = game.turnGame.rules.replay(actions, actions.length);
  expect(game.automation.turns.choose(position, () => 0.25, null)).toBe('g6');
  expect(game.automation.turns.choose(position, () => 0.75, null)).toBe('f5');
  const provisional = requirePresent(
    game.turnGame.rules.play(position, 'g6', '', actions),
    'the provisional g6 move'
  );
  expect(
    game.automation.turns.choose(provisional.position, () => 0.25, null)
  ).toBe('f5');
});

test('the party reselects a pending acting board without repeating a move', async () => {
  const fixture = delayedPartyHost();
  let delayed = false;
  const host = {
    ...fixture.host,
    act: async (
      name: string,
      gestures: Parameters<typeof fixture.host.act>[1]
    ) => {
      await fixture.host.act(name, gestures);
      if (
        name === 'readPartyBoard' &&
        fixture.moves.length === 16 &&
        !delayed
      ) {
        fixture.setReady(false);
        delayed = true;
      } else if (name === 'playPartyMove' && delayed) fixture.setReady(true);
    },
  };
  const finished = await completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE);
  expect(delayed).toBe(true);
  expect(fixture.returnsLive()).toBe(0);
  expect(finished.status).toBe('completed');
  expect(fixture.players).toHaveLength(14);
});

test('the party observes completion received when the acting device activates', async () => {
  const fixture = delayedPartyHost();
  let completedElsewhere = false;
  const host = {
    ...fixture.host,
    act: async (
      name: string,
      gestures: Parameters<typeof fixture.host.act>[1]
    ) => {
      await fixture.host.act(name, gestures);
      if (
        name === 'readPartyBoard' &&
        fixture.moves.length === 16 &&
        !completedElsewhere
      ) {
        for (const action of ['f5', 'd5', 'd7', 'g7', 'f6', 'e5'])
          fixture.externalMove(action);
        completedElsewhere = true;
      }
    },
  };
  const finished = await completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE);
  expect(completedElsewhere).toBe(true);
  expect(finished.status).toBe('completed');
  expect(finished.ply).toBe(22);
  expect(fixture.players).toHaveLength(8);
});

test('a failed party gesture retains its cause and bounded public board context', async () => {
  const fixture = delayedPartyHost();
  const cause = new Error('detached board');
  const host = {
    ...fixture.host,
    act: (name: string, gestures: Parameters<typeof fixture.host.act>[1]) =>
      fixture.host.act(name, (ui) =>
        gestures({
          ...ui,
          get: (id) => {
            const node = ui.get(id);
            if (id.startsWith('game-session-board-action-'))
              return {
                ...node,
                wait: async () => {
                  throw cause;
                },
              };
            if (id !== 'game-session-public') return node;
            return {
              ...node,
              attribute: async (attribute: string) => {
                const view: unknown = JSON.parse(
                  requirePresent(
                    await node.attribute(attribute),
                    'the public session'
                  )
                );
                if (typeof view !== 'object' || view === null)
                  throw new Error('the public session is not an object');
                return JSON.stringify({
                  ...view,
                  outcome: 'outcome'.repeat(1000),
                  extra: 'EXTRA_SENTINEL'.repeat(1000),
                });
              },
            };
          },
        })
      ),
  };
  const failure = await completeGameSessionParty(
    host,
    QUORIDOR_HILL_PLAYABLE
  ).then(
    () => undefined,
    (caught: unknown) => (caught instanceof Error ? caught : undefined)
  );
  expect(failure).toBeInstanceOf(Error);
  expect(failure?.cause).toBe(cause);
  const message = failure?.message ?? '';
  expect(message).toContain('Party action e2; chosen');
  expect(message).toContain('; latest');
  expect(message).not.toContain('EXTRA_SENTINEL');
  expect(message.length).toBeLessThan(1500);
});

test('a missing accepted move reports the chosen action and latest board', async () => {
  const fixture = delayedPartyHost();
  const host = {
    ...fixture.host,
    act: (name: string, gestures: Parameters<typeof fixture.host.act>[1]) =>
      fixture.host.act(name, (ui) =>
        gestures({
          ...ui,
          get: (id) => {
            const node = ui.get(id);
            if (id !== 'game-session-review-move-1') return node;
            const missing = async () => {
              throw new Error('Accepted move did not render');
            };
            return {
              ...node,
              wait: missing,
              expect: { ...node.expect, visible: missing },
            };
          },
        })
      ),
  };
  await expect(
    completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE)
  ).rejects.toThrow('Party action e2; chosen');
});

// regression: party-journey-replays-stale-peer-turn
test('an accepted party move stays readable when the result replaces the move menu', async () => {
  const fixture = delayedPartyHost();
  const host = {
    ...fixture.host,
    act: (name: string, gestures: Parameters<typeof fixture.host.act>[1]) =>
      fixture.host.act(name, (ui) =>
        gestures({
          ...ui,
          get: (id) => {
            if (
              name === 'readPartyBoard' &&
              id.startsWith('game-session-review-move-')
            )
              throw new Error('The result replaced the move menu');
            return ui.get(id);
          },
        })
      ),
  };
  const result = await completeGameSessionParty(host, QUORIDOR_HILL_PLAYABLE);
  expect(result.status).toBe('completed');
  expect(result.ply).toBe(fixture.moves.length);
});
