import { expect, test } from 'bun:test';
import {
  scriptedRandom,
  splitCommittedProposal,
} from '@libs/game-session-harness-ts/played-rules';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import {
  ChangeGameSession,
  PlayGameSessionBot,
  StandInGameSession,
} from '@libs/game-session-shared-ts/game-session-commands';
import { GAME_SESSION_STAND_IN_MS } from '@libs/game-session-shared-ts/game-session-stand-in';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  ChangeTournament,
  TournamentsAttr,
  tournamentRevision,
} from '@libs/game-session-shared-ts/space-tournament';
import { HEARTS_PLAYABLE } from '@libs/hearts-harness-ts/hearts-playable';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { createSpaceModule } from '@libs/spaces-shared-ts/space-module';
import {
  ApplySpaceMembership,
  ObserveSpacePresence,
} from '@libs/spaces-shared-ts/space-service-command';
import type { Message } from '@pkgs/message-shared-ts/message';
import {
  CancelScheduleEffect,
  ROOM_PRESENCE_IDENTITY,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
  type ScheduleEffectPayload,
} from '@pkgs/room-root-shared-ts/builtin';
import { ROOM_SERVICE_IDENTITY } from '@pkgs/room-root-shared-ts/service-identity';
import { assertRoomModuleName } from '@pkgs/room-root-shared-ts/types';
import { present } from './present-value';

const players = ['bob', 'carol', 'dan', 'eve'];
const members = ['alice', ...players];
const { shared, fixtures } = HEARTS_PLAYABLE;

function heartsRoom() {
  let now = 0;
  let sequence = 0;
  const schedules = new Map<string, ScheduleEffectPayload>();
  const room = createSpaceModule(
    assertRoomModuleName('arena-stand-in'),
    [shared],
    {
      now: () => now,
      authority: true,
      random: scriptedRandom(present(fixtures.knownDeal, 'deal').draws),
    }
  );
  let state = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(members.map((id) => [id, { joinedAt: '2026-01-01' }]))
    ),
  };
  const current = () => present(GameSessionsAttr.from(state).current, 'game');
  const entry = () => present(TournamentsAttr.from(state)[0], 'Arena');
  function send(actor: string, payload: Message, ts = now + 1) {
    now = ts;
    const id = `command-${++sequence}`;
    const result = room.decide(state, { id, ts, payload }, actor);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    state = result.events.reduce(room.reduce, state);
    for (const effect of result.effects ?? []) {
      if (CancelScheduleEffect.is(effect)) schedules.delete(effect.payload.id);
      if (ScheduleEffect.is(effect))
        schedules.set(effect.payload.id, effect.payload);
    }
  }
  function play(actor: string, input: GameSessionInput) {
    const { id, revision } = current();
    send(actor, ChangeGameSession({ ...input, gameId: id, revision }));
  }
  function presence(hostMemberId: string, here: string[], ts?: number) {
    send(
      ROOM_PRESENCE_IDENTITY,
      ObserveSpacePresence({ hostMemberId, present: here }),
      ts
    );
  }
  function scheduled(is: (message: Message) => boolean) {
    return [...schedules.values()].find((item) => is(item.payload));
  }
  return { entry, current, send, play, presence, scheduled };
}

function startHearts() {
  const room = heartsRoom();
  const { entry, current, send, play, presence } = room;
  presence('alice', members);
  send(
    'alice',
    ChangeTournament({
      operation: 'create',
      game: shared.id,
      format: 'arena',
      durationMinutes: 5,
    })
  );
  const { id } = entry();
  for (const actor of players)
    send(actor, ChangeTournament({ operation: 'join', id }));
  const expected = tournamentRevision(entry());
  send('alice', ChangeTournament({ operation: 'start', id, expected }));
  send('alice', ChangeTournament({ operation: 'pause', id, revision: 0 }));
  send(
    'alice',
    ChangeTournament({ operation: 'pair', id, players, previous: null })
  );
  for (const side of current().sides) {
    const actor = current()[side].person;
    play(actor, { operation: 'accept', side });
  }
  for (const actor of players) play(actor, { operation: 'ready' });
  play('alice', { operation: 'start' });
  const game = current();
  expect(game.creator).toBe('alice');
  expect(game.tournamentId).toBe(id);
  expect(game.black.person).toBe('carol');
  const passes = present(
    splitCommittedProposal(present(fixtures.firstSideVictory[0], 'opening')),
    'passes'
  );
  for (const [index, side] of game.awaiting.entries()) {
    if (side === 'black') continue;
    const commitment = present(passes[index], side);
    play(game[side].person, { operation: 'commit', commitment, ply: 0 });
  }
  expect(current().awaiting).toEqual(['black']);
  return room;
}

test.each(['before', 'just before', 'after'])(
  'Hearts continues when the unseated creator hands off hosting and leaves %s the Arena deadline',
  (when) => {
    const { entry, current, send, play, presence, scheduled } = startHearts();
    const end = present(entry().endsAt, 'deadline');
    const away =
      when === 'before' ? 1000 : when === 'just before' ? end - 500 : end + 1;
    const due = away + GAME_SESSION_STAND_IN_MS;
    presence(
      'bob',
      members.filter((p) => p !== 'carol'),
      away
    );
    expect(scheduled(StandInGameSession.is)?.at).toBe(due);
    presence(
      'bob',
      players.filter((p) => p !== 'carol')
    );
    send(
      ROOM_SERVICE_IDENTITY,
      ApplySpaceMembership({ memberId: 'alice', change: 'left' })
    );
    expect(current().status).toBe('active');
    const wake = present(scheduled(StandInGameSession.is), 'stand-in timer');
    expect(wake.at).toBe(due);
    send(ROOM_SCHEDULER_IDENTITY, wake.payload, due - 1);
    expect(current().standIns).toEqual([]);
    send(ROOM_SCHEDULER_IDENTITY, wake.payload, due);
    expect(current().standIns).toEqual(['black']);
    const bot = present(scheduled(PlayGameSessionBot.is), 'computer pass');
    send(ROOM_SCHEDULER_IDENTITY, bot.payload, Math.max(due, bot.at));
    expect(current().awaiting).toEqual([]);
    expect(current().turn).toBe('white');
    play('bob', { operation: 'move', uci: '2C', ply: 1 });
    expect(current().moves).toHaveLength(2);
    expect(current().hadStandIn).toBe(true);
  }
);
