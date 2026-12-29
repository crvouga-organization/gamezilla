import { present } from '@platform/assert-shared/present';
import type { HttpFetch } from '@platform/http-client-shared/types';
import {
  bytesOf,
  decoded,
  derived,
  derivedPushKey,
  encoded,
  joined,
  type PushKey,
} from '@platform/web-push-server/push-keys';
import type { Push } from '@platform/web-push-server/push-sender';

type Browser = {
  readonly address: Push['to'];
  readonly read: (body: Uint8Array<ArrayBuffer>) => Promise<string>;
};

export type ReceivedPush = {
  readonly headers: Headers;
  readonly text: string;
  readonly signedBy: string;
  readonly claims: unknown;
};

const TEXT = new TextDecoder();

async function contentKeyAndNonce(
  key: PushKey,
  messageSecret: string,
  body: Uint8Array<ArrayBuffer>
) {
  const salt = body.slice(0, 16);
  const sender = body.slice(21, 86);
  const shared = await crypto.subtle.deriveBits(
    {
      name: 'ECDH',
      public: await crypto.subtle.importKey(
        'raw',
        sender,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        []
      ),
    },
    key.privateKey,
    256
  );
  const input = await derived(new Uint8Array(shared), {
    salt: decoded(messageSecret),
    info: joined(bytesOf('WebPush: info\0'), key.publicKey, sender),
    bytes: 32,
  });
  const part = (name: string, bytes: number) =>
    derived(input, {
      salt,
      info: bytesOf(`Content-Encoding: ${name}\0`),
      bytes,
    });
  return Promise.all([part('aes128gcm', 16), part('nonce', 12)]);
}

async function opened(
  key: PushKey,
  messageSecret: string,
  body: Uint8Array<ArrayBuffer>
): Promise<string> {
  const [contentKey, iv] = await contentKeyAndNonce(key, messageSecret, body);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, [
      'decrypt',
    ]),
    body.slice(86)
  );
  return TEXT.decode(plain.slice(0, -1));
}

export async function openBrowser(service: string): Promise<Browser> {
  const key = await derivedPushKey('a browser', 'its message key', 'ECDH');
  const messageSecret = encoded(
    await derived(bytesOf('a browser'), {
      salt: new Uint8Array(16),
      info: bytesOf('its message secret'),
      bytes: 16,
    })
  );
  return {
    address: {
      endpoint: `${service}/a-secret-path`,
      messageKey: encoded(key.publicKey),
      messageSecret,
    },
    read: (body) => opened(key, messageSecret, body),
  };
}

async function verifiedPass(
  authorization: string | null
): Promise<Pick<ReceivedPush, 'signedBy' | 'claims'>> {
  const [, said = '', claims = '', signature = '', signedBy = ''] = present(
    /^vapid t=([^.]+\.([^.]+))\.([^,]+), k=(.+)$/.exec(authorization ?? ''),
    'a signed pass'
  );
  const key = await crypto.subtle.importKey(
    'raw',
    decoded(signedBy),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const genuine = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    decoded(signature),
    bytesOf(said)
  );
  if (!genuine) throw new Error('the pass is not signed with its own key');
  return { signedBy, claims: JSON.parse(TEXT.decode(decoded(claims))) };
}

export function createPushService(browser: Browser) {
  const received: ReceivedPush[] = [];
  const fetch: HttpFetch = async (input, init) => {
    if (String(input) !== browser.address.endpoint)
      throw new Error('a push to an unknown address');
    const headers = new Headers(init?.headers);
    const body = await new Response(init?.body).arrayBuffer();
    received.push({
      headers,
      text: await browser.read(new Uint8Array(body)),
      ...(await verifiedPass(headers.get('authorization'))),
    });
    return new Response(null, { status: 201 });
  };
  return { fetch, received };
}
