import { userTextArg } from '@libs/moderation-shared-ts/moderated-args';
import { contentRulesIn } from '@libs/moderation-shared-ts/mutation-content';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineMutation } from '@pkgs/sync-engine-shared-ts/define-mutation';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import * as z from 'zod';

import { serializeDefaultAvatarConfig } from './avatar-config';
import {
  canChangeUsername,
  normalizeUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  validateUsername,
} from './username';
import {
  USERNAME_NORM_UNIQUE_INDEX,
  USERNAME_TAKEN_CONSTRAINT_ERROR,
} from './username-column';

type UsernameRow = {
  readonly username: string | null;
  readonly username_changed_at: string | null;
};

function usernameFailure(error: ReturnType<typeof validateUsername>): never {
  switch (error) {
    case 'empty':
      throw new MutationError('USERNAME_EMPTY', 'Username is required.');
    case 'too_short':
      throw new MutationError(
        'USERNAME_TOO_SHORT',
        `Username needs at least ${USERNAME_MIN_LENGTH} characters.`
      );
    case 'too_long':
      throw new MutationError(
        'USERNAME_TOO_LONG',
        `Username can have at most ${USERNAME_MAX_LENGTH} characters.`
      );
    case 'invalid_format':
      throw new MutationError(
        'USERNAME_INVALID_FORMAT',
        'Username can only use letters, numbers, and underscores.'
      );
    case 'blocked':
      throw new MutationError(
        'USERNAME_BLOCKED',
        'That username is not allowed.'
      );
    default:
      throw new MutationError('INVALID_USERNAME', 'Username is invalid.');
  }
}

async function readUsernameRow(
  tx: MutationDb,
  profileId: string
): Promise<UsernameRow | undefined> {
  const rows = await tx.query(sql<UsernameRow>`
    SELECT username, username_changed_at
    FROM profile
    WHERE id = ${profileId}
    LIMIT 1
  `);
  return rows[0];
}

async function writeClaimedUsername(
  tx: MutationDb,
  args: {
    readonly actorId: string;
    readonly username: string;
    readonly now: string;
    readonly createdAt: string;
    readonly exists: boolean;
  }
): Promise<void> {
  if (!args.exists) {
    await tx.run(sql`
      INSERT INTO profile (
        id, created_at, username, username_norm, username_changed_at, avatar_config
      )
      VALUES (
        ${args.actorId},
        ${args.createdAt},
        ${args.username},
        ${args.username},
        ${args.now},
        ${serializeDefaultAvatarConfig(args.actorId)}
      )
      ON CONFLICT (id) DO UPDATE SET
        username = excluded.username,
        username_norm = excluded.username_norm,
        username_changed_at = excluded.username_changed_at
    `);
    return;
  }
  await tx.run(sql`
    UPDATE profile
    SET username = ${args.username},
        username_norm = ${args.username},
        username_changed_at = ${args.now}
    WHERE id = ${args.actorId}
  `);
}

export const claimUsernameMutation = defineMutation({
  name: 'claimUsername',
  args: z.object({ username: userTextArg('username') }),
  pendingUx: 'local',
  contentRulesTime: 'replayed',
  constraintErrors: {
    [USERNAME_NORM_UNIQUE_INDEX]: USERNAME_TAKEN_CONSTRAINT_ERROR,
  },
  async run({ tx, env }, { username: rawUsername }) {
    const username = normalizeUsername(rawUsername).toLowerCase();
    const validationError = validateUsername(username, contentRulesIn(env));
    if (validationError !== null) usernameFailure(validationError);
    const authoritativeNow = (env.serverNow ?? env.now)();
    const now = authoritativeNow.toISOString();
    const [row, taken] = await Promise.all([
      readUsernameRow(tx, env.actorId),
      tx.query(sql<{ one: number }>`
        SELECT 1 AS one
        FROM profile
        WHERE username_norm = ${username}
          AND id <> ${env.actorId}
          AND username <> ''
        LIMIT 1
      `),
    ]);
    if (row?.username === username && row.username_changed_at !== null) return;
    if (
      row !== undefined &&
      !canChangeUsername(row.username_changed_at, authoritativeNow.getTime())
    ) {
      throw new MutationError(
        'USERNAME_COOLDOWN',
        'Username was changed recently.'
      );
    }
    if (taken.length > 0) {
      throw new MutationError('USERNAME_TAKEN', 'Username is taken.');
    }
    await writeClaimedUsername(tx, {
      actorId: env.actorId,
      username,
      now,
      createdAt: env.now().toISOString(),
      exists: row !== undefined,
    });
  },
});
