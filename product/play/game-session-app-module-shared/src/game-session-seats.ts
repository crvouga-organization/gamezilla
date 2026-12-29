import sql, { join } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMapEntry } from '@platform/sync-engine-shared/topic-map';
import type {
  GameSession,
  GameSessions,
} from '@product/game-session-shared/game-session-state';
import * as z from 'zod';

export { GAME_SESSION_SEATS_TABLES } from './tables';

export const GAME_SESSION_SEATS_TOPIC_MAP = {
  chess_game_session_seats: {
    topics(row, ctx) {
      return [`user:${String(row['owner_id'] ?? ctx.actorId)}`];
    },
  } satisfies TopicMapEntry,
} as const;

export function gameSessionSeatedPeople(game: GameSession): string[] {
  const people = game.sides.flatMap((side) => {
    const seat = game[side];
    return seat.kind === 'person' && seat.person !== undefined
      ? [seat.person]
      : [];
  });
  return [...new Set(people)].sort();
}

export const noteGameSessionSeatsArgs = z.object({
  spaceId: z.string().min(1),
  gameSessionId: z.string().min(1),
  people: z.array(z.string().min(1)).max(8),
  underWay: z.boolean(),
});

export type NoteGameSessionSeats = z.infer<typeof noteGameSessionSeatsArgs>;

export type SeatsTold = {
  readonly gameSessionId: string;
  readonly underWay: boolean;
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
};

function activeGameSession({ current }: GameSessions): GameSession | null {
  return current?.status === 'active' ? current : null;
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
  const over = games.history.findLast((game) => game.id === gameSessionId);
  const people = over === undefined ? [] : gameSessionSeatedPeople(over);
  const shared = people.some((person) => person !== me);
  return {
    note: {
      spaceId,
      gameSessionId,
      people: shared ? [] : [me],
      underWay: false,
    },
    when: shared && people[0] !== me ? 'after a pause' : 'soon',
  };
}

export function dueSeatsNote(scene: SeatsScene): DueSeatsNote | null {
  const { games, me, told, watched } = scene;
  const active = activeGameSession(games);
  const playing = active === null ? [] : gameSessionSeatedPeople(active);
  if (active !== null && playing.includes(me))
    return dueWhilePlaying(scene, active, playing);
  if (told?.underWay === true) return dueOnceOver(scene, told.gameSessionId);
  return watched === null || watched === active?.id
    ? null
    : dueOnceOver(scene, watched);
}

export function concernsOnlyActor(
  { people }: Pick<NoteGameSessionSeats, 'people'>,
  actorId: string
): boolean {
  return people.length === 1 && people[0] === actorId;
}

export function gameSessionSeatsNoteHolds(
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

export const noteGameSessionSeatsMutation = defineMutation({
  name: 'noteGameSessionSeats',
  concerns: 'owner',
  startedByApp: true,
  args: noteGameSessionSeatsArgs,
  async run(ctx, args) {
    const iso = ctx.env.now().toISOString();
    const { spaceId, gameSessionId, underWay } = args;
    const people = [...new Set(args.people)].sort();
    const alone = concernsOnlyActor({ people }, ctx.env.actorId);
    if (!underWay) {
      await ctx.tx.run(
        alone
          ? sql`UPDATE chess_game_session_seats SET under_way=${false},updated_at=${iso} WHERE space_id=${spaceId} AND owner_id=${ctx.env.actorId} AND under_way=${true}`
          : sql`UPDATE chess_game_session_seats SET under_way=${false},updated_at=${iso} WHERE space_id=${spaceId} AND game_session_id=${gameSessionId} AND under_way=${true}`
      );
      return;
    }
    const clearOthers = alone
      ? undefined
      : ctx.tx.run(
          sql`UPDATE chess_game_session_seats SET under_way=${false},updated_at=${iso} WHERE space_id=${spaceId} AND game_session_id<>${gameSessionId} AND under_way=${true}`
        );
    if (people.length === 0) {
      await clearOthers;
      return;
    }
    const upsertSeats = ctx.tx.run(
      sql`INSERT INTO chess_game_session_seats(id,owner_id,space_id,game_session_id,under_way,created_at,updated_at,deleted_at)VALUES ${join(
        people.map(
          (person) =>
            sql`(${`${person}:${spaceId}`},${person},${spaceId},${gameSessionId},${true},${iso},${iso},${null})`
        )
      )} ON CONFLICT(id)DO UPDATE SET game_session_id=excluded.game_session_id,under_way=excluded.under_way,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at`
    );
    await Promise.all([clearOthers, upsertSeats]);
  },
});

export const gameSessionSeatsQuery = defineQuery({
  name: 'gameSessionSeats',
  changesWith: 'owner',
  async run(ctx) {
    return {
      chess_game_session_seats: await ctx.db.query(
        sql`SELECT * FROM chess_game_session_seats WHERE owner_id = ${ctx.env.actorId} ORDER BY id`
      ),
    };
  },
});
