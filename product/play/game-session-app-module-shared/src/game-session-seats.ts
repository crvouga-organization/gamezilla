import { present } from '@platform/assert-shared/present';
import sql, { join } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  type MutationCtx,
  type MutationEnv,
  MutationError,
} from '@platform/sync-engine-shared/mutations-types';
import {
  type GameSession,
  type GameSessions,
  GameSessionsAttr,
  gameSessionSeatedPeople,
} from '@product/game-session-shared/game-session-state';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import * as z from 'zod';
import { keepFinishedSessions } from './finished-sessions';

const noteGameSessionSeatsArgs = z.object({
  spaceId: z.string().min(1),
  gameSessionId: z.string().min(1),
  people: z.array(z.string().min(1)).max(8),
  underWay: z.boolean(),
});

export type NoteGameSessionSeats = z.infer<typeof noteGameSessionSeatsArgs>;

const FINISHED_GAMES_KEPT_SINCE = Date.parse('2026-12-30T00:00:00.000Z');

export type SeatsTold = {
  readonly gameSessionId: string;
  readonly underWay: boolean;
  readonly toldAt: number;
};

export type DueSeatsNote = {
  readonly note: NoteGameSessionSeats;
  readonly when: 'soon' | 'after a pause' | 'when leaving';
};

type SeatsScene = {
  readonly spaceId: string;
  readonly games: GameSessions;
  readonly me: string;
  readonly told: SeatsTold | null;
  readonly watched: string | null;
  readonly now: number;
};

function activeGameSession({ current }: GameSessions): GameSession | null {
  return current?.status === 'active' ? current : null;
}

function gameSessionById(
  { current, history }: GameSessions,
  id: string
): GameSession | undefined {
  return current?.id === id
    ? current
    : history.findLast((game) => game.id === id);
}

function dueWhilePlaying(
  { spaceId, me, told }: SeatsScene,
  { id }: GameSession,
  people: readonly string[]
): DueSeatsNote | null {
  if (told?.underWay === true && told.gameSessionId === id) return null;
  const note = {
    spaceId,
    gameSessionId: id,
    people: [...people],
    underWay: true,
  };
  if (people.length === 1) return { note, when: 'when leaving' };
  return { note, when: people[0] === me ? 'soon' : 'after a pause' };
}

function dueOnceOver(
  { spaceId, games, me }: SeatsScene,
  gameSessionId: string
): DueSeatsNote {
  const over = gameSessionById(games, gameSessionId);
  const people = over === undefined ? [] : gameSessionSeatedPeople(over);
  const shared = people.some((person) => person !== me);
  return {
    note: {
      spaceId,
      gameSessionId,
      people: shared ? people : [me],
      underWay: false,
    },
    when: shared && people[0] !== me ? 'after a pause' : 'soon',
  };
}

function toldBeforeGamesWereKept(told: SeatsTold, now: number): boolean {
  return (
    now >= FINISHED_GAMES_KEPT_SINCE && told.toldAt < FINISHED_GAMES_KEPT_SINCE
  );
}

function finishedTogether(game: GameSession, me: string): boolean {
  if (game.status !== 'completed') return false;
  const people = gameSessionSeatedPeople(game);
  return people.length > 1 && people.includes(me);
}

function unkeptGameSession({
  games: { current, history },
  me,
  told,
  now,
}: SeatsScene): string | null {
  const sessions = current === null ? history : [...history, current];
  const last = sessions.findLastIndex((game) => finishedTogether(game, me));
  const id = sessions[last]?.id;
  if (id === undefined) return null;
  if (told === null || toldBeforeGamesWereKept(told, now)) return id;
  if (told.gameSessionId === id) return told.underWay ? id : null;
  const toldOf = sessions.findLastIndex(
    (game) => game.id === told.gameSessionId
  );
  return toldOf > last ? null : id;
}

export function dueSeatsNote(scene: SeatsScene): DueSeatsNote | null {
  const { games, me, told, watched } = scene;
  const active = activeGameSession(games);
  const playing = active === null ? [] : gameSessionSeatedPeople(active);
  const seated = active !== null && playing.includes(me);
  if (seated && playing.length > 1)
    return dueWhilePlaying(scene, active, playing);
  const unkept = unkeptGameSession(scene);
  if (unkept !== null) return dueOnceOver(scene, unkept);
  if (seated) return dueWhilePlaying(scene, active, playing);
  if (told?.underWay === true) return dueOnceOver(scene, told.gameSessionId);
  return watched === null || watched === active?.id
    ? null
    : dueOnceOver(scene, watched);
}

