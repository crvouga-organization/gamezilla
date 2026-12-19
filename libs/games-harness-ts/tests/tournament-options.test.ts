import { expect, test } from 'bun:test';
import {
  competitiveGame,
  tournamentResults,
} from '@libs/game-session-client-ts/weekly-standings';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@libs/game-session-harness-ts/harness-game';
import { initialHarnessPosition } from '@libs/game-session-harness-ts/simulation-fixtures';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  ChangeTournament,
  TournamentsAttr,
  tournamentRevision,
} from '@libs/game-session-shared-ts/space-tournament';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import type { Message } from '@pkgs/message-shared-ts/message';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import {
  createTurnGames,
  gameFamily,
  gameSides,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

const games = createTurnGames(HARNESS_GAMES.map((g) => g.shared.registration));
const identify = (fen: string) => competitiveGame(games, fen);
const people = ['alice', 'bob', 'carol', 'dan'];
const room = createSpaceModule(
  assertRoomModuleName('tournament-options'),
  HARNESS_GAMES.map((g) => g.shared),
  { now: () => 0, random: () => 0, authority: true }
);

function space() {
  let state = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(people.map((p) => [p, { joinedAt: '2026-01-01' }]))
    ),
  };
  let sequence = 0;
  const sessions = () => GameSessionsAttr.from(state);
  const current = () => present(sessions().current, 'game');
  const entry = () => present(TournamentsAttr.from(state)[0], 'tournament');
  function send(actor: string, payload: Message, accepted = true) {
    const ts = ++sequence;
    const result = room.decide(
      state,
      { id: 'command-' + ts, ts, payload },
      actor
    );
    if (!result.ok && accepted) throw new Error(JSON.stringify(result.error));
    expect(result.ok).toBe(accepted);
    if (result.ok) state = result.events.reduce(room.reduce, state);
  }
  function play(actor: string, input: GameSessionInput, accepted = true) {
    const game = sessions().current;
    send(
      actor,
      ChangeGameSession({
        ...input,
        gameId: game?.id ?? null,
        revision: game?.revision ?? 0,
      }),
      accepted
    );
  }
  return { send, play, sessions, current, entry };
}

function register(variant: HarnessGame, options?: string[]) {
  const game = variant.shared.id;
  const table = space();
  const { send, entry, play, current, sessions } = table;
  send(
    'alice',
    ChangeTournament({
      operation: 'create',
      game,
      ...(options && { options }),
    })
  );
  const { id, seats } = entry();
  expect(seats).toBe(gameSides(games.byId(game)).length);
  for (const person of people.slice(1, seats))
    send(person, ChangeTournament({ operation: 'join', id }));
  send(
    'alice',
    ChangeTournament({
      operation: 'start',
      id,
      expected: tournamentRevision(entry()),
    })
  );
  expect(entry().options).toEqual(options);
  function pair() {
    send(
      'alice',
      ChangeTournament({
        operation: 'pair',
        id,
        players: entry().players,
        previous: sessions().current?.id ?? null,
      })
    );
    const paired = current();
    expect(paired.status).toBe('configuring');
    for (const side of paired.sides.slice(1))
      play(paired[side].person, { operation: 'accept', side });
    return current();
  }
  function start() {
    const game = current();
    const setups = isTurnHarnessGame(variant)
      ? variant.fixtures.setups
      : undefined;
    for (const side of game.sides)
      play(game[side].person, { operation: 'ready', setup: setups?.[side] });
    play('alice', { operation: 'start' });
    expect(current().status).toBe('active');
    return current();
  }
  return { ...table, pair, start, id };
}

function rejected(game: string, options: string[]) {
  const table = space();
  table.send(
    'alice',
    ChangeTournament({ operation: 'create', game, options }),
    false
  );
}

const variants: Record<string, { options: string[]; change: string }> = {
  'connect-four': {
    options: ['pop-out', '8x7', 'series-2'],
    change: 'classic',
  },
  battleship: { options: ['streak', 'powers-on'], change: 'powers-off' },
  hearts: { options: ['single', 'spot'], change: 'single' },
  pong: { options: ['scoring=rally', '13'], change: '5' },
  'light-cycles': {
    options: ['grand', 'hyper', 'finite', 'torus', 'powers-overdrive', '8'],
    change: 'compact',
  },
};

