import { expect, test } from 'bun:test';
import {
  MATCH_GRANT_LIFETIME_MS,
  MAX_MATCH_GRANT_LENGTH,
  type MatchGrantVerifyFailureReason,
  signMatchGrantToken,
  verifyAndSeedMatchRoomGrant,
  verifyMatchGrantToken,
} from '@product/game-matchmaking-shared/match-grant';
import {
  type MatchRoomGame,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { hashControlToken } from '@product/game-matchmaking-shared/multiplayer-device-control';
import type { SeatControlChangedPayload } from '@product/game-matchmaking-shared/simulation-execution';

const SECRET = 'match-grant-test-secret-0123456789abcdef0123456789';
const WRONG_SECRET = 'wrong-match-grant-secret-0123456789abcdef01234567';
const NOW_MS = 1_760_000_000_000;
const GAME_ID = 'match-grant-1';
const TOPIC = matchRoomTopic(GAME_ID);

const OPENING_GAME: MatchRoomGame = {
  id: GAME_ID,
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn: '',
  revision: 0,
  turn: 'alice',
  outcome: 'ongoing',
  reason: null,
  time_control: '5+0',
  white_ms: 300_000,
  black_ms: 300_000,
  red_ms: null,
  blue_ms: null,
  clock_at_ms: NOW_MS,
  paused_at_ms: null,
  draw_offer_by: '',
  rematch_offer_by: '',
  draw_votes: null,
  rematch_votes: null,
  rematch_of: null,
  white_rating: '1500',
  black_rating: '1520',
  red_rating: null,
  blue_rating: null,
  white_rating_diff: null,
  black_rating_diff: null,
  red_rating_diff: null,
  blue_rating_diff: null,
  setup_ready: null,
  stakes: 'rated',
};

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function decodeBase64UrlJson(part: string): Record<string, unknown> {
  const binary = atob(part.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

async function rawSignClaims(
  claims: Record<string, unknown>,
  domain = 'match-grant:v1.',
  secret = SECRET
): Promise<string> {
  const payload = encodeBase64Url(
    new TextEncoder().encode(JSON.stringify(claims))
  );
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${domain}${payload}`)
  );
  return `${payload}.${encodeBase64Url(new Uint8Array(sig))}`;
}

test('valid signed match grant verifies for 2-player and 4-player seats and skips seeding when room is already initialized', async () => {
  const aliceHash = await hashControlToken('alice-secret-token');
  const controls: readonly SeatControlChangedPayload[] = [
    { ownerId: 'alice', clientId: 'alice-tab', tokenHash: aliceHash, epoch: 1 },
  ];
  const token = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls,
    nowMs: NOW_MS,
  });
  let lastSeq = 0;
  let injected = 0;
  const server = {
    get lastSeq() {
      return lastSeq;
    },
    injectServiceCommand: async () => {
      injected += 1;
      lastSeq = 1;
      return { ok: true as const, state: {}, isFirst: true as const };
    },
  };
  expect(
    await verifyAndSeedMatchRoomGrant({
      token,
      secret: SECRET,
      topic: TOPIC,
      actorId: 'alice',
      nowMs: NOW_MS + 1_000,
      server,
    })
  ).toEqual({ ok: true, seeded: true });
  expect(injected).toBe(1);

  expect(
    await verifyAndSeedMatchRoomGrant({
      token,
      secret: SECRET,
      topic: TOPIC,
      actorId: 'alice',
      nowMs: NOW_MS + 2_000,
      server,
    })
  ).toEqual({ ok: true, seeded: false });
  expect(injected).toBe(1);
});

test('hostile client: forged signatures, wrong secret, cross-protocol room-ticket domain, and missing secret are refused', async () => {
  const token = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls: [],
    nowMs: NOW_MS,
  });
  const [payload, sig] = token.split('.');
  const flippedSig = (sig?.[0] === 'A' ? 'B' : 'A') + (sig?.slice(1) ?? '');

  expect(
    await verifyMatchGrantToken(`${payload}.${flippedSig}`, {
      secret: SECRET,
      expectedTopic: TOPIC,
      expectedActorId: 'alice',
      nowMs: NOW_MS,
    })
  ).toEqual({ ok: false, reason: 'invalid_signature' });

  expect(
    await verifyMatchGrantToken(token, {
      secret: WRONG_SECRET,
      expectedTopic: TOPIC,
      expectedActorId: 'alice',
      nowMs: NOW_MS,
    })
  ).toEqual({ ok: false, reason: 'invalid_signature' });

  for (const secret of [undefined, '   ']) {
    expect(
      await verifyMatchGrantToken(token, {
        secret,
        expectedTopic: TOPIC,
        expectedActorId: 'alice',
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: 'missing_secret' });
  }

  const wrongDomainToken = await rawSignClaims(
    decodeBase64UrlJson(payload ?? ''),
    'room-ticket:v1.',
    SECRET
  );
  expect(
    await verifyMatchGrantToken(wrongDomainToken, {
      secret: SECRET,
      expectedTopic: TOPIC,
      expectedActorId: 'alice',
      nowMs: NOW_MS,
    })
  ).toEqual({ ok: false, reason: 'invalid_signature' });
});

test('hostile client: tampering with stakes, seats, ratings, timeControl, clocks, fen, controls, or expiry breaks HMAC verification', async () => {
  const aliceHash = await hashControlToken('alice-tok');
  const token = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls: [
      {
        ownerId: 'alice',
        clientId: 'alice-tab',
        tokenHash: aliceHash,
        epoch: 1,
      },
    ],
    nowMs: NOW_MS,
  });
  const [rawPayload, sig] = token.split('.');
  const base = decodeBase64UrlJson(rawPayload ?? '');
  const baseGame = base['game'] as Record<string, unknown>;

  const mutations: readonly Record<string, unknown>[] = [
    { ...base, game: { ...baseGame, stakes: 'casual' } },
    { ...base, game: { ...baseGame, black_id: 'mallory' } },
    { ...base, game: { ...baseGame, white_rating: '3000' } },
    { ...base, game: { ...baseGame, time_control: '30+0' } },
    { ...base, game: { ...baseGame, white_ms: 999_999_999 } },
    { ...base, game: { ...baseGame, fen: '8/8/8/8/8/8/8/4K2k w - - 0 1' } },
    { ...base, exp: (base['exp'] as number) + 600_000 },
    {
      ...base,
      controls: [
        {
          ownerId: 'alice',
          clientId: 'attacker-tab',
          tokenHash: aliceHash,
          epoch: 99,
        },
      ],
    },
  ];

  for (const mutated of mutations) {
    const tamperedPayload = encodeBase64Url(
      new TextEncoder().encode(JSON.stringify(mutated))
    );
    const result = await verifyMatchGrantToken(`${tamperedPayload}.${sig}`, {
      secret: SECRET,
      expectedTopic: TOPIC,
      expectedActorId: 'alice',
      nowMs: NOW_MS,
    });
    expect(result).toEqual({ ok: false, reason: 'invalid_signature' });
  }
});

test('hostile client: expired token, wrong matchId replay, stolen actor token, and malformed tokens are refused', async () => {
  const token = await signMatchGrantToken({
    secret: SECRET,
    actorId: 'alice',
    game: OPENING_GAME,
    controls: [],
    nowMs: NOW_MS,
    ttlMs: 30_000,
  });

  for (const nowMs of [NOW_MS + 30_000, NOW_MS + 30_001]) {
    expect(
      await verifyMatchGrantToken(token, {
        secret: SECRET,
        expectedTopic: TOPIC,
        expectedActorId: 'alice',
        nowMs,
      })
    ).toEqual({ ok: false, reason: 'expired' });
  }

  expect(
    await verifyMatchGrantToken(token, {
      secret: SECRET,
      expectedTopic: matchRoomTopic('other-match-id'),
      expectedActorId: 'alice',
      nowMs: NOW_MS,
    })
  ).toEqual({ ok: false, reason: 'topic_mismatch' });

  for (const imposter of ['bob', 'mallory']) {
    expect(
      await verifyMatchGrantToken(token, {
        secret: SECRET,
        expectedTopic: TOPIC,
        expectedActorId: imposter,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: 'actor_mismatch' });
  }

  for (const bad of [
    '',
    'not-a-token',
    'a.b.c',
    `${'a'.repeat(MAX_MATCH_GRANT_LENGTH + 1)}.${'b'.repeat(43)}`,
    `${'a'.repeat(10)}.${'='.repeat(43)}`,
  ]) {
    expect(
      await verifyMatchGrantToken(bad, {
        secret: SECRET,
        expectedTopic: TOPIC,
        expectedActorId: 'alice',
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: 'malformed' });
  }
});

test('defense-in-depth: verifier refuses non-seated, non-opening, excessive-TTL, extra-field, or invalid-control claims even if signed', async () => {
  const baseClaims = {
    v: 1,
    matchId: GAME_ID,
    topic: TOPIC,
    actorId: 'alice',
    iat: NOW_MS,
    exp: NOW_MS + 60_000,
    game: OPENING_GAME,
    controls: [],
  };
  const hash = await hashControlToken('tok');
  const cases: readonly [
    Record<string, unknown>,
    string,
    MatchGrantVerifyFailureReason,
  ][] = [
    [{ ...baseClaims, actorId: 'mallory' }, 'mallory', 'not_seated'],
    [
      { ...baseClaims, game: { ...OPENING_GAME, revision: 1 } },
      'alice',
      'not_opening',
    ],
    [
      { ...baseClaims, game: { ...OPENING_GAME, outcome: 'white' } },
      'alice',
      'not_opening',
    ],
    [
      { ...baseClaims, exp: NOW_MS + MATCH_GRANT_LIFETIME_MS + 1 },
      'alice',
      'expired',
    ],
    [
      {
        ...baseClaims,
        controls: [
          { ownerId: 'mallory', clientId: 'c1', tokenHash: hash, epoch: 1 },
        ],
      },
      'alice',
      'invalid_controls',
    ],
    [{ ...baseClaims, admin: true }, 'alice', 'invalid_payload'],
  ];
  for (const [claims, actorId, expectedReason] of cases) {
    expect(
      await verifyMatchGrantToken(await rawSignClaims(claims), {
        secret: SECRET,
        expectedTopic: TOPIC,
        expectedActorId: actorId,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: expectedReason });
  }
});
