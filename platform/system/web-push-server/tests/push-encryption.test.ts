import { expect, test } from 'bun:test';
import {
  encryptedPush,
  oncePushKey,
} from '@platform/web-push-server/push-encryption';
import {
  decoded,
  derivedPushKey,
  encoded,
  type PushKey,
} from '@platform/web-push-server/push-keys';

async function publishedKey(
  privateKey: string,
  publicKey: string
): Promise<PushKey> {
  const point = decoded(publicKey);
  return {
    publicKey: point,
    privateKey: await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        d: privateKey,
        x: encoded(point.slice(1, 33)),
        y: encoded(point.slice(33)),
      },
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    ),
  };
}

test('the example published with the web push standard encrypts to the published bytes', async () => {
  const body = await encryptedPush(
    {
      messageKey:
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      messageSecret: 'BTBZMqHH6r4Tts7J_aSIgg',
    },
    'When I grow up, I want to be a watermelon',
    {
      salt: decoded('DGv6ra1nlYgDCS1FRnbzlw'),
      key: await publishedKey(
        'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
        'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
      ),
    }
  );
  expect(encoded(body)).toBe(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
  );
});

test('one server secret always gives the same key, and each message gets its own', async () => {
  const publicKeyOf = async (secret: string, purpose: string) =>
    encoded((await derivedPushKey(secret, purpose, 'ECDSA')).publicKey);
  const signing = await publicKeyOf('server secret', 'web push signing key');
  expect(signing).toMatch(/^B[A-Za-z0-9_-]{86}$/);
  expect(await publicKeyOf('server secret', 'web push signing key')).toBe(
    signing
  );
  expect(await publicKeyOf('another secret', 'web push signing key')).not.toBe(
    signing
  );

  const onceOf = async (id: string) => {
    const { salt, key } = await oncePushKey('server secret', id);
    return {
      salt: encoded(salt),
      key: encoded(key.publicKey),
    };
  };
  const first = await onceOf('message-1');
  const second = await onceOf('message-2');
  expect(second.salt).not.toBe(first.salt);
  expect(second.key).not.toBe(first.key);
  expect(await onceOf('message-1')).toEqual(first);
});
