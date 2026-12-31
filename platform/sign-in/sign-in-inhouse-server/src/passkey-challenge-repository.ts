import type { Clock } from '@platform/clock-shared/types';
import { AUTH_PASSKEY_CHALLENGE_TTL_MS } from '@platform/sign-in-inhouse-shared/auth-constants';
import type { PasskeyPurpose } from '@platform/sign-in-inhouse-shared/passkey-ceremony';
import { pkceCodeVerifier } from '@platform/sign-in-inhouse-shared/pkce';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { isLive, isoFromMs } from './idp-repository';

export type AskedPasskey = {
  readonly userId: string | null;
  readonly proofHash: string | null;
};

type ChallengeRow = {
  readonly purpose: string;
  readonly user_id: string | null;
  readonly proof_hash: string | null;
  readonly expires_at: string;
};

export class PasskeyChallengeRepository {
  constructor(
    private readonly db: SqlTx,
    private readonly deps: {
      readonly clock: Clock;
      readonly createId: CreateId;
      readonly secret: string;
    }
  ) {}

  private hash(challenge: string): string {
    return hashAuthSecret(this.deps.secret, `passkey-challenge:${challenge}`);
  }

  async ask(
    purpose: PasskeyPurpose,
    { userId, proofHash }: AskedPasskey
  ): Promise<string> {
    const challenge = pkceCodeVerifier(
      `${this.deps.createId()}\0${this.deps.createId()}`
    );
    const nowMs = this.deps.clock.now();
    const now = isoFromMs(nowMs);
    await this.db.run(sql`
      DELETE FROM idp_passkey_challenges
      WHERE idp_passkey_challenges.expires_at <= ${now}
    `);
    await this.db.run(sql`
      INSERT INTO idp_passkey_challenges (
        id, created_at, updated_at, challenge_hash, purpose, user_id,
        proof_hash, expires_at
      )
      VALUES (
        ${this.deps.createId()}, ${now}, ${now}, ${this.hash(challenge)},
        ${purpose}, ${userId}, ${proofHash},
        ${isoFromMs(nowMs + AUTH_PASSKEY_CHALLENGE_TTL_MS)}
      )
    `);
    return challenge;
  }

  async spend<P extends PasskeyPurpose>(
    challenge: string,
    purposes: readonly P[]
  ): Promise<(AskedPasskey & { readonly purpose: P }) | null> {
    const rows = await this.db.query(sql<ChallengeRow>`
      DELETE FROM idp_passkey_challenges
      WHERE idp_passkey_challenges.challenge_hash = ${this.hash(challenge)}
      RETURNING idp_passkey_challenges.purpose,
        idp_passkey_challenges.user_id,
        idp_passkey_challenges.proof_hash,
        idp_passkey_challenges.expires_at
    `);
    const row = rows[0];
    if (row === undefined || !isLive(row.expires_at, this.deps.clock.now()))
      return null;
    const purpose = purposes.find((candidate) => candidate === row.purpose);
    return purpose === undefined
      ? null
      : { purpose, userId: row.user_id, proofHash: row.proof_hash };
  }
}
