import type { Clock } from '@platform/clock-shared/types';
import {
  AUTH_LINK_TICKET_TTL_MS,
  AUTH_OAUTH_STATE_TTL_MS,
  AUTH_SESSION_TTL_MS,
} from '@platform/sign-in-inhouse-shared/auth-constants';
import { pkceCodeVerifier } from '@platform/sign-in-inhouse-shared/pkce';
import { hashAuthSecret } from '@platform/sign-in-inhouse-shared/token-hash';
import type { SqlTx } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type IdpUserRow = {
  readonly id: string;
  readonly email: string | null;
  readonly name: string | null;
  readonly image: string | null;
};

export type IdpSessionRow = {
  readonly id: string;
  readonly created_at: string;
  readonly user_id: string;
  readonly token_hash: string;
  readonly expires_at: string;
};

export type OauthIntent = 'sign_in' | 'link';

export type OauthStateRow = {
  readonly id: string;
  readonly provider: string;
  readonly code_verifier: string;
  readonly callback_url: string;
  readonly expires_at: string;
  readonly intent: OauthIntent;
  readonly nonce: string;
  readonly link_user_id: string | null;
  readonly pending_link_id: string | null;
  readonly user_id: string | null;
};

export function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

export function isLive(expiresAt: string | Date, nowMs: number): boolean {
  const expiresMs = new Date(expiresAt).getTime();
  return Number.isFinite(expiresMs) && expiresMs > nowMs;
}

export class IdpRepository {
  constructor(
    private readonly db: SqlTx,
    private readonly clock: Clock,
    private readonly createId: CreateId,
    private readonly secret: string
  ) {}

  private nowIso(): string {
    return isoFromMs(this.clock.now());
  }

  async findUserById(id: string): Promise<IdpUserRow | null> {
    const rows = await this.db.query(sql<IdpUserRow>`
      SELECT id, email, name, image
      FROM idp_users
      WHERE id = ${id} AND deleted_at IS NULL
      LIMIT 1
    `);
    return rows[0] ?? null;
  }

  async holdUser(id: string): Promise<IdpUserRow | null> {
    const rows = await this.db.query(sql<IdpUserRow>`
      UPDATE idp_users
      SET updated_at = updated_at
      WHERE id = ${id} AND deleted_at IS NULL
      RETURNING id, email, name, image
    `);
    return rows[0] ?? null;
  }

  async insertUser(user: IdpUserRow): Promise<void> {
    const now = this.nowIso();
    await this.db.run(sql`
      INSERT INTO idp_users (id, created_at, updated_at, email, name, image)
      VALUES (
        ${user.id}, ${now}, ${now}, ${user.email}, ${user.name}, ${user.image}
      )
    `);
  }

  async updateUserProfile(user: IdpUserRow): Promise<void> {
    await this.db.run(sql`
      UPDATE idp_users
      SET email = ${user.email},
          name = ${user.name},
          image = ${user.image},
          updated_at = ${this.nowIso()}
      WHERE id = ${user.id}
    `);
  }

  async createSession(
    userId: string,
    lifetimeMs: number = AUTH_SESSION_TTL_MS
  ): Promise<{
    readonly token: string;
    readonly expiresAtMs: number;
  }> {
    if (!Number.isFinite(lifetimeMs) || lifetimeMs <= 0)
      throw new Error('Session lifetime must be positive');
    const token = this.createId();
    const expiresAtMs = this.clock.now() + lifetimeMs;
    const now = this.nowIso();
    const tokenHash = hashAuthSecret(this.secret, token);
    await this.db.run(sql`
      INSERT INTO idp_sessions (
        id, created_at, updated_at, user_id, token_hash, expires_at
      )
      VALUES (
        ${this.createId()}, ${now}, ${now}, ${userId},
        ${tokenHash}, ${isoFromMs(expiresAtMs)}
      )
    `);
    return { token, expiresAtMs };
  }

