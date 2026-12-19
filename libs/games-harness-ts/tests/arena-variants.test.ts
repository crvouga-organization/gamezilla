import { expect, test } from 'bun:test';
import {
  type HarnessGame,
  isTurnHarnessGame,
} from '@libs/game-session-harness-ts/harness-game';
import {
  scriptedRandom,
  splitCommittedProposal,
} from '@libs/game-session-harness-ts/played-rules';
import { finishingSimulationExample } from '@libs/game-session-harness-ts/simulation-fixtures';
import {
  competitiveGame,
  tournamentResults,
} from '@libs/game-session-shared-ts/competition-results';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import { gameSessionCommandPermission } from '@libs/game-session-shared-ts/game-session-permissions';
import { finishGameSession } from '@libs/game-session-shared-ts/game-session-play';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { selectRoomSimulation } from '@libs/game-session-shared-ts/simulation-room-selection';
import { beginningSimulationExecution } from '@libs/game-session-shared-ts/simulation-session-launch';
import { CheckpointSimulation } from '@libs/game-session-shared-ts/simulation-session-state';
import {
  ChangeTournament,
  type Tournament,
  TournamentsAttr,
  tournamentRevision,
} from '@libs/game-session-shared-ts/space-tournament';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import { ApplySpaceMembership } from '@libs/spaces-shared-ts/space-service-command';
import type { Message } from '@pkgs/message-shared-ts/message';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import {
  createTurnGames,
  gameSides,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

const START_TIME = 120_000;
const games = HARNESS_GAMES.map((g) => g.shared);
const rules = createTurnGames(games.map((g) => g.registration));
const identify = (fen: string) => competitiveGame(rules, fen);
const members = 'alice bob carol dan eve frank gia hank ivy'.split(' ');
const chess = present(
  HARNESS_GAMES.find((g) => g.shared.id === 'chess'),
  'chess'
);

function arenaRoom() {
  let ts = 0;
  let random = () => 0;
  const room = createSpaceModule(assertRoomModuleName('arena'), games, {
    now: () => ts,
    random: () => random(),
    authority: true,
  });
  let state = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(members.map((p) => [p, { joinedAt: '2026-01-01' }]))
    ),
  };
  const sessions = () => GameSessionsAttr.from(state);
  const current = () => present(sessions().current, 'game');
  const entry = () => present(TournamentsAttr.from(state)[0], 'Arena');
  const scores = () => tournamentResults(entry(), sessions(), identify);
  function send(actor: string, payload: Message, accepted = true) {
    const id = 'command-' + ++ts;
    const result = room.decide(state, { id, ts, payload }, actor);
    if (!result.ok && accepted) throw new Error(JSON.stringify(result.error));
    expect(result.ok).toBe(accepted);
    if (result.ok) state = result.events.reduce(room.reduce, state);
    return ts;
  }
  function nextCommandAt(time: number) {
    ts = time - 1;
  }
  const simulation = () =>
    present(selectRoomSimulation(state, rules, null), 'simulation');
  function deal(draws: readonly number[]) {
    random = scriptedRandom(draws);
  }
  return {
    send,
    nextCommandAt,
    simulation,
    deal,
    sessions,
    current,
    entry,
    scores,
  };
}

function space(variant: HarnessGame) {
  const room = arenaRoom();
  const { send, sessions, current, entry } = room;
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
  function pair(players: string[], accepted = true) {
    send(
      'alice',
      ChangeTournament({
        operation: 'pair',
        id: entry().id,
        players,
        previous: sessions().current?.id ?? null,
      }),
      accepted
    );
  }
  function ready() {
    const game = current();
    const fixtures = isTurnHarnessGame(variant) ? variant.fixtures : undefined;
    room.deal(fixtures?.knownDeal?.draws ?? []);
    for (const side of game.sides)
      if (game[side].kind === 'invitation')
        play(game[side].person, { operation: 'accept', side });
    for (const side of game.sides)
      play(game[side].person, {
        operation: 'ready',
        setup: fixtures?.setups?.[side],
      });
  }
  return { ...room, play, pair, ready };
}

