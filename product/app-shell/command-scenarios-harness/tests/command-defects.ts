import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql, { join } from '@platform/sql-shared/sql';
import type { Parts } from '@product/product-server-harness/stage';
import { PRODUCTION_PARTS } from '@product/product-server-harness/stage';
import type { Tampering } from '@product/product-server-harness/tampered-connection';
import {
  WITHOUT_TRANSACTIONS,
  withTampering,
  withUnrolledTransactions,
} from '@product/product-server-harness/tampered-connection';
import { everybodyTarget } from '../src/command-target';
import type { Scope } from '../src/simulation';

type Planted = Pick<KnownDefect, 'name' | 'breaks'> & {
  readonly parts: Parts;
  readonly among: readonly string[];
  readonly leaver?: string | null;
  readonly otherwise?: Parts;
};

function planted({
  name,
  breaks,
  parts,
  among,
  leaver = null,
  otherwise = PRODUCTION_PARTS,
}: Planted): KnownDefect {
  const scope: Scope = {
    actions: among,
    invariants: [breaks],
    leaver,
    maxSteps: 6,
  };
  return {
    name,
    breaks,
    faulty: everybodyTarget({ ...scope, parts }),
    correct: everybodyTarget({ ...scope, parts: otherwise }),
  };
}

const RECEIPTS_ARE_NOT_KEPT: Tampering = {
  on: 'INSERT INTO sync_engine_mutations_applied',
  instead: <T>() => sql<T>`SELECT 'claimed' AS id`,
};

export const SAVE_DEFECTS: readonly KnownDefect[] = [
  planted({
    name: 'acknowledging a save without recording its receipt',
    breaks: 'commands.verdict-matches-receipt',
    parts: withTampering(RECEIPTS_ARE_NOT_KEPT),
    among: ['renameSpace'],
  }),
  planted({
    name: 'a column that the database does not have',
    breaks: 'commands.every-save-gets-a-declared-answer',
    parts: withTampering({
      on: 'UPDATE spaces SET updated_at = ?, title = ?',
      fails: 'column "titel" of relation "spaces" does not exist',
    }),
    among: ['renameSpace', 'leaveSpace'],
  }),
  planted({
    name: 'keeping what an odd request had written before it failed',
    breaks: 'commands.odd-requests-do-no-harm',
    parts: withUnrolledTransactions(RECEIPTS_ARE_NOT_KEPT, {
      on: 'INSERT INTO sync_engine_observability_events',
      fails: 'value too long for type character varying(8)',
    }),
    among: ['modifiedClientSends', 'renameSpace'],
  }),
  planted({
    name: 'forgetting which commands were already carried out',
    breaks: 'commands.sent-again-changes-nothing',
    parts: withTampering(RECEIPTS_ARE_NOT_KEPT),
    among: ['renameSpace', 'arrivesAgain'],
  }),
  planted({
    name: 'keeping what a refused command had written',
    breaks: 'commands.refusal-leaves-no-trace',
    parts: withUnrolledTransactions({
      on: 'ROLLBACK TO SAVEPOINT sync_engine_mutation',
      instead: <T>() => sql<T>`SELECT 1 AS kept`,
    }),
    among: ['stopFindingChessOpponent', 'consumeQuota'],
  }),
  planted({
    name: 'renaming every space instead of one',
    breaks: 'commands.bystanders-stay-untouched',
    parts: withTampering({
      on: 'UPDATE spaces SET updated_at = ?, title = ?',
      instead: <T>([, title]: readonly unknown[]) =>
        sql<T>`UPDATE spaces SET title = ${String(title)}`,
    }),
    among: ['renameSpace', 'leaveSpace'],
  }),
  planted({
    name: 'letting anybody read the notification of somebody else',
    breaks: 'commands.only-the-entitled-have-an-effect',
    parts: withTampering(
      {
        on: 'SELECT id FROM notifications WHERE id = ? AND user_id = ?',
        instead: <T>() => sql<T>`SELECT 'any' AS id`,
      },
      {
        on: 'UPDATE notifications SET read_at = ?, updated_at = ? WHERE id = ?',
        instead: <T>([at, , id]: readonly unknown[]) =>
          sql<T>`UPDATE notifications SET read_at = ${String(at)} WHERE id = ${String(id)}`,
      }
    ),
    among: ['markNotificationRead'],
  }),
  planted({
    name: 'saves that see the unfinished work of each other',
    breaks: 'commands.overlapping-saves-act-in-turn',
    parts: WITHOUT_TRANSACTIONS,
    among: [
      'acceptFriendRequest',
      'cancelFriendRequest',
      'declineFriendRequest',
      'removeFriend',
    ],
  }),
  planted({
    name: 'forgetting a command whose answer was lost',
    breaks: 'commands.trouble-changes-no-outcome',
    parts: withTampering(RECEIPTS_ARE_NOT_KEPT),
    among: [
      'leaveSpace',
      'nextRequestArrivesTwice',
      'nextAnswerIsLost',
      'nextWorkerStops',
    ],
  }),
];

function failUnheard(): void {
  process.emit(
    'unhandledRejection',
    new Error('nobody waits for this'),
    Promise.resolve()
  );
}

const NOBODY_IN_PARTICULAR = 'nobody in particular';

const NOTIFICATIONS_OF_OTHERS_ARE_ERASED: Tampering = {
  on: 'UPDATE notifications SET updated_at = ?, user_id = ?',
  then: (values) => sql`
    UPDATE notifications
    SET title = NULL, avatar_fallback_label = NULL, avatar_config = NULL,
      deep_link_params = NULL, payload = NULL
    WHERE CAST(payload AS TEXT) LIKE ${`%${String(values.at(-1))}%`}`,
};

