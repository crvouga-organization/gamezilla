import type { Clock, Timers } from '@platform/clock-shared/types';
import { createDeadlineFetch } from '@platform/http-client-shared/deadline-fetch';
import type { HttpFetch } from '@platform/http-client-shared/types';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { encryptedPush, oncePushKey, type PushReader } from './push-encryption';
import { bytesOf, derivedPushKey, encoded, type PushKey } from './push-keys';

const ANSWER_WITHIN_MS = 5_000;
const PASS_LIFETIME_S = 12 * 3_600;
const TOPIC_LENGTH = 32;
const GONE = [404, 410];

export type Push = {
  readonly to: PushReader & { readonly endpoint: string };
  readonly about: string;
  readonly urgent: boolean;
  readonly keptForMs: number;
  readonly text: string;
};

export type PushSender = {
  readonly serverKey: () => Promise<string>;
  readonly send: (push: Push) => Promise<'sent' | 'gone'>;
};

type PushPorts = {
  readonly secret: () => Promise<string>;
  readonly contact: string;
  readonly fetch: HttpFetch;
  readonly timers: Timers;
  readonly clock: Clock;
  readonly createId: CreateId;
};

type Signing = { readonly secret: string; readonly key: PushKey };

async function topicOf(about: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytesOf(about));
  return encoded(new Uint8Array(digest, 0, digest.byteLength)).slice(
    0,
    TOPIC_LENGTH
  );
}

async function signedPass(
  claims: {
    readonly aud: string;
    readonly exp: number;
    readonly sub: string;
  },
  { privateKey }: PushKey
): Promise<string> {
  const said = [{ alg: 'ES256', typ: 'JWT' }, claims]
    .map((part) => encoded(bytesOf(JSON.stringify(part))))
    .join('.');
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    bytesOf(said)
  );
  return `${said}.${encoded(new Uint8Array(signature, 0, signature.byteLength))}`;
}

function signingWith(readSecret: PushPorts['secret']): () => Promise<Signing> {
  let held: Signing | null = null;
  return async () => {
    const secret = await readSecret();
    if (held?.secret !== secret)
      held = {
        secret,
        key: await derivedPushKey(secret, 'web push signing key', 'ECDSA'),
      };
    return held;
  };
}

export function createPushSender(ports: PushPorts): PushSender {
  const fetch = createDeadlineFetch({
    fetch: ports.fetch,
    timers: ports.timers,
    timeoutMs: ANSWER_WITHIN_MS,
  });
  const signing = signingWith(ports.secret);
  return {
    serverKey: async () => encoded((await signing()).key.publicKey),
    send: async ({ to, about, urgent, keptForMs, text }) => {
      const { secret, key } = await signing();
      const service = new URL(to.endpoint);
      const [pass, topic, body] = await Promise.all([
        signedPass(
          {
            aud: service.origin,
            exp: Math.floor(ports.clock.now() / 1_000) + PASS_LIFETIME_S,
            sub: ports.contact,
          },
          key
        ),
        topicOf(about),
        oncePushKey(secret, ports.createId()).then((once) =>
          encryptedPush(to, text, once)
        ),
      ]);
      const response = await fetch(to.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `vapid t=${pass}, k=${encoded(key.publicKey)}`,
          'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream',
          TTL: String(Math.floor(keptForMs / 1_000)),
          Topic: topic,
          Urgency: urgent ? 'high' : 'normal',
        },
        body,
      });
      await response.body?.cancel();
      if (response.ok) return 'sent';
      if (GONE.includes(response.status)) return 'gone';
      throw new Error(
        `${service.hostname} refused a push with ${String(response.status)}`
      );
    },
  };
}