function victory(variant: HarnessGame, table: ReturnType<typeof space>) {
  const { current, play, send } = table;
  if (!isTurnHarnessGame(variant)) {
    const view = table.simulation();
    send(
      ROOM_SERVICE_IDENTITY,
      CheckpointSimulation({
        gameId: view.id,
        previousEpoch: null,
        execution: beginningSimulationExecution(view, [], null),
        position: finishingSimulationExample(variant).expectedPosition,
      })
    );
    return;
  }
  for (const [ply, uci] of variant.fixtures.firstSideVictory.entries()) {
    const game = current();
    const commitments = splitCommittedProposal(uci);
    if (commitments === null)
      play(game[game.turn].person, { operation: 'move', uci, ply });
    else
      for (const [i, side] of game.awaiting.entries())
        play(game[side].person, {
          operation: 'commit',
          commitment: present(commitments[i], side),
          ply,
        });
  }
}

function manage(entry: Tournament, operation: 'start' | 'close') {
  return ChangeTournament({
    operation,
    id: entry.id,
    expected: tournamentRevision(entry),
  });
}

function arena(variant: HarnessGame, entrants?: number, durationMinutes = 15) {
  const table = space(variant);
  const { send, entry } = table;
  const game = variant.shared.id;
  send(
    'alice',
    ChangeTournament({
      operation: 'create',
      game,
      format: 'arena',
      durationMinutes,
    })
  );
  const { id, seats } = entry();
  expect(seats).toBe(gameSides(rules.byId(game)).length);
  expect(entry().endsAt).toBeUndefined();
  const join = ChangeTournament({ operation: 'join', id });
  for (const member of members.slice(1, entrants ?? seats)) {
    if (entry().players.length === seats - 1)
      send('alice', manage(entry(), 'start'), false);
    send(member, join);
  }
  if (entrants === 8) send('ivy', join, false);
  table.nextCommandAt(START_TIME);
  const startTime = send('alice', manage(entry(), 'start'));
  const endsAt = startTime + durationMinutes * 60_000;
  expect(entry()).toMatchObject({
    format: 'arena',
    first: 0,
    durationMinutes,
    endsAt,
  });
  send('ivy', join, false);
  return { ...table, id, endsAt };
}

for (const variant of HARNESS_GAMES) {
  test(variant.shared.id +
    ' scores repeated Arena games in rotating seat order', () => {
    const table = arena(variant);
    const { pair, ready, play, scores, current, entry } = table;
    const played: string[] = [];
    const winners = new Set<string>();
    for (let i = 0; i < entry().seats; i++) {
      const before = scores();
      const { people } = present(before.fixtures.at(-1), 'next table');
      expect(new Set(people)).toEqual(new Set(entry().players));
      pair([...people].reverse(), false);
      pair(people);
      expect(current().tournamentSeats).toEqual(people);
      ready();
      play('alice', { operation: 'start' });
      expect(current()).toMatchObject({
        status: 'active',
        tournamentId: table.id,
        tournamentPairing: table.id,
      });
      expect(scores()).toEqual(before);
      pair(people, false);
      victory(variant, table);
      const game = current();
      expect(game.status).toBe('completed');
      expect(game.outcome).toStartWith('white wins');
      played.push(game.id);
      winners.add(game.white.person);
      const after = scores();
      expect(after.fixtures.map((f) => f.game?.id ?? null)).toEqual([
        ...played,
        null,
      ]);
      expect(after.byes).toEqual([]);
      for (const row of after.players)
        expect(row.points).toBe(winners.has(row.person) ? 3 : 0);
    }
    expect(winners.size).toBe(entry().seats);
  }, 30_000);
}

test('only Arena accepts a duration and it must be one of the four presets', () => {
  const create = { operation: 'create', game: 'chess' };
  const request = { ...create, format: 'arena' };
  for (const durationMinutes of [5, 15, 30, 60])
    arena(chess, 2, durationMinutes);
  for (const payload of [
    request,
    { ...request, durationMinutes: 10 },
    { ...create, durationMinutes: 15 },
    { ...create, format: 'swiss', durationMinutes: 15 },
  ])
    expect(ChangeTournament.validatePayload(payload)).toBe(false);
});

test('eight entrants each play once before another Arena table repeats a player', () => {
  const { scores, pair, ready, play, current } = arena(chess, 8);
  const played: string[] = [];
  for (let i = 0; i < 4; i++) {
    const { people } = present(scores().fixtures.at(-1), 'next table');
    played.push(...people);
    pair(people);
    ready();
    play('alice', { operation: 'start' });
    play(current().black.person, { operation: 'resign' });
  }
  expect(played.sort()).toEqual(members.slice(0, 8));
});

