import { expect, test } from 'bun:test';
import {
  type MoveReceiptPayload,
  signMoveReceipt,
  verifyMoveReceipt,
} from '@platform/room-adapter-durable-object-shared/move-receipt';

const SAMPLE_PAYLOAD: MoveReceiptPayload = {
  gameId: 'game-42',
  revision: 17,
  seq: 18,
  fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  pgn: '1. e4 e5',
  turn: 'white',
  outcome: 'ongoing',
  whiteMs: 295_000,
  blackMs: 298_000,
  clockAtMs: 1_700_000_000_000,
};

test('signs and verifies receipts with string, Uint8Array, and CryptoKey secrets', async () => {
  const secret = 'super-secret-room-receipt-key';
  const receipt = await signMoveReceipt(SAMPLE_PAYLOAD, secret);

  expect(receipt.signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await verifyMoveReceipt(receipt, secret)).toBe(true);

  const bytesSecret = new TextEncoder().encode(secret);
  expect(await verifyMoveReceipt(receipt, bytesSecret)).toBe(true);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    bytesSecret,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
  const keySigned = await signMoveReceipt(SAMPLE_PAYLOAD, cryptoKey);
  expect(keySigned.signature).toBe(receipt.signature);
  expect(await verifyMoveReceipt(keySigned, cryptoKey)).toBe(true);
});

test('canonicalizes optional clock fields and object key order identically', async () => {
  const secret = 'canonical-secret';
  const minimal: MoveReceiptPayload = {
    gameId: 'g1',
    revision: 1,
    seq: 1,
    fen: 'start',
    pgn: '1. d4',
    turn: 'black',
    outcome: 'ongoing',
  };
  const reorderedWithNulls: MoveReceiptPayload = {
    outcome: 'ongoing',
    turn: 'black',
    pgn: '1. d4',
    fen: 'start',
    seq: 1,
    revision: 1,
    gameId: 'g1',
    whiteMs: null,
    blackMs: null,
    redMs: null,
    blueMs: null,
    clockAtMs: null,
  };

  const a = await signMoveReceipt(minimal, secret);
  const b = await signMoveReceipt(reorderedWithNulls, secret);
  expect(a.signature).toBe(b.signature);
  expect(
    await verifyMoveReceipt({ ...a, payload: reorderedWithNulls }, secret)
  ).toBe(true);
});

test('rejects tampered payloads and wrong secrets', async () => {
  const secret = 'secret-a';
  const receipt = await signMoveReceipt(SAMPLE_PAYLOAD, secret);

  expect(await verifyMoveReceipt(receipt, 'secret-b')).toBe(false);
  expect(
    await verifyMoveReceipt(
      { ...receipt, payload: { ...SAMPLE_PAYLOAD, revision: 18 } },
      secret
    )
  ).toBe(false);
  expect(
    await verifyMoveReceipt(
      { ...receipt, payload: { ...SAMPLE_PAYLOAD, seq: 19 } },
      secret
    )
  ).toBe(false);
  expect(
    await verifyMoveReceipt(
      { ...receipt, payload: { ...SAMPLE_PAYLOAD, outcome: 'white' } },
      secret
    )
  ).toBe(false);
  expect(
    await verifyMoveReceipt(
      { ...receipt, payload: { ...SAMPLE_PAYLOAD, whiteMs: 999_999 } },
      secret
    )
  ).toBe(false);
});

test('rejects malformed or modified signatures without throwing', async () => {
  const secret = 'secret-a';
  const receipt = await signMoveReceipt(SAMPLE_PAYLOAD, secret);
  const flippedFirst =
    receipt.signature[0] === 'A'
      ? `B${receipt.signature.slice(1)}`
      : `A${receipt.signature.slice(1)}`;

  expect(await verifyMoveReceipt({ ...receipt, signature: '' }, secret)).toBe(
    false
  );
  expect(
    await verifyMoveReceipt({ ...receipt, signature: 'too-short' }, secret)
  ).toBe(false);
  expect(
    await verifyMoveReceipt(
      { ...receipt, signature: `${receipt.signature}=` },
      secret
    )
  ).toBe(false);
  expect(
    await verifyMoveReceipt({ ...receipt, signature: flippedFirst }, secret)
  ).toBe(false);
});
