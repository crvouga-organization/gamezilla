import { expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import {
  isSealOf,
  sealOf,
} from '@platform/room-adapter-durable-object-shared/seal';

const TEXT = '["chess-match:1",4,["c5"],[{"seq":5}]]';
const KEY = 'the key of this room';

test('a seal is the keyed digest of its text and nothing else', async () => {
  const digest = createHmac('sha256', KEY)
    .update(`room-do:unsaved:v1\n${TEXT}`)
    .digest('base64url');
  expect(await sealOf(TEXT, KEY)).toBe(digest);
  expect(await isSealOf(TEXT, digest, KEY)).toBe(true);
});

test('a seal holds for its own text under its own key only', async () => {
  const seal = await sealOf(TEXT, KEY);
  expect(await isSealOf(`${TEXT} `, seal, KEY)).toBe(false);
  expect(await isSealOf(TEXT, seal, `${KEY}!`)).toBe(false);
  for (const [at, letter] of [...seal].entries()) {
    const other = letter === 'A' ? 'B' : 'A';
    const changed = `${seal.slice(0, at)}${other}${seal.slice(at + 1)}`;
    expect(await isSealOf(TEXT, changed, KEY)).toBe(false);
  }
});

test.each([
  ['nothing', () => ''],
  ['a part of it', (seal: string) => seal.slice(1)],
  ['more than it', (seal: string) => `${seal}A`],
  ['padding', (seal: string) => `${seal}=`],
  ['other letters', (seal: string) => `${seal.slice(1)}ä`],
])('%s is no seal', async (_what, written) => {
  const seal = await sealOf(TEXT, KEY);
  expect(await isSealOf(TEXT, written(seal), KEY)).toBe(false);
});

test('without a key nothing can be sealed', async () => {
  await expect(sealOf(TEXT, '')).rejects.toThrow('needs the key of its room');
});