  async findSessionByToken(token: string): Promise<{
    readonly session: IdpSessionRow;
    readonly user: IdpUserRow;
  } | null> {
    const tokenHash = hashAuthSecret(this.secret, token);
    const rows = await this.db.query(sql<IdpSessionRow & IdpUserRow>`
      SELECT s.id, s.created_at, s.user_id, s.token_hash, s.expires_at,
             u.email, u.name, u.image
      FROM idp_sessions s
      INNER JOIN idp_users u ON u.id = s.user_id
      WHERE s.token_hash = ${tokenHash}
        AND s.deleted_at IS NULL
        AND u.deleted_at IS NULL
      ORDER BY s.id
      LIMIT 1
    `);
    const row = rows[0];
    if (row === undefined || !isLive(row.expires_at, this.clock.now())) {
      return null;
    }
    return {
      session: {
        id: row.id,
        created_at: row.created_at,
        user_id: row.user_id,
        token_hash: row.token_hash,
        expires_at: row.expires_at,
      },
      user: {
        id: row.user_id,
        email: row.email,
        name: row.name,
        image: row.image,
      },
    };
  }

  async deleteSessionByToken(token: string): Promise<void> {
    await this.deleteSessionByTokenReturningUserId(token);
  }

  async deleteSessionByTokenReturningUserId(
    token: string
  ): Promise<string | null> {
    const tokenHash = hashAuthSecret(this.secret, token);
    const rows = await this.db.query(sql<{ user_id: string }>`
      DELETE FROM idp_sessions
      WHERE idp_sessions.token_hash = ${tokenHash}
      RETURNING idp_sessions.user_id
    `);
    return rows[0]?.user_id ?? null;
  }

  async deleteSessionByHash(tokenHash: string): Promise<void> {
    await this.db.run(sql`
      DELETE FROM idp_sessions WHERE idp_sessions.token_hash = ${tokenHash}
    `);
  }

  async isSessionLive(userId: string, tokenHash: string): Promise<boolean> {
    const rows = await this.db.query(sql<{ expires_at: string }>`
      SELECT expires_at
      FROM idp_sessions
      WHERE token_hash = ${tokenHash}
        AND user_id = ${userId}
        AND deleted_at IS NULL
      LIMIT 1
    `);
    const row = rows[0];
    return row !== undefined && isLive(row.expires_at, this.clock.now());
  }

  async abandonLinksTo(userId: string): Promise<void> {
    await this.db.run(sql`
      DELETE FROM idp_oauth_states
      WHERE idp_oauth_states.link_user_id = ${userId}
    `);
  }

  async deleteSessionsForUser(userId: string): Promise<void> {
    await this.db.run(sql`
      DELETE FROM idp_sessions WHERE idp_sessions.user_id = ${userId}
    `);
  }

  async createOauthState(args: {
    readonly provider: string;
    readonly callbackUrl: string;
    readonly intent: OauthIntent;
    readonly linkUserId: string | null;
    readonly pendingLinkId: string | null;
  }): Promise<{
    readonly state: string;
    readonly codeVerifier: string;
    readonly nonce: string;
  }> {
    const state = this.createId();
    const codeVerifier = pkceCodeVerifier(this.createId());
    const nonce = this.createId();
    const now = this.nowIso();
    const expiresAt = isoFromMs(this.clock.now() + AUTH_OAUTH_STATE_TTL_MS);
    await this.db.run(sql`
      INSERT INTO idp_oauth_states (
        id, created_at, updated_at, provider, state, code_verifier,
        callback_url, exchange_code_hash, expires_at, user_id, intent, nonce,
        link_user_id, pending_link_id
      )
      VALUES (
        ${this.createId()}, ${now}, ${now}, ${args.provider}, ${state},
        ${codeVerifier}, ${args.callbackUrl}, ${null}, ${expiresAt}, ${null},
        ${args.intent}, ${nonce}, ${args.linkUserId}, ${args.pendingLinkId}
      )
    `);
    return { state, codeVerifier, nonce };
  }

  async findOauthStateByState(state: string): Promise<OauthStateRow | null> {
    const rows = await this.db.query(sql<OauthStateRow>`
      SELECT id, provider, code_verifier, callback_url, expires_at,
             intent, nonce, link_user_id, pending_link_id, user_id
      FROM idp_oauth_states
      WHERE state = ${state} AND deleted_at IS NULL
      LIMIT 1
    `);
    const row = rows[0];
    if (row === undefined || !isLive(row.expires_at, this.clock.now())) {
      return null;
    }
    return { ...row, intent: row.intent === 'link' ? 'link' : 'sign_in' };
  }