const PUZZLE_RESULTS = [
  'ratePuzzleAttempt',
  'ratesTwice',
  'appendPuzzleInteraction',
] as const;

const PUZZLE_DEFECTS: readonly KnownDefect[] = [
  planted({
    name: 'counting a puzzle with another strength than its own',
    breaks: 'commands.a-puzzle-moves-the-rating-once-and-fairly',
    parts: withTampering({
      on: 'SELECT fen, rating, rating_deviation, moves FROM chess_puzzles',
      instead: <T>([id]: readonly unknown[]) => sql<T>`
        SELECT fen, 3000 AS rating, 30 AS rating_deviation, moves
        FROM chess_puzzles WHERE id = ${String(id)}`,
    }),
    among: PUZZLE_RESULTS,
  }),
  planted({
    name: 'counting a puzzle as solved without its solution',
    breaks: 'commands.a-puzzle-result-is-earned',
    parts: withTampering({
      on: 'SELECT kind, uci, "at" FROM chess_puzzle_interactions',
      instead: <T>() =>
        sql<T>`SELECT 'moved' AS kind, 'a7a6' AS uci, NULL AS "at"`,
    }),
    among: PUZZLE_RESULTS,
  }),
];

export const COURSE_DEFECTS: readonly KnownDefect[] = [
  ...PUZZLE_DEFECTS,
  planted({
    name: 'a background round that cannot read what is due',
    breaks: 'commands.follow-up-work-never-crashes',
    parts: withTampering({
      on: 'UPDATE outbox_deliveries SET claimed_until',
      fails: 'relation "outbox_delivery" does not exist',
    }),
    among: ['sendFriendRequest', 'backgroundRound'],
  }),
  planted({
    name: 'work that nobody waits for',
    breaks: 'commands.no-failure-goes-unheard',
    parts: withTampering({
      on: 'UPDATE spaces SET updated_at = ?, title = ?',
      meanwhile: failUnheard,
    }),
    among: ['renameSpace', 'leaveSpace'],
  }),
  planted({
    name: 'never noting that a delivery is done',
    breaks: 'commands.accepted-work-finishes',
    parts: withTampering({
      on: 'UPDATE outbox_deliveries SET processed_at',
      instead: <T>([, , , id]: readonly unknown[]) =>
        sql<T>`UPDATE outbox_deliveries SET last_error = NULL WHERE id = ${String(id)}`,
    }),
    among: ['sendFriendRequest', 'backgroundRound'],
  }),
  planted({
    name: 'copying the details of everybody',
    breaks: 'commands.bystanders-keep-their-data',
    parts: withTampering({
      on: 'show_badge, profile_theme, profile_pet FROM profile_details WHERE owner_id = ?',
      instead: <T>() => sql<T>`SELECT city FROM profile_details ORDER BY id`,
    }),
    among: ['updateProfileDetails'],
  }),
  planted({
    name: 'leaving the details out of the copy',
    breaks: 'commands.export-holds-what-was-written',
    parts: withTampering({
      on: 'show_badge, profile_theme, profile_pet FROM profile_details WHERE owner_id = ?',
      instead: <T>() =>
        sql<T>`SELECT city FROM profile_details WHERE id = ${NOBODY_IN_PARTICULAR}`,
    }),
    among: ['updateProfileDetails'],
    leaver: 'cleo',
  }),
  planted({
    name: 'keeping the details after the account is deleted',
    breaks: 'commands.deleted-person-leaves-nothing',
    parts: withTampering(NOTIFICATIONS_OF_OTHERS_ARE_ERASED, {
      on: 'UPDATE profile_details SET updated_at = ?, display_name = ?',
      instead: <T>(values: readonly unknown[]) =>
        sql<T>`
          UPDATE profile_details SET updated_at = ${String(values[0])}
          WHERE owner_id = ${String(values.at(-1))} RETURNING *`,
    }),
    otherwise: withTampering(NOTIFICATIONS_OF_OTHERS_ARE_ERASED),
    among: ['updateProfileDetails'],
    leaver: 'cleo',
  }),
  planted({
    name: 'not noticing that something behind a bookmark changed',
    breaks: 'commands.bookmarks-miss-nothing',
    parts: withTampering({
      on: 'SELECT id, n FROM sync_engine_topic_seq WHERE id IN (',
      instead: <T>(values: readonly unknown[]) => {
        const ids: readonly string[] = values.map(String);
        return sql<T>`
          SELECT id, CASE WHEN id LIKE ${'%#behind-bookmarks'} THEN 0 ELSE n END AS n
          FROM sync_engine_topic_seq
          WHERE id IN (${join(ids)}) AND deleted_at IS NULL`;
      },
    }),
    among: ['opensTheApp'],
    leaver: 'ada',
  }),
  planted({
    name: 'telling a lower number than the one it stored',
    breaks: 'commands.every-number-is-announced',
    parts: withTampering({
      on: 'INSERT INTO sync_engine_topic_seq',
      then: (values) => {
        const written: readonly string[] = values.map(String);
        return sql`
          UPDATE sync_engine_topic_seq SET n = n + CAST(1 AS BIGINT)
          WHERE id IN (${join(written)})`;
      },
    }),
    among: ['renameSpace'],
  }),
  planted({
    name: 'saving a change without moving its number',
    breaks: 'commands.every-change-moves-a-number',
    parts: withTampering({
      on: 'INSERT INTO sync_engine_topic_seq',
      then: (values) => {
        const written: readonly string[] = values.map(String);
        return sql`
          UPDATE sync_engine_topic_seq SET n = n - CAST(1 AS BIGINT)
          WHERE id IN (${join(written)})`;
      },
    }),
    among: ['renameSpace', 'opensTheApp'],
  }),
];
