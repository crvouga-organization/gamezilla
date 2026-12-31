import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import { recoveryCodeFrom } from '@platform/sign-in-inhouse-shared/recovery-code';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql, { idents } from '@platform/sql-shared/sql';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { isoFromMs } from './idp-repository';

export type NewPasskey = {
  readonly credentialId: string;
  readonly publicKey: string;
  readonly signCount: number;
  readonly transports: readonly string[];
};

export type Passkey = NewPasskey & { readonly userId: string };

type PasskeyRow = {
  readonly user_id: string;
  readonly credential_id: string;
  readonly public_key: string;
  readonly sign_count: unknown;
  readonly transports: unknown;
};

const COLUMNS = idents([
  'user_id',
  'credential_id',
  'public_key',
  'sign_count',
  'transports',
]);

function transportsIn(raw: unknown): readonly string[] {
  const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function mapRow(row: PasskeyRow): Passkey {
  const signCount = Number(row.sign_count);
  assert.nonNegativeInteger(
    signCount,
    'a passkey keeps a whole signature count'
  );
  return {
    userId: row.user_id,
    credentialId: row.credential_id,
    publicKey: row.public_key,
    signCount,
    transports: transportsIn(row.transports),
  };
}

export function recoveryCodeHash(secret: string, code: string): string {
  return hashAuthSecret(secret, `passkey-recovery:${code}`);
}

export class PasskeyRepository {
  constructor(
    private readonly db: SqlTx,
    private readonly deps: {
      readonly clock: Clock;
      readonly createId: CreateId;
      readonly secret: string;
    }
  ) {}

  private now(): string {
    return isoFromMs(this.deps.clock.now());
  }

  codeHash(code: string): string {
    return recoveryCodeHash(this.deps.secret, code);
  }

  private mintCode(): { readonly code: string; readonly hash: string } {
    const code = recoveryCodeFrom([this.deps.createId(), this.deps.createId()]);
    return { code, hash: this.codeHash(code.replaceAll('-', '')) };
  }

  async find(credentialId: string): Promise<Passkey | null> {
    const rows = await this.db.query(sql<PasskeyRow>`
      SELECT ${COLUMNS} FROM idp_passkeys
      WHERE credential_id = ${credentialId} AND deleted_at IS NULL
      LIMIT 1
    `);
    const row = rows[0];
    return row === undefined ? null : mapRow(row);
  }

  async findForUser(userId: string): Promise<Passkey | null> {
    const rows = await this.db.query(sql<PasskeyRow>`
      SELECT ${COLUMNS} FROM idp_passkeys
      WHERE user_id = ${userId} AND deleted_at IS NULL
      LIMIT 1
    `);
    const row = rows[0];
    return row === undefined ? null : mapRow(row);
  }

  async ownerOfCode(codeHash: string): Promise<string | null> {
    const rows = await this.db.query(sql<{ user_id: string }>`
      SELECT user_id FROM idp_passkeys
      WHERE recovery_code_hash = ${codeHash} AND deleted_at IS NULL
      LIMIT 1
    `);
    return rows[0]?.user_id ?? null;
  }

  async add(userId: string, passkey: NewPasskey): Promise<string | null> {
    const now = this.now();
    const { code, hash } = this.mintCode();
    const rows = await this.db.query(sql<{ id: string }>`
      INSERT INTO idp_passkeys (
        id, created_at, updated_at, user_id, credential_id, public_key,
        sign_count, transports, recovery_code_hash
      )
      VALUES (
        ${this.deps.createId()}, ${now}, ${now}, ${userId},
        ${passkey.credentialId}, ${passkey.publicKey}, ${passkey.signCount},
        ${JSON.stringify(passkey.transports)}, ${hash}
      )
      ON CONFLICT (credential_id) DO NOTHING
      RETURNING id
    `);
    return rows.length === 1 ? code : null;
  }

  async replace(args: {
    readonly userId: string;
    readonly codeHash: string;
    readonly passkey: NewPasskey;
  }): Promise<string | null> {
    const { passkey } = args;
    const { code, hash } = this.mintCode();
    const rows = await this.db.query(sql<{ id: string }>`
      UPDATE idp_passkeys
      SET credential_id = ${passkey.credentialId},
          public_key = ${passkey.publicKey},
          sign_count = ${passkey.signCount},
          transports = ${JSON.stringify(passkey.transports)},
          recovery_code_hash = ${hash},
          updated_at = ${this.now()}
      WHERE user_id = ${args.userId}
        AND recovery_code_hash = ${args.codeHash}
        AND deleted_at IS NULL
      RETURNING id
    `);
    return rows.length === 1 ? code : null;
  }

  async advance(passkey: Passkey, signCount: number): Promise<boolean> {
    const rows = await this.db.query(sql<{ id: string }>`
      UPDATE idp_passkeys
      SET sign_count = ${signCount}, updated_at = ${this.now()}
      WHERE credential_id = ${passkey.credentialId}
        AND user_id = ${passkey.userId}
        AND sign_count = ${passkey.signCount}
        AND deleted_at IS NULL
      RETURNING id
    `);
    return rows.length === 1;
  }

  async renewCode(userId: string): Promise<string | null> {
    const { code, hash } = this.mintCode();
    const rows = await this.db.query(sql<{ id: string }>`
      UPDATE idp_passkeys
      SET recovery_code_hash = ${hash}, updated_at = ${this.now()}
      WHERE user_id = ${userId} AND deleted_at IS NULL
      RETURNING id
    `);
    return rows.length === 1 ? code : null;
  }
}
