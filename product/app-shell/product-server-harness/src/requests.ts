import { createHash } from 'node:crypto';
import type { JsonValue } from '@platform/test-runtime-shared/json';

export const ORIGIN = 'https://api.example.test';
const PROTOCOL = '4';

export type Envelope = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly clientId: string;
  readonly seq: number;
  readonly createdAt: string;
  readonly originTraceparent: null;
};

type Sender = { readonly id: string; readonly token: string | null };

export const tokenOf = (person: string, session: number): string =>
  `session-${String(session)}-of-${person}-0123456789`;

export function headersOf({ id, token }: Sender): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-anon-id': id,
    'x-sync-protocol': PROTOCOL,
    ...(token === null ? {} : { authorization: `Bearer ${token}` }),
  };
}

export function post(path: string, sender: Sender, body: JsonValue): Request {
  return new Request(`${ORIGIN}/api${path}`, {
    method: 'POST',
    headers: headersOf(sender),
    body: JSON.stringify(body),
  });
}

export function saving(
  sender: Sender,
  mutations: readonly Envelope[]
): Request {
  return post('/mutations', sender, { mutations: [...mutations] });
}

function digestsOf(bytes: Uint8Array): {
  readonly part: string;
  readonly whole: string;
} {
  const part = createHash('sha256').update(bytes).digest();
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(BigInt(bytes.byteLength));
  return {
    part: part.toString('hex'),
    whole: createHash('sha256').update(part).update(size).digest('hex'),
  };
}

export function uploadsOf(
  sender: Sender,
  id: string,
  bytes: Uint8Array
): readonly Request[] {
  const { part, whole } = digestsOf(bytes);
  const upload = new Request(`${ORIGIN}/api/blobs/${id}/chunks/0`, {
    method: 'PUT',
    headers: {
      ...headersOf(sender),
      'content-type': 'application/octet-stream',
      'x-blob-size': String(bytes.byteLength),
      'x-blob-content-type': 'text/csv',
      'x-blob-sha256': whole,
      'x-chunk-sha256': part,
    },
    body: bytes.slice(),
  });
  return [upload, post(`/blobs/${id}/complete`, sender, {})];
}
