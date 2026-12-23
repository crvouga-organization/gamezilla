const UTF8_ENCODER = new TextEncoder();

export const CLIP_BOS_TOKEN_ID = 49_406;
export const CLIP_EOS_TOKEN_ID = 49_407;
export const CLIP_CONTEXT_LENGTH = 77;

const TOKEN_PATTERN =
  /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+/gu;

function buildByteEncoder(): ReadonlyMap<number, string> {
  const bytes: number[] = [];
  for (let b = 33; b <= 126; b++) bytes.push(b);
  for (let b = 161; b <= 172; b++) bytes.push(b);
  for (let b = 174; b <= 255; b++) bytes.push(b);
  const chars = [...bytes];
  let extra = 0;
  for (let b = 0; b < 256; b++) {
    if (!bytes.includes(b)) {
      bytes.push(b);
      chars.push(256 + extra);
      extra++;
    }
  }
  const map = new Map<number, string>();
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    const code = chars[i];
    if (byte !== undefined && code !== undefined) {
      map.set(byte, String.fromCharCode(code));
    }
  }
  return map;
}

const BYTE_ENCODER = buildByteEncoder();

function bestPairOf(
  word: readonly string[],
  ranks: ReadonlyMap<string, number>
): readonly [string, string] | null {
  let bestRank = Number.POSITIVE_INFINITY;
  let bestPair: readonly [string, string] | null = null;
  for (let i = 0; i < word.length - 1; i++) {
    const first = word[i];
    const second = word[i + 1];
    if (first === undefined || second === undefined) continue;
    const rank = ranks.get(`${first} ${second}`);
    if (rank !== undefined && rank < bestRank) {
      bestRank = rank;
      bestPair = [first, second];
    }
  }
  return bestPair;
}

function mergePair(
  word: readonly string[],
  pair: readonly [string, string]
): string[] {
  const [first, second] = pair;
  const next: string[] = [];
  let skipNext = false;
  for (let i = 0; i < word.length; i++) {
    if (skipNext) {
      skipNext = false;
      continue;
    }
    const current = word[i];
    if (current === first && word[i + 1] === second) {
      next.push(`${first}${second}`);
      skipNext = true;
    } else if (current !== undefined) {
      next.push(current);
    }
  }
  return next;
}

function parseMerges(mergesText: string): ReadonlyMap<string, number> {
  const lines = mergesText
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.length > 0);
  const ranks = new Map<string, number>();
  const limit = Math.min(lines.length, 48_894);
  for (let index = 0; index < limit; index++) {
    const line = lines[index];
    if (line !== undefined) ranks.set(line, index);
  }
  return ranks;
}

function runBpe(
  token: string,
  ranks: ReadonlyMap<string, number>,
  cache: Map<string, readonly string[]>
): readonly string[] {
  const cached = cache.get(token);
  if (cached) return cached;
  if (token.length === 0) return [];
  let word = Array.from(token);
  const last = word[word.length - 1];
  if (last !== undefined) word[word.length - 1] = `${last}</w>`;
  for (const _step of Array.from({ length: token.length })) {
    if (word.length <= 1) break;
    const pair = bestPairOf(word, ranks);
    if (pair === null) break;
    word = mergePair(word, pair);
  }
  cache.set(token, word);
  return word;
}

function encodePieceIds(
  piece: string,
  vocab: Readonly<Record<string, number>>,
  ranks: ReadonlyMap<string, number>,
  cache: Map<string, readonly string[]>
): number[] {
  const encoded = Array.from(UTF8_ENCODER.encode(piece))
    .map((byte) => BYTE_ENCODER.get(byte) ?? '')
    .join('');
  const ids: number[] = [];
  for (const subtoken of runBpe(encoded, ranks, cache)) {
    const id = vocab[subtoken];
    if (id !== undefined) ids.push(id);
  }
  return ids;
}

export type ClipTokenizer = {
  readonly encode: (text: string) => readonly number[];
  readonly encodeBatch: (texts: readonly string[]) => {
    readonly inputIds: BigInt64Array;
    readonly seqLen: number;
  };
};

export function createClipTokenizer(
  vocab: Readonly<Record<string, number>>,
  mergesText: string
): ClipTokenizer {
  const ranks = parseMerges(mergesText);
  const cache = new Map<string, readonly string[]>();

  function encode(text: string): readonly number[] {
    const cleaned = text.trim().replace(/\s+/g, ' ').toLowerCase();
    const ids: number[] = [CLIP_BOS_TOKEN_ID];
    const matches = cleaned.match(TOKEN_PATTERN) ?? [];
    for (const piece of matches) {
      for (const id of encodePieceIds(piece, vocab, ranks, cache)) {
        if (ids.length >= CLIP_CONTEXT_LENGTH - 1) break;
        ids.push(id);
      }
      if (ids.length >= CLIP_CONTEXT_LENGTH - 1) break;
    }
    ids.push(CLIP_EOS_TOKEN_ID);
    return ids;
  }

  function encodeBatch(texts: readonly string[]): {
    readonly inputIds: BigInt64Array;
    readonly seqLen: number;
  } {
    const encoded = texts.map(encode);
    const seqLen = Math.min(
      CLIP_CONTEXT_LENGTH,
      Math.max(2, ...encoded.map((row) => row.length))
    );
    const inputIds = new BigInt64Array(texts.length * seqLen);
    inputIds.fill(BigInt(CLIP_EOS_TOKEN_ID));
    encoded.forEach((tokens, row) => {
      const base = row * seqLen;
      const count = Math.min(seqLen, tokens.length);
      for (let col = 0; col < count; col++) {
        const token = tokens[col];
        if (token !== undefined) inputIds[base + col] = BigInt(token);
      }
    });
    return { inputIds, seqLen };
  }

  return { encode, encodeBatch };
}
