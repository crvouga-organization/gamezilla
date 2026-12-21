import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  createSfxMintProvider,
  type FetchLike,
} from '@pkgs/sounds-server-ts/sfxmint';

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function makeFakeFetch(args: {
  readonly searchPayload: unknown;
  readonly downloads?: Readonly<Record<string, Uint8Array>>;
  readonly onRequest?: (url: string, init?: RequestInit) => void;
}): FetchLike {
  return (url: string, init?: RequestInit) =>
    new Promise((resolve) => {
      args.onRequest?.(url, init);
      if (url.includes('/api/v1/search')) {
        resolve(
          new Response(JSON.stringify(args.searchPayload), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        );
        return;
      }
      const dlBytes = args.downloads?.[url];
      if (dlBytes !== undefined) {
        resolve(
          new Response(new Uint8Array(dlBytes), {
            status: 200,
            headers: { 'content-type': 'audio/wav' },
          })
        );
        return;
      }
      resolve(new Response('not found', { status: 404 }));
    });
}

function makeRawCandidate(args: {
  readonly slug: string;
  readonly score: number;
  readonly hash: string;
  readonly license?: string;
  readonly pageUrl?: string;
  readonly signalOk?: boolean;
}) {
  return {
    slug: args.slug,
    title: args.slug,
    description: `${args.slug} wood tap`,
    fit: 'full',
    score: args.score,
    duration_ms: 230,
    ...(args.license === undefined ? {} : { license: args.license }),
    recommendation_status: 'eligible',
    page_url: args.pageUrl ?? `https://sfxmint.com/sounds/${args.slug}`,
    wav_url: `https://sfxmint.com/dl/${args.slug}.wav`,
    mp3_url: `https://sfxmint.com/dl/${args.slug}.mp3`,
    format_metadata: {
      wav: {
        sha256: args.hash,
        decodable: true,
        signal_ok: args.signalOk ?? true,
      },
    },
  };
}

function buildMixedCandidates(validHash: string) {
  return [
    makeRawCandidate({
      slug: 'private-ai-top',
      score: 0.99,
      hash: validHash,
      license: 'CC0',
      pageUrl: 'https://sfxmint.com/orders/private-ai-top',
    }),
    makeRawCandidate({ slug: 'missing-license', score: 0.98, hash: validHash }),
    makeRawCandidate({
      slug: 'commercial-license',
      score: 0.97,
      hash: validHash,
      license: 'PROPRIETARY',
    }),
    makeRawCandidate({
      slug: 'bad-signal',
      score: 0.96,
      hash: validHash,
      license: 'CC0-1.0',
      signalOk: false,
    }),
    makeRawCandidate({
      slug: 'oak-piece-tap-b',
      score: 0.85,
      hash: validHash,
      license: 'CC0',
    }),
    makeRawCandidate({
      slug: 'oak-piece-tap-a',
      score: 0.85,
      hash: validHash,
      license: 'CC0-1.0',
    }),
  ];
}

async function verifySearchFiltering(): Promise<void> {
  const validHash = sha256(new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]));
  const seenUrls: string[] = [];
  const provider = createSfxMintProvider({
    fetchImpl: makeFakeFetch({
      onRequest: (url) => seenUrls.push(url),
      searchPayload: { candidates: buildMixedCandidates(validHash) },
    }),
  });
  const res = await provider.search({
    query: 'wooden piece on board',
    maxDurationMs: 1200,
    limit: 6,
  });
  expect(res.ok).toBe(true);
  if (!res.ok) return;
  expect(res.candidates.map((c) => c.slug)).toEqual([
    'oak-piece-tap-a',
    'oak-piece-tap-b',
  ]);
  expect(seenUrls.every((u) => !u.includes('/orders'))).toBe(true);
  expect(seenUrls[0]).toContain('response=structured');
}

async function verifyDownloadAndAuth(): Promise<void> {
  const goodBytes = new Uint8Array([82, 73, 70, 70, 9, 8, 7, 6]);
  const goodHash = sha256(goodBytes);
  const authHeaders: string[] = [];
  const provider = createSfxMintProvider({
    fetchImpl: makeFakeFetch({
      onRequest: (_url, init) => {
        const auth = new Headers(init?.headers).get('authorization');
        if (auth !== null) authHeaders.push(auth);
      },
      searchPayload: { candidates: [] },
      downloads: {
        'https://sfxmint.com/dl/oak-good.wav': goodBytes,
        'https://sfxmint.com/dl/oak-corrupt.wav': new Uint8Array([
          82, 73, 70, 70, 0, 0, 0, 0,
        ]),
      },
    }),
  });
  const candidate = {
    slug: 'oak-good',
    title: 'Oak Good',
    description: 'oak good wood tap',
    tags: ['wood'],
    fit: 'full',
    score: 0.9,
    durationMs: 200,
    pageUrl: 'https://sfxmint.com/sounds/oak-good',
    wavUrl: 'https://sfxmint.com/dl/oak-good.wav',
    mp3Url: 'https://sfxmint.com/dl/oak-good.mp3',
    wavSha256: goodHash,
    license: 'CC0-1.0' as const,
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
  };

  const noKey = await provider.download(candidate, undefined);
  expect(noKey.ok ? '' : noKey.code).toBe('MISSING_CREDENTIALS');
  const okDl = await provider.download(candidate, 'secret-token-xyz');
  expect(okDl.ok ? okDl.sha256 : '').toBe(goodHash);
  expect(authHeaders).toEqual(['Bearer secret-token-xyz']);

  const corrupt = await provider.download(
    {
      ...candidate,
      slug: 'oak-corrupt',
      wavUrl: 'https://sfxmint.com/dl/oak-corrupt.wav',
    },
    'secret-token-xyz'
  );
  expect(corrupt.ok ? '' : corrupt.code).toBe('HASH_MISMATCH');
  expect(corrupt.ok ? '' : corrupt.reason).not.toContain('secret-token-xyz');
}

describe('sfxmint public CC0 adapter', () => {
  test('rejects missing license, conflicting license, private AI origin, and undecodable takes', async () => {
    await verifySearchFiltering();
  });

  test('verifies SHA-256 on download and requires credentials without leaking secret', async () => {
    await verifyDownloadAndAuth();
  });
});
