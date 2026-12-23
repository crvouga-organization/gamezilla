import { resolveReplayUsername } from '@libs/auth-shared-ts/replay-username';
import { contentRulesIn } from '@libs/moderation-shared-ts/mutation-content';
import sql, { join } from '@pkgs/sql-root-shared-ts/sql';
import {
  defineMutation,
  rememberRead,
} from '@pkgs/sync-engine-shared-ts/define-mutation';
import type {
  ContentRules,
  MutationCtx,
  MutationDb,
  MutationReadAheadAuth,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { finishWriteWave } from '@pkgs/sync-engine-shared-ts/predicted-write';
import * as z from 'zod';
import { applyPreferredUsernameIfAvailable } from './apply-preferred-username';
import { assignUniqueUsernameIfEmpty } from './assign-unique-username';
import { serializeDefaultAvatarConfig } from './avatar-config';
import { avatarConfigArg, avatarConfigJson } from './avatar-mutation-argument';
import { normalizeUsername, validateUsername } from './username';
import {
  USERNAME_NORM_UNIQUE_INDEX,
  USERNAME_TAKEN_CONSTRAINT_ERROR,
} from './username-column';
import { generateRandomUsername } from './username-generator';

const PROFILE_SEED_USERNAME_ATTEMPTS = 8;

type ExistingProfileRow = {
  readonly username: string | null;
  readonly username_changed_at: string | null;
};

type TakenUsernameRow = {
  readonly id: string;
  readonly username_norm: string;
};

function validPreferredOf(
  rawUsername: string | undefined,
  rules: ContentRules
): string | undefined {
  if (rawUsername === undefined) return undefined;
  const normalized = normalizeUsername(rawUsername).toLowerCase();
  return validateUsername(normalized, rules) === null ? normalized : undefined;
}

function seedUsernameCandidates(
  profileId: string,
  rules: ContentRules
): string[] {
  return Array.from({ length: PROFILE_SEED_USERNAME_ATTEMPTS }, (_, attempt) =>
    generateRandomUsername(rules, `${profileId}:seed:${attempt}`)
  );
}

function isExistingProfileRows(value: unknown): value is ExistingProfileRow[] {
  return Array.isArray(value);
}

function readExistingProfile(
  tx: MutationDb,
  profileId: string
): Promise<ExistingProfileRow[]> {
  return rememberRead(
    tx,
    `ensure-profile:existing:${profileId}`,
    () =>
      tx.query(sql<ExistingProfileRow>`
        SELECT username, username_changed_at
        FROM profile
        WHERE id = ${profileId}
        LIMIT 1
      `),
    isExistingProfileRows
  );
}

function isTakenUsernameRows(value: unknown): value is TakenUsernameRow[] {
  return Array.isArray(value);
}

function readTakenUsernames(
  tx: MutationDb,
  lookupNorms: readonly string[]
): Promise<TakenUsernameRow[]> {
  const key = `ensure-profile:taken:${[...lookupNorms].sort().join(',')}`;
  return rememberRead(
    tx,
    key,
    () =>
      tx.query(sql<TakenUsernameRow>`
        SELECT id, username_norm
        FROM profile
        WHERE username_norm IN (${join(lookupNorms)})
          AND username_norm <> ''
      `),
    isTakenUsernameRows
  );
}

function readEnsureProfileState(
  ctx: MutationCtx,
  lookupNorms: readonly string[],
  validPreferred: string | undefined
) {
  const { tx, env } = ctx;
  const profileId = env.actorId;
  return Promise.all([
    readExistingProfile(tx, profileId),
    readTakenUsernames(tx, lookupNorms),
    validPreferred === undefined || env.serverNow === undefined
      ? Promise.resolve(validPreferred)
      : resolveReplayUsername(tx, profileId, validPreferred),
  ]);
}

function pickNewProfileUsername(args: {
  readonly seedCandidates: readonly string[];
  readonly takenAny: ReadonlySet<string>;
  readonly takenByOther: ReadonlySet<string>;
  readonly preferred: string | undefined;
}): string {
  const seedUsername =
    args.seedCandidates.find((c) => !args.takenAny.has(c.toLowerCase())) ?? '';
  if (seedUsername.length === 0) {
    throw new MutationError(
      'USERNAME_TAKEN',
      'Could not assign a unique username.'
    );
  }
  if (args.preferred !== undefined && !args.takenByOther.has(args.preferred)) {
    return args.preferred;
  }
  return seedUsername;
}

async function updateExistingProfile(
  ctx: MutationCtx,
  args: {
    readonly existing: ExistingProfileRow;
    readonly preferred: string | undefined;
    readonly takenByOther: ReadonlySet<string>;
    readonly rules: ContentRules;
  }
): Promise<void> {
  const { tx, env } = ctx;
  const { existing, preferred, takenByOther, rules } = args;
  const hasUsername =
    typeof existing.username === 'string' && existing.username.length > 0;
  if (!hasUsername) {
    await assignUniqueUsernameIfEmpty(tx, env.actorId, rules);
    await applyPreferredUsernameIfAvailable(tx, env.actorId, preferred, {
      changedAt: (env.serverNow ?? env.now)().toISOString(),
      rules,
    });
    return;
  }
  if (
    preferred === undefined ||
    existing.username_changed_at !== null ||
    takenByOther.has(preferred) ||
    existing.username === preferred
  ) {
    return;
  }
  await finishWriteWave(
    tx,
    tx.run(sql`
      UPDATE profile
      SET username = ${preferred},
          username_norm = ${preferred}, username_changed_at = ${(env.serverNow ?? env.now)().toISOString()}
      WHERE id = ${env.actorId}
        AND username_changed_at IS NULL
    `)
  );
}

const PERMISSIVE_READ_AHEAD_RULES: ContentRules = {
  checkWrite: () => ({ allowed: true }),
};

function readEnsureProfileAhead(
  tx: MutationDb,
  args: { readonly username?: string | undefined },
  auth?: MutationReadAheadAuth
): void {
  if (auth === undefined) return;
  void readExistingProfile(tx, auth.actorId);
  const validPreferred = validPreferredOf(
    args.username,
    PERMISSIVE_READ_AHEAD_RULES
  );
  const seedCandidates = seedUsernameCandidates(
    auth.actorId,
    PERMISSIVE_READ_AHEAD_RULES
  );
  const lookupNorms = [
    ...new Set([
      ...seedCandidates.map((c) => c.toLowerCase()),
      ...(validPreferred === undefined ? [] : [validPreferred]),
    ]),
  ];
  void readTakenUsernames(tx, lookupNorms);
}

function ensureProfilePrefetchTopics(
  _args: unknown,
  auth: MutationReadAheadAuth
) {
  return [
    {
      table: 'profile',
      row: { id: auth.actorId },
      dependsOnTables: [
        'spaces',
        'spaces_users',
        'friends_friendships',
        'chess_multiplayer_players',
        'chess_multiplayer_games',
      ],
      match: (row: Readonly<Record<string, unknown>>) =>
        row['id'] === auth.actorId,
    },
  ] as const;
}

type EnsureProfileArgs = {
  readonly avatarConfig?: string | Record<string, unknown>;
  readonly username?: string;
};

export const ensureProfileMutation = defineMutation({
  name: 'ensureProfile',
  startedByApp: true,
  sealsAtWrite: true,
  args: z.object({
    avatarConfig: avatarConfigArg.optional(),
    username: z.string().optional(),
  }),
  constraintErrors: {
    [USERNAME_NORM_UNIQUE_INDEX]: USERNAME_TAKEN_CONSTRAINT_ERROR,
  },
  readAhead: readEnsureProfileAhead,
  prefetchTopics: ensureProfilePrefetchTopics,
  async run(ctx, { avatarConfig, username }: EnsureProfileArgs) {
    const { tx, env } = ctx;
    const profileId = env.actorId;
    const rules = contentRulesIn(env);
    const validPreferred = validPreferredOf(username, rules);
    const seedCandidates = seedUsernameCandidates(profileId, rules);
    const lookupNorms = [
      ...new Set([
        ...seedCandidates.map((c) => c.toLowerCase()),
        ...(validPreferred === undefined ? [] : [validPreferred]),
      ]),
    ];

    const [existingRows, takenRows, preferred] = await readEnsureProfileState(
      ctx,
      lookupNorms,
      validPreferred
    );
    const takenAny = new Set(takenRows.map((row) => row.username_norm));
    const takenByOther = new Set(
      takenRows
        .filter((row) => row.id !== profileId)
        .map((row) => row.username_norm)
    );
    const existing = existingRows[0];

    if (existing !== undefined) {
      await updateExistingProfile(ctx, {
        existing,
        preferred,
        takenByOther,
        rules,
      });
      return;
    }

    const chosen = pickNewProfileUsername({
      seedCandidates,
      takenAny,
      takenByOther,
      preferred,
    });
    const avatar =
      avatarConfig === undefined
        ? serializeDefaultAvatarConfig(profileId)
        : await avatarConfigJson(avatarConfig, rules, profileId);
    await finishWriteWave(
      tx,
      tx.run(sql`
      INSERT INTO profile (id, created_at, username, username_norm, username_changed_at, avatar_config)
      VALUES (
        ${profileId},
        ${env.now().toISOString()},
        ${chosen},
        ${chosen.toLowerCase()},
        ${chosen === preferred ? (env.serverNow ?? env.now)().toISOString() : null},
        ${avatar}
      )
      ON CONFLICT (id) DO NOTHING
    `)
    );
  },
});
