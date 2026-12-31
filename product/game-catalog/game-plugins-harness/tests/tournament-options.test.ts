import { expect, test } from 'bun:test';
import { gameFamily, gameSides } from '@platform/turn-game-shared/game-rules';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import { tournamentResults } from '@product/game-session-client/weekly-standings';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@product/game-session-harness/harness-game';
import { initialHarnessPosition } from '@product/game-session-harness/simulation-fixtures';
import {
  ChangeTournament,
  tournamentRevision,
} from '@product/game-session-shared/space-tournament';
import { present } from './present-value';
import {
  tournamentRules as games,
  identify,
  tournamentRoom,
} from './tournament-room';

const people = ['alice', 'bob', 'carol', 'dan'];

function register(variant: HarnessGame, options?: string[]) {
  const game = variant.shared.id;
  const table = tournamentRoom(people);
  const { send, entry, play, current } = table;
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
    table.pair(entry().players);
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
      play(game[side].person, { operation: 'ready' });
    play('alice', { operation: 'start' });
    expect(current().status).toBe('active');
    if (setups !== undefined) {
      for (const side of game.sides) {
        const setup = setups[side];
        if (setup !== undefined)
          play(game[side].person, { operation: 'setup', setup });
      }
    }
    return current();
  }
  return { ...table, pair, start, id };
}

function rejected(game: string, options: string[]) {
  const table = tournamentRoom(people);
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
          present(
            config?.apply(
              paired.fen,
              choice,
              `${paired.id}:${paired.revision}`
            ),
            choice
          )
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

  const [option, change] = present(variant.configurationChoices, game);
  const custom = variants[family] ?? { options: [option], change };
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
          (fen, choice) =>
            present(config.apply(fen, choice, paired.id), choice),
          initial
        );
        expect(paired.fen).toBe(expected);
        expect(paired.tournamentRules).toBe(table.id);
        const choice = options.length ? custom.change : option;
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