  async deleteOauthState(id: string): Promise<void> {
    await this.db.run(
      sql`DELETE FROM idp_oauth_states WHERE idp_oauth_states.id = ${id}`
    );
  }

  async claimOauthState(id: string): Promise<boolean> {
    const pending = `pending:${this.createId()}`;
    const rows = await this.db.query(sql<{ id: string }>`
      UPDATE idp_oauth_states
      SET exchange_code_hash = ${pending}, updated_at = ${this.nowIso()}
      WHERE id = ${id} AND exchange_code_hash IS NULL AND deleted_at IS NULL
      RETURNING id
    `);
    return rows.length === 1;
  }

  async attachExchangeCode(args: {
    readonly stateId: string;
    readonly userId: string;
  }): Promise<string> {
    const code = this.createId();
    const codeHash = hashAuthSecret(this.secret, code);
    await this.db.run(sql`
      UPDATE idp_oauth_states
      SET exchange_code_hash = ${codeHash},
          user_id = ${args.userId},
          updated_at = ${this.nowIso()}
      WHERE id = ${args.stateId} AND deleted_at IS NULL
    `);
    return code;
  }

  async consumeExchangeCode(code: string): Promise<string | null> {
    const codeHash = hashAuthSecret(this.secret, code);
    const rows = await this.db.query(sql<{
      id: string;
      user_id: string | null;
      expires_at: string;
      intent: OauthIntent;
      pending_link_id: string | null;
    }>`
      DELETE FROM idp_oauth_states
      WHERE idp_oauth_states.exchange_code_hash = ${codeHash}
        AND idp_oauth_states.deleted_at IS NULL
      RETURNING idp_oauth_states.id,
        idp_oauth_states.user_id,
        idp_oauth_states.expires_at,
        idp_oauth_states.intent,
        idp_oauth_states.pending_link_id
    `);
    const row = rows[0];
    if (row === undefined || row.user_id === null) return null;
    if (!isLive(row.expires_at, this.clock.now())) return null;
    if (row.intent === 'link' && row.pending_link_id !== null) {
      await this.deleteSessionByHash(row.pending_link_id);
    }
    return row.user_id;
  }

  async createLinkTicket(args: {
    readonly userId: string;
    readonly sessionToken: string;
  }): Promise<{
    readonly ticket: string;
    readonly expiresAtMs: number;
  }> {
    const ticket = this.createId();
    const expiresAtMs = this.clock.now() + AUTH_LINK_TICKET_TTL_MS;
    const now = this.nowIso();
    await this.db.run(sql`
      INSERT INTO idp_link_tickets (
        id, created_at, updated_at, token_hash, user_id, expires_at,
        session_token_hash
      )
      VALUES (
        ${this.createId()}, ${now}, ${now},
        ${hashAuthSecret(this.secret, ticket)}, ${args.userId},
        ${isoFromMs(expiresAtMs)},
        ${hashAuthSecret(this.secret, args.sessionToken)}
      )
    `);
    return { ticket, expiresAtMs };
  }

  async consumeLinkTicket(ticket: string): Promise<{
    readonly userId: string;
    readonly sessionTokenHash: string;
  } | null> {
    const tokenHash = hashAuthSecret(this.secret, ticket);
    const deleted = await this.db.query(sql<{
      id: string;
      user_id: string;
      expires_at: string;
      session_token_hash: string;
    }>`
      DELETE FROM idp_link_tickets
      WHERE idp_link_tickets.token_hash = ${tokenHash}
      RETURNING idp_link_tickets.id,
        idp_link_tickets.user_id,
        idp_link_tickets.expires_at,
        idp_link_tickets.session_token_hash
    `);
    const row = deleted[0];
    if (row === undefined) return null;
    if (!isLive(row.expires_at, this.clock.now())) return null;
    return (await this.isSessionLive(row.user_id, row.session_token_hash))
      ? { userId: row.user_id, sessionTokenHash: row.session_token_hash }
      : null;
  }
}