function concernsOnlyActor(
  { people }: Pick<NoteGameSessionSeats, 'people'>,
  actorId: string
): boolean {
  return people.length === 1 && people[0] === actorId;
}

function gameSessionSeatsNoteHolds(
  note: NoteGameSessionSeats,
  games: GameSessions
): boolean {
  const active = activeGameSession(games);
  const playing = active !== null && active.id === note.gameSessionId;
  if (!note.underWay) return !playing;
  return (
    playing &&
    gameSessionSeatedPeople(active).join('\n') ===
      [...new Set(note.people)].sort().join('\n')
  );
}

async function readSpaceSessions(
  env: MutationEnv,
  note: NoteGameSessionSeats
): Promise<GameSessions | null> {
  if (env.serverNow === undefined || concernsOnlyActor(note, env.actorId))
    return null;
  const rooms = present(env.rooms, 'the server reads the space being noted');
  return GameSessionsAttr.from(await rooms.read(spaceRoomTopic(note.spaceId)));
}

async function noteOver(
  { tx, env }: MutationCtx,
  { spaceId, gameSessionId, people }: NoteGameSessionSeats,
  allKept: boolean
): Promise<void> {
  const iso = env.now().toISOString();
  const me = env.actorId;
  if (concernsOnlyActor({ people }, me)) {
    await tx.run(
      sql`UPDATE chess_game_session_seats SET under_way=${false},updated_at=${iso} WHERE space_id=${spaceId} AND owner_id=${me} AND under_way=${true}`
    );
    return;
  }
  const { changes } = await tx.run(
    sql`UPDATE chess_game_session_seats SET under_way=${false},updated_at=${iso} WHERE space_id=${spaceId} AND game_session_id=${gameSessionId} AND under_way=${true}`
  );
  if (changes > 0 || !allKept || !people.includes(me)) return;
  await tx.run(
    sql`INSERT INTO chess_game_session_seats(id,owner_id,space_id,game_session_id,under_way,created_at,updated_at,deleted_at)VALUES(${`${me}:${spaceId}`},${me},${spaceId},${gameSessionId},${false},${iso},${iso},${null})ON CONFLICT(id)DO UPDATE SET game_session_id=excluded.game_session_id,updated_at=excluded.updated_at WHERE chess_game_session_seats.under_way=${false}`
  );
}

async function noteUnderWay(
  { tx, env }: MutationCtx,
  { spaceId, gameSessionId, people: seated }: NoteGameSessionSeats
): Promise<void> {
  const iso = env.now().toISOString();
  const people = [...new Set(seated)].sort();
  const clearOthers = concernsOnlyActor({ people }, env.actorId)
    ? undefined
    : tx.run(
        sql`UPDATE chess_game_session_seats SET under_way=${false},updated_at=${iso} WHERE space_id=${spaceId} AND game_session_id<>${gameSessionId} AND under_way=${true}`
      );
  if (people.length === 0) {
    await clearOthers;
    return;
  }
  const upsertSeats = tx.run(
    sql`INSERT INTO chess_game_session_seats(id,owner_id,space_id,game_session_id,under_way,created_at,updated_at,deleted_at)VALUES ${join(
      people.map(
        (person) =>
          sql`(${`${person}:${spaceId}`},${person},${spaceId},${gameSessionId},${true},${iso},${iso},${null})`
      )
    )} ON CONFLICT(id)DO UPDATE SET game_session_id=excluded.game_session_id,under_way=excluded.under_way,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at`
  );
  await Promise.all([clearOthers, upsertSeats]);
}

export const noteGameSessionSeatsMutation = defineMutation({
  name: 'noteGameSessionSeats',
  concerns: 'owner',
  startedByApp: true,
  args: noteGameSessionSeatsArgs,
  async run(ctx, args) {
    const games = await readSpaceSessions(ctx.env, args);
    if (games !== null && !gameSessionSeatsNoteHolds(args, games))
      throw new MutationError(
        'GAME_SESSION_SEATS_STALE',
        'The space has moved on from that game session.'
      );
    const { all } =
      games === null
        ? { all: false }
        : await keepFinishedSessions(ctx, args.spaceId, games);
    await (args.underWay ? noteUnderWay(ctx, args) : noteOver(ctx, args, all));
  },
});
