import { createHash } from 'node:crypto';
import { CC0_LICENSE_URL } from './lockfile';

export type SfxMintCandidate = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly durationMs: number;
  readonly score: number;
  readonly fit: string;
  readonly license: 'CC0-1.0';
  readonly licenseUrl: string;
  readonly pageUrl: string;
  readonly wavUrl: string;
  readonly mp3Url: string;
  readonly wavSha256: string;
};

type SfxMintSearchQuery = {
  readonly query: string;
  readonly maxDurationMs: number;
  readonly limit: number;
};

type SfxMintSearchResult =
  | {
      readonly ok: true;
      readonly candidates: readonly SfxMintCandidate[];
      readonly rejectedCount: number;
    }
  | {
      readonly ok: false;
      readonly code: 'PROVIDER_ERROR' | 'QUOTA_EXCEEDED';
      readonly reason: string;
    };

type SfxMintDownloadResult =
  | {
      readonly ok: true;
      readonly bytes: Uint8Array;
      readonly sha256: string;
      readonly extension: '.wav';
    }
  | {
      readonly ok: false;
      readonly code:
        | 'MISSING_CREDENTIALS'
        | 'QUOTA_EXCEEDED'
        | 'HASH_MISMATCH'
        | 'LICENSE_REJECTED'
        | 'PROVIDER_ERROR';
      readonly reason: string;
    };

export type SfxMintProvider = {
  readonly search: (query: SfxMintSearchQuery) => Promise<SfxMintSearchResult>;
  readonly download: (
    candidate: SfxMintCandidate,
    apiKey: string | undefined
  ) => Promise<SfxMintDownloadResult>;
};

export type FetchLike = (
  url: string,
  init?: { readonly headers?: Readonly<Record<string, string>> }
) => Promise<Response>;

const SFXMINT_BASE = 'https://sfxmint.com';
const PUBLIC_SOUND_PAGE_PREFIX = 'https://sfxmint.com/sounds/';
const PUBLIC_DOWNLOAD_PREFIX = 'https://sfxmint.com/dl/';
const SHA256_RE = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripSignedQuery(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.search = '';
    return parsed.toString();
  } catch {
    return rawUrl.split('?')[0] ?? rawUrl;
  }
}

function isApprovedPublicLicense(raw: Record<string, unknown>): boolean {
  const license = raw['license'];
  if (license !== 'CC0' && license !== 'CC0-1.0') return false;
  if (raw['recommendation_status'] !== 'eligible') return false;
  const origin = raw['origin'];
  if (
    typeof origin === 'string' &&
    /private|order|generated|ai[-_ ]?studio/i.test(origin)
  ) {
    return false;
  }
  return true;
}

function extractWavSha256(raw: Record<string, unknown>): string | null {
  const formatMetadata = raw['format_metadata'];
  if (!isRecord(formatMetadata)) return null;
  const wav = formatMetadata['wav'];
  if (!isRecord(wav)) return null;
  if (wav['decodable'] === false || wav['signal_ok'] === false) return null;
  const sha = wav['sha256'];
  return typeof sha === 'string' && SHA256_RE.test(sha) ? sha : null;
}

function extractPublicUrls(raw: Record<string, unknown>): {
  readonly pageUrl: string;
  readonly wavUrl: string;
  readonly mp3Url: string;
} | null {
  const pageUrl = raw['page_url'];
  const wavUrl = raw['wav_url'];
  const mp3Url = raw['mp3_url'];
  if (
    typeof pageUrl !== 'string' ||
    typeof wavUrl !== 'string' ||
    typeof mp3Url !== 'string'
  ) {
    return null;
  }
  const cleanPage = stripSignedQuery(pageUrl);
  const cleanWav = stripSignedQuery(wavUrl);
  const cleanMp3 = stripSignedQuery(mp3Url);
  const validPrefixes =
    cleanPage.startsWith(PUBLIC_SOUND_PAGE_PREFIX) &&
    cleanWav.startsWith(PUBLIC_DOWNLOAD_PREFIX) &&
    cleanMp3.startsWith(PUBLIC_DOWNLOAD_PREFIX);
  return validPrefixes
    ? { pageUrl: cleanPage, wavUrl: cleanWav, mp3Url: cleanMp3 }
    : null;
}

function extractCandidateMetrics(
  raw: Record<string, unknown>,
  maxDurationMs: number
): {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly durationMs: number;
  readonly score: number;
} | null {
  const slug = raw['slug'];
  const title = raw['title'];
  const description = raw['description'];
  const durationMs = raw['duration_ms'];
  const score = raw['score'];
  const validStrings =
    typeof slug === 'string' &&
    typeof title === 'string' &&
    typeof description === 'string';
  const validNumbers =
    typeof durationMs === 'number' &&
    typeof score === 'number' &&
    durationMs > 0 &&
    durationMs <= maxDurationMs;
  if (!validStrings || !validNumbers) return null;
  return {
    slug,
    title,
    description,
    durationMs: Math.round(durationMs),
    score,
  };
}

function parseCandidate(
  raw: unknown,
  maxDurationMs: number
): SfxMintCandidate | null {
  if (!isRecord(raw) || !isApprovedPublicLicense(raw)) return null;
  const urls = extractPublicUrls(raw);
  const wavSha256 = extractWavSha256(raw);
  const metrics = extractCandidateMetrics(raw, maxDurationMs);
  if (urls === null || wavSha256 === null || metrics === null) return null;
  const tagsRaw = raw['tags'];
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    ...metrics,
    tags,
    fit: typeof raw['fit'] === 'string' ? raw['fit'] : 'partial',
    license: 'CC0-1.0',
    licenseUrl: CC0_LICENSE_URL,
    ...urls,
    wavSha256,
  };
}