test('an Arena can pair the remaining players when the next opponent leaves the space', () => {
  const { send, scores, pair, ready, play, current } = arena(chess, 4);
  expect(scores().fixtures[0]?.people).toEqual(['alice', 'bob']);
  send(
    ROOM_SERVICE_IDENTITY,
    ApplySpaceMembership({ memberId: 'bob', change: 'left' })
  );
  const next = present(scores().fixtures[0], 'replacement pairing');
  expect(next.people).not.toContain('bob');
  pair(next.people);
  ready();
  play('alice', { operation: 'start' });
  play(current().black.person, { operation: 'resign' });
  expect(scores().fixtures[0]?.game?.id).toBe(current().id);
});

test('a departing invitee cancels Arena setup and frees the table', () => {
  const { send, scores, pair, current } = arena(chess, 4);
  pair(['alice', 'bob']);
  send(
    ROOM_SERVICE_IDENTITY,
    ApplySpaceMembership({ memberId: 'bob', change: 'left' })
  );
  expect(current().status).toBe('cancelled');
  const next = present(scores().fixtures.at(-1), 'replacement pairing');
  expect(next.people).not.toContain('bob');
  pair(next.people);
  expect(current().status).toBe('configuring');
});

for (const phase of ['setup', 'play']) {
  test.each(['leaving the space', 'withdrawing'])(
    'an Arena spectator %s during ' + phase + ' preserves assigned seats',
    (action) => {
      const { send, scores, pair, ready, play, current, id } = arena(chess, 4);
      pair(['alice', 'bob']);
      ready();
      play('alice', { operation: 'start' });
      play('bob', { operation: 'resign' });
      const next = present(scores().fixtures.at(-1), 'second pairing');
      expect(next.people).toEqual(['dan', 'carol']);
      pair(next.people);
      ready();
      if (phase === 'play') play('alice', { operation: 'start' });
      if (action === 'withdrawing')
        send('bob', ChangeTournament({ operation: 'withdraw', id }));
      else
        send(
          ROOM_SERVICE_IDENTITY,
          ApplySpaceMembership({ memberId: 'bob', change: 'left' })
        );
      expect(scores().fixtures.at(-1)?.people).toEqual(next.people);
      if (phase === 'setup') play('alice', { operation: 'start' });
      play('carol', { operation: 'resign' });
      expect(scores().fixtures[1]?.game?.id).toBe(current().id);
      expect(scores().fixtures[2]?.people).not.toContain('bob');
    }
  );
}

test.each(['leave and rejoin the space', 'withdraw'])(
  'Arena entrants who %s keep past points and cannot re-enter',
  (action) => {
    const { send, scores, pair, ready, play, current, entry, id } = arena(
      chess,
      3
    );
    function membership(memberId: string, change: 'joined' | 'left') {
      send(ROOM_SERVICE_IDENTITY, ApplySpaceMembership({ memberId, change }));
    }
    const withdraw = ChangeTournament({ operation: 'withdraw', id });
    pair(['alice', 'bob']);
    send('bob', withdraw, false);
    ready();
    play('alice', { operation: 'start' });
    send('bob', withdraw, false);
    play('alice', { operation: 'resign' });
    const first = current().id;
    if (action === 'withdraw') {
      send('ivy', withdraw, false);
      send('bob', withdraw);
      send('bob', withdraw, false);
    } else {
      membership('bob', 'left');
      membership('bob', 'joined');
    }
    expect(scores().players[0]).toMatchObject({
      person: 'bob',
      points: 3,
      withdrawn: true,
    });
    send('bob', ChangeTournament({ operation: 'join', id }), false);
    for (let i = 0; i < 2; i++) {
      const next = present(scores().fixtures.at(-1), 'next game');
      expect([...next.people].sort()).toEqual(['alice', 'carol']);
      pair(next.people);
      ready();
      play('alice', { operation: 'start' });
      play('carol', { operation: 'resign' });
    }
    membership('carol', 'left');
    expect(scores().fixtures).toHaveLength(3);
    send('alice', manage(entry(), 'close'));
    const archived = scores();
    expect(archived.finished).toBe(true);
    expect(archived.fixtures[0]?.game?.id).toBe(first);
    expect(archived.players.map((p) => [p.person, p.points])).toEqual([
      ['alice', 6],
      ['bob', 3],
      ['carol', 0],
    ]);
    send('alice', ChangeTournament({ operation: 'create', game: 'chess' }));
    const next = entry().id;
    send('bob', ChangeTournament({ operation: 'join', id: next }));
    send('alice', manage(entry(), 'start'));
    send('bob', ChangeTournament({ operation: 'withdraw', id: next }), false);
  }
);