for (const variant of HARNESS_GAMES) {
  const game = variant.shared.id;
  const family = gameFamily(games.byId(game));
  const config = games.byId(game).configuration;
  test(
    game + ' accepts unrestricted tournament play when options are omitted',
    () => {
      const table = register(variant);
      const paired = table.pair();
      expect(paired.tournamentRules).toBeUndefined();
      if (variant.configurationChoices) {
        const [choice] = variant.configurationChoices;
        table.play('alice', { operation: 'rules', choice });
        expect(table.current().fen).toBe(
          present(config?.apply(paired.fen, choice), choice)
        );
      }
      expect(table.start().tournamentId).toBe(table.id);
    }
  );

  if (!config) {
    test(
      game + ' refuses even an empty options list without configurable rules',
      () => {
        rejected(game, []);
        rejected(game, ['classic']);
      }
    );
    continue;
  }

  const custom = present(variants[family], game + ' variant');
  test(game + ' refuses invalid options even after valid commands', () => {
    rejected(game, [...custom.options, 'invalid-option']);
  });
  for (const options of [[], custom.options]) {
    const label = options.length ? 'custom' : 'default';
    test(
      game + ' locks the ' + label + ' rules from pairing through start',
      () => {
        const table = register(variant, options);
        const paired = table.pair();
        const initial = initialHarnessPosition(variant.shared, paired.id);
        const expected = options.reduce(
          (fen, choice) => present(config.apply(fen, choice), choice),
          initial
        );
        expect(paired.fen).toBe(expected);
        expect(paired.tournamentRules).toBe(table.id);
        const choice = options.length
          ? custom.change
          : present(variant.configurationChoices, game)[0];
        expect(present(config.apply(expected, choice), choice)).not.toBe(
          expected
        );
        table.play('alice', { operation: 'rules', choice }, false);
        expect(table.current()).toEqual(paired);
        const live = table.start();
        expect(live.tournamentId).toBe(table.id);
        expect(live.tournamentRules).toBe(table.id);
        expect(live.fen).toBe(expected);
        if (family === 'light-cycles' && options.length)
          expect(games.simulation(game)?.codec.decode(live.fen)).toMatchObject({
            width: 52,
            height: 36,
            speed: 'hyper',
            trailLimit: 24,
            torus: true,
            powers: 'overdrive',
            targetScore: 8,
          });
      }
    );
  }
}

test('cooperative Endless Rally cannot be the fixed Pong variant', () => {
  rejected('pong', ['scoring=survival', '13']);
});

test('only the paired Pop Out game scores, even with identical players and rules', () => {
  const game = 'connect-four';
  const variant = present(
    HARNESS_GAMES.find((g) => g.shared.id === game),
    game
  );
  const options = ['pop-out', '8x7'];
  const table = register(variant, options);
  table.play('alice', { operation: 'create', game, mode: 'vs-human' });
  for (const choice of options)
    table.play('alice', { operation: 'rules', choice });
  table.play('bob', { operation: 'claim', side: 'black' });
  const casual = table.start();
  expect(casual.tournamentId).toBeUndefined();
  table.play('alice', { operation: 'resign' });
  const paired = table.pair();
  expect(paired.fen).toBe(casual.fen);
  table.start();
  for (const [ply, column] of [7, 0, 7, 0, 7, 0, 7].entries())
    table.play(ply % 2 ? 'bob' : 'alice', {
      operation: 'move',
      uci: 'p81:' + column,
      ply,
    });
  const current = table.current();
  expect(current.status).toBe('completed');
  const history = [
    ...table.sessions().history,
    { ...current, id: 'unlocked', tournamentRules: undefined },
    { ...current, id: 'wrong-lock', tournamentRules: 'another-cup' },
  ];
  const result = tournamentResults(
    table.entry(),
    { history, current },
    identify
  );
  expect(result.finished).toBe(true);
  expect(result.fixtures[0]?.game?.id).toBe(paired.id);
  expect(result.players.map((row) => [row.person, row.points])).toEqual([
    ['alice', 3],
    ['bob', 0],
  ]);
});