function rankCandidates(
  candidates: readonly SfxMintCandidate[]
): readonly SfxMintCandidate[] {
  return [...candidates].sort((left, right) => {
    const fitDiff =
      (right.fit === 'full' ? 1 : 0) - (left.fit === 'full' ? 1 : 0);
    if (fitDiff !== 0) return fitDiff;
    const scoreDiff =
      Math.round(right.score * 10000) - Math.round(left.score * 10000);
    if (scoreDiff !== 0) return scoreDiff;
    if (left.durationMs !== right.durationMs) {
      return left.durationMs - right.durationMs;
    }
    return left.slug < right.slug ? -1 : left.slug > right.slug ? 1 : 0;
  });
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function mapDownloadErrorStatus(
  status: number,
  slug: string
): SfxMintDownloadResult {
  if (status === 429 || status === 402) {
    return {
      ok: false,
      code: 'QUOTA_EXCEEDED',
      reason: `SFXMint download quota exceeded (HTTP ${String(status)}).`,
    };
  }
  if (status === 401 || status === 403) {
    return {
      ok: false,
      code: 'MISSING_CREDENTIALS',
      reason: `SFXMint rejected SFXMINT_API_KEY (HTTP ${String(status)}).`,
    };
  }
  return {
    ok: false,
    code: 'PROVIDER_ERROR',
    reason: `SFXMint download returned HTTP ${String(status)} for "${slug}".`,
  };
}

async function runSfxMintSearch(
  fetchImpl: FetchLike,
  baseUrl: string,
  query: SfxMintSearchQuery
): Promise<SfxMintSearchResult> {
  const params = new URLSearchParams({
    q: query.query,
    max_duration_ms: String(query.maxDurationMs),
    limit: String(query.limit),
    response: 'structured',
  });
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/search?${params.toString()}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      code: 'PROVIDER_ERROR',
      reason: `SFXMint search request failed: ${message}`,
    };
  }
  if (response.status === 429) {
    return {
      ok: false,
      code: 'QUOTA_EXCEEDED',
      reason: 'SFXMint search rate limit reached (HTTP 429).',
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      code: 'PROVIDER_ERROR',
      reason: `SFXMint search returned HTTP ${String(response.status)}.`,
    };
  }
  const payload: unknown = await response.json();
  const rawList =
    isRecord(payload) && Array.isArray(payload['candidates'])
      ? payload['candidates']
      : [];
  const accepted: SfxMintCandidate[] = [];
  let rejectedCount = 0;
  for (const item of rawList) {
    const parsed = parseCandidate(item, query.maxDurationMs);
    if (parsed === null) rejectedCount += 1;
    else accepted.push(parsed);
  }
  return { ok: true, candidates: rankCandidates(accepted), rejectedCount };
}

function isCc0License(license: string): boolean {
  return license === 'CC0-1.0';
}

async function runSfxMintDownload(args: {
  readonly fetchImpl: FetchLike;
  readonly baseUrl: string;
  readonly candidate: SfxMintCandidate;
  readonly apiKey: string | undefined;
}): Promise<SfxMintDownloadResult> {
  const { fetchImpl, baseUrl, candidate, apiKey } = args;
  const policyOk =
    isCc0License(candidate.license) &&
    candidate.pageUrl.startsWith(PUBLIC_SOUND_PAGE_PREFIX) &&
    candidate.wavUrl.startsWith(PUBLIC_DOWNLOAD_PREFIX);
  if (!policyOk) {
    return {
      ok: false,
      code: 'LICENSE_REJECTED',
      reason: `Candidate "${candidate.slug}" failed CC0-1.0 public-library policy verification.`,
    };
  }
  if (apiKey === undefined || apiKey.trim().length === 0) {
    return {
      ok: false,
      code: 'MISSING_CREDENTIALS',
      reason:
        'SFXMINT_API_KEY is required for programmatic CC0 library downloads.',
    };
  }
  let response: Response;
  try {
    response = await fetchImpl(
      candidate.wavUrl.replace(SFXMINT_BASE, baseUrl),
      { headers: { Authorization: `Bearer ${apiKey.trim()}` } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      code: 'PROVIDER_ERROR',
      reason: `SFXMint download failed for "${candidate.slug}": ${message}`,
    };
  }
  if (!response.ok)
    return mapDownloadErrorStatus(response.status, candidate.slug);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actualSha = sha256Hex(bytes);
  if (actualSha !== candidate.wavSha256) {
    return {
      ok: false,
      code: 'HASH_MISMATCH',
      reason: `Downloaded SHA-256 for "${candidate.slug}" did not match declared metadata.`,
    };
  }
  return { ok: true, bytes, sha256: actualSha, extension: '.wav' };
}

function stripTrailingSlashes(input: string): string {
  let end = input.length;
  for (let i = input.length - 1; i >= 0; i -= 1) {
    if (input.charCodeAt(i) !== 47) break;
    end = i;
  }
  return input.slice(0, end);
}

export function createSfxMintProvider(args: {
  readonly fetchImpl: FetchLike;
  readonly baseUrl?: string;
}): SfxMintProvider {
  const baseUrl = stripTrailingSlashes(args.baseUrl ?? SFXMINT_BASE);
  return {
    search: (query) => runSfxMintSearch(args.fetchImpl, baseUrl, query),
    download: (candidate, apiKey) =>
      runSfxMintDownload({
        fetchImpl: args.fetchImpl,
        baseUrl,
        candidate,
        apiKey,
      }),
  };
}