test('Arena withdrawals are personal and stop at the deadline', () => {
  const { id, send, nextCommandAt, endsAt } = arena(chess);
  const withdraw = { operation: 'withdraw', id };
  expect(gameSessionCommandPermission(ChangeTournament(withdraw))).toEqual(
    gameSessionCommandPermission(ChangeTournament({ operation: 'join', id }))
  );
  expect(ChangeTournament.validatePayload({ ...withdraw, person: 'bob' })).toBe(
    false
  );
  nextCommandAt(endsAt);
  send('bob', ChangeTournament(withdraw), false);
});

test('a fresh Arena game in the same seat order counts, a duplicate game ID does not', () => {
  const { pair, ready, play, current, scores, entry } = arena(chess);
  function win() {
    pair(present(scores().fixtures.at(-1), 'next table').people);
    ready();
    play('alice', { operation: 'start' });
    play(current().black.person, { operation: 'resign' });
    return current();
  }
  const first = win();
  const second = win();
  const repeated = tournamentResults(
    entry(),
    { history: [first, second], current: first },
    identify
  );
  expect(repeated).toEqual(scores());
  const third = win();
  expect(third.tournamentSeats).toEqual(first.tournamentSeats);
  expect(scores().players[0]).toMatchObject({ person: 'alice', points: 6 });
});

test('Arena rejects both a fresh pairing and a prepared start at the deadline', () => {
  const fresh = arena(chess);
  const players = fresh.entry().players;
  fresh.nextCommandAt(fresh.endsAt);
  fresh.pair(players, false);
  const prepared = arena(chess);
  prepared.pair(players);
  prepared.ready();
  prepared.nextCommandAt(prepared.endsAt);
  prepared.play('alice', { operation: 'start' }, false);
  expect(prepared.current().status).toBe('configuring');
});

test('a game started just before the deadline still scores after time expires', () => {
  const { pair, entry, ready, nextCommandAt, endsAt, play, scores, current } =
    arena(chess);
  pair(entry().players);
  ready();
  nextCommandAt(endsAt - 1);
  play('alice', { operation: 'start' });
  nextCommandAt(endsAt + 1);
  play('bob', { operation: 'resign' });
  expect(scores().players[0]).toMatchObject({ person: 'alice', points: 3 });
  const game = current();
  for (const invalid of [
    { ...game, startedAt: START_TIME - 1 },
    { ...game, startedAt: endsAt },
    { ...game, tournamentPairing: undefined },
    { ...game, tournamentPairing: 'other' },
    { ...game, white: game.black, black: game.white },
  ]) {
    const result = tournamentResults(
      entry(),
      { history: [], current: invalid },
      identify
    );
    expect(result.fixtures[0]?.game).toBeNull();
  }
});

test('a casual game between the scheduled players cannot advance the Arena', () => {
  const { scores, play, current, ready } = arena(chess);
  const before = scores();
  play('alice', { operation: 'create', game: 'chess', mode: 'vs-human' });
  play('bob', { operation: 'claim', side: 'black' });
  ready();
  play('alice', { operation: 'start' });
  play('bob', { operation: 'resign' });
  expect(current().tournamentId).toBeUndefined();
  expect(scores()).toEqual(before);
});

test('Arena awards two points to each joint winner and one each for a draw', () => {
  const hearts = present(
    HARNESS_GAMES.find((g) => g.shared.id === 'hearts'),
    'hearts'
  );
  const { pair, entry, ready, play, current } = arena(hearts);
  pair(entry().players);
  ready();
  play('alice', { operation: 'start' });
  const game = current();
  function points(outcome: string) {
    const completed = finishGameSession(game, outcome, START_TIME + 10_000);
    return tournamentResults(
      entry(),
      { current: completed, history: [] },
      identify
    ).players.map((row) => row.points);
  }
  expect(points('white and black win by lowest score')).toEqual([2, 2, 0, 0]);
  expect(points('draw')).toEqual([1, 1, 1, 1]);
});
