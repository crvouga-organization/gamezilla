import { expect, test } from 'bun:test';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { decideMatchIntent } from '@libs/game-matchmaking-shared-ts/match-intent';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { accountOf, sameAccount } from '../src/account';
import { CHOICES } from '../src/choices';
import { judge, NO_SECRETS, rememberedPlay } from '../src/rulings';

const NOW_MS = 1_800_000_000_000;

function openGame(people: number): MultiplayerGame {
  const { id, clock } = present(
    CHOICES.find(
      ({ seats, play, clock: { kind } }) =>
        seats === people && play === 'open' && kind === 'days'
    ),
    `an open game for ${String(people)}`
  );
  const ms = 'startMs' in clock ? clock.startMs : 0;
  const isGroup = people > 2;
  return {
    id: 'match',
    white_id: 'ada',
    black_id: 'bo',
    red_id: isGroup ? 'cleo' : null,
    blue_id: isGroup ? 'dan' : null,
    fen: APP.turnGames.forControl(id).initial(),
    pgn: '',
    revision: 0,
    turn: 'ada',
    outcome: 'ongoing',
    reason: null,
    time_control: id,
    white_ms: ms,
    black_ms: ms,
    red_ms: isGroup ? ms : null,
    blue_ms: isGroup ? ms : null,
    clock_at_ms: NOW_MS,
    paused_at_ms: null,
    draw_offer_by: 'bo',
    rematch_offer_by: null,
    rematch_of: null,
    white_rating: null,
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
    setup_ready: null,
  };
}

test.each([
  ['before both moved', 2, { revision: 1 }, ['aborted', 'account deletion']],
  ['later', 2, { revision: 2 }, ['black', 'account deletion']],
  ['in a game for four', 4, { revision: 0 }, ['draw', 'participant withdrew']],
  [
    'after the end',
    2,
    { revision: 2, outcome: 'white', reason: 'resignation', turn: '' },
    ['white', 'resignation'],
  ],
] as const)(
  'the model and the match room agree what happens when a player deletes the account %s',
  (_, people, change, [outcome, reason]) => {
    const game: MultiplayerGame = { ...openGame(people), ...change };
    const account = accountOf(game);
    const { next, refusals } = judge(
      {
        account,
        choice: present(
          CHOICES.find(({ id }) => id === account.choice),
          account.choice
        ),
        games: APP.turnGames,
        play: rememberedPlay(),
        nowMs: NOW_MS,
        secrets: NO_SECRETS,
        hindrances: () => [],
        occupations: () => [],
      },
      'ada',
      { kind: 'withdraw' }
    );
    const decided = accountOf(
      decideMatchIntent(
        game,
        { kind: 'withdraw', gameId: game.id, actorId: 'ada' },
        {
          started: account.underWay,
          nowMs: NOW_MS,
          rules: APP.turnGames,
        }
      )
    );
    expect(refusals).toEqual([]);
    expect(decided.ending).toEqual({ outcome, reason });
    expect(sameAccount(present(next, 'a ruling'), decided)).toBe(true);
  }
);
