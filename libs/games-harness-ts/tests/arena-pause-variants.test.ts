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
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { selectRoomSimulation } from '@libs/game-session-shared-ts/simulation-room-selection';
import { beginningSimulationExecution } from '@libs/game-session-shared-ts/simulation-session-launch';
import { CheckpointSimulation } from '@libs/game-session-shared-ts/simulation-session-state';
import {
  ChangeTournament,
  TournamentsAttr,
  tournamentRevision,
} from '@libs/game-session-shared-ts/space-tournament';
import { HARNESS_GAMES } from '@libs/games-harness-ts/harness-games';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import type { Message } from '@pkgs/message-shared-ts/message';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import {
  assertRoomModuleName,
  type RoomState,
} from '@pkgs/room-root-shared-ts/types';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

const games = HARNESS_GAMES.map((g) => g.shared);
const rules = createTurnGames(games.map((g) => g.registration));
const people = ['alice', 'bob', 'carol', 'dan', 'eve'];

function standings(state: RoomState) {
  const entry = present(TournamentsAttr.from(state)[0], 'Arena');
  return tournamentResults(entry, GameSessionsAttr.from(state), (fen) =>
    competitiveGame(rules, fen)
  );
}

function openRoom(variant: HarnessGame) {
  let ts = 0;
  let draws = scriptedRandom([]);
  const room = createSpaceModule(assertRoomModuleName('arena-pause'), games, {
    now: () => ts,
    random: () => draws(),
    authority: true,
  });
  const initial = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(people.map((id) => [id, { joinedAt: '2026-01-01' }]))
    ),
  };
  let state = initial;
  const events: Message[] = [];
  function send(actor: string, payload: Message, accepted = true) {
    const id = 'command-' + ++ts;
    const result = room.decide(state, { id, ts, payload }, actor);
    if (!result.ok && accepted) throw new Error(JSON.stringify(result.error));
    expect(result.ok).toBe(accepted);
    if (!result.ok) return;
    events.push(...result.events);
    state = result.events.reduce(room.reduce, state);
  }
  const sessions = () => GameSessionsAttr.from(state);
  const current = () => present(sessions().current, 'game');
  const entry = () => present(TournamentsAttr.from(state)[0], 'arena');
  function play(actor: string, input: GameSessionInput) {
    const { id, revision } = current();
    send(actor, ChangeGameSession({ ...input, gameId: id, revision }));
  }
  function deal() {
    if (isTurnHarnessGame(variant))
      draws = scriptedRandom(variant.fixtures.knownDeal?.draws ?? []);
  }
  return {
    variant,
    send,
    current,
    entry,
    play,
    deal,
    sessions,
    scores: () => standings(state),
    replay: () =>
      standings(structuredClone(events).reduce(room.reduce, initial)),
    simulation: () =>
      present(selectRoomSimulation(state, rules, null), 'simulation'),
  };
}

function startArena(variant: HarnessGame) {
  const room = openRoom(variant);
  const { send, entry, scores } = room;
  send(
    'alice',
    ChangeTournament({
      operation: 'create',
      game: variant.shared.id,
      format: 'arena',
      durationMinutes: 15,
    })
  );
  const { id, seats } = entry();
  for (const actor of people.slice(1, seats + 1))
    send(actor, ChangeTournament({ operation: 'join', id }));
  function fence(operation: 'start' | 'close') {
    send(
      'alice',
      ChangeTournament({ operation, id, expected: tournamentRevision(entry()) })
    );
  }
  fence('start');
  function change(
    actor: string,
    operation: 'pause' | 'resume',
    accepted = true
  ) {
    const revision = entry().pauseRevision ?? 0;
    send(actor, ChangeTournament({ operation, id, revision }), accepted);
  }
  function pair(players: string[], accepted = true) {
    const previous = room.sessions().current?.id ?? null;
    send(
      'alice',
      ChangeTournament({ operation: 'pair', id, players, previous }),
      accepted
    );
  }
  function next() {
    const { fixtures, players } = scores();
    const pending = fixtures.filter((f) => !f.game);
    expect(pending).toHaveLength(1);
    const table = present(pending[0], 'pending table').people;
    expect(table).toHaveLength(seats);
    expect(new Set(table).size).toBe(seats);
    for (const row of players)
      if (row.paused || row.withdrawn) expect(table).not.toContain(row.person);
    return table;
  }
  return { ...room, change, pair, next, fence, id, seats };
}

type Arena = ReturnType<typeof startArena>;

function startTable(arena: Arena, players: string[]) {
  const { pair, current, variant, deal, play } = arena;
  pair(players);
  const table = current();
  expect(table.tournamentSeats).toEqual(players);
  const setups = isTurnHarnessGame(variant)
    ? variant.fixtures.setups
    : undefined;
  deal();
  for (const side of table.sides)
    if (table[side].kind === 'invitation')
      play(table[side].person, { operation: 'accept', side });
  for (const side of table.sides)
    play(table[side].person, { operation: 'ready', setup: setups?.[side] });
  play('alice', { operation: 'start' });
  const active = current();
  expect(active.status).toBe('active');
  expect(active.sides.map((side) => active[side].person)).toEqual(players);
}

function playMove({ current, play }: Arena, ply: number, uci: string) {
  const game = current();
  const parts = splitCommittedProposal(uci);
  if (!parts)
    return play(game[game.turn].person, { operation: 'move', uci, ply });
  for (const [index, side] of game.awaiting.entries()) {
    const commitment = present(parts[index], side);
    play(game[side].person, { operation: 'commit', commitment, ply });
  }
}

function finishTable(arena: Arena) {
  const { variant, current, simulation, send } = arena;
  if (isTurnHarnessGame(variant)) {
    for (const [ply, uci] of variant.fixtures.firstSideVictory.entries())
      playMove(arena, ply, uci);
  } else {
    const view = simulation();
    send(
      ROOM_SERVICE_IDENTITY,
      CheckpointSimulation({
        gameId: view.id,
        previousEpoch: null,
        execution: beginningSimulationExecution(view, [], null),
        position: finishingSimulationExample(variant).expectedPosition,
      })
    );
  }
  expect(current().status).toBe('completed');
  expect(current().outcome).toStartWith('white wins');
  return current().id;
}

function replacePausedWinner(arena: Arena) {
  const { next, pair, change, scores, current } = arena;
  const stale = next();
  expect(stale).toContain('alice');
  change('alice', 'pause');
  expect(scores().players[0]).toMatchObject({
    person: 'alice',
    points: 3,
    paused: true,
  });
  pair(stale, false);
  const replacement = next();
  expect(replacement).not.toContain('alice');
  pair(
    replacement.map(() => 'bob'),
    false
  );
  startTable(arena, replacement);
  change('bob', 'pause', false);
  change('alice', 'resume');
  expect(next()).toEqual(replacement);
  expect(current().tournamentSeats).toEqual(replacement);
  expect(current().white.person).toBe('bob');
  return finishTable(arena);
}

function finalTable(arena: Arena) {
  const { next, pair, change, send, scores, id } = arena;
  expect(next()).toContain('alice');
  change('bob', 'pause');
  send('bob', ChangeTournament({ operation: 'withdraw', id }));
  change('bob', 'resume', false);
  const restored = next();
  expect(restored).not.toContain('bob');
  expect(restored).toContain('alice');
  pair(
    restored.map((person) => (person === 'alice' ? 'bob' : person)),
    false
  );
  change('alice', 'pause');
  expect(scores().fixtures.every((f) => f.game)).toBe(true);
  pair(restored, false);
  change('alice', 'resume');
  expect(next()).toEqual(restored);
  startTable(arena, restored);
  const third = finishTable(arena);
  if (arena.seats === 2) expect(next()).toEqual(restored.toReversed());
  else expect(next()).not.toContain('bob');
  return third;
}

for (const variant of HARNESS_GAMES) {
  test(variant.shared.id +
    ' replays Arena standings and preserves seats through a pause, return and withdrawal', () => {
    const arena = startArena(variant);
    startTable(arena, arena.next());
    const first = finishTable(arena);
    const second = replacePausedWinner(arena);
    const third = finalTable(arena);
    const before = arena.scores();
    expect(arena.replay()).toEqual(before);
    arena.fence('close');
    const archived = arena.replay();
    expect(archived.finished).toBe(true);
    expect(archived.players).toEqual(before.players);
    expect(archived.fixtures.map((f) => f.game?.id)).toEqual([
      first,
      second,
      third,
    ]);
    expect(archived.players.find((row) => row.person === 'bob')).toMatchObject({
      points: 3,
      withdrawn: true,
    });
    expect(archived.players.reduce((sum, row) => sum + row.points, 0)).toBe(9);
  }, 30_000);
}
