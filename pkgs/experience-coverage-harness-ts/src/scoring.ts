import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export const UICLIP_LOGIT_SCALE = 100;
const POSITIVE_PREFIX = 'ui screenshot. well-designed. ';
const NEGATIVE_PREFIX = 'ui screenshot. poor design. ';

export type StoryCatalogEntry = {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly name: string;
  readonly importPath: string;
  readonly tags: readonly string[];
};

export type FormFactor = 'mobile' | 'tablet' | 'desktop';

export type ScreenScenarioSpec = {
  readonly key: string;
  readonly storyId: string;
  readonly title: string;
  readonly storyName: string;
  readonly width: number;
  readonly height: number;
  readonly formFactor: FormFactor;
  readonly suffix: string;
  readonly globals: Readonly<Record<string, string>>;
  readonly caption: string;
};

export type UiClipScope = 'screens' | 'all';

export type UiClipScoreResult = {
  readonly score: number;
  readonly rawScore: number;
  readonly poorScore: number;
  readonly margin: number;
};

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function formFactorOfWidth(width: number): FormFactor {
  if (width <= 480) return 'mobile';
  if (width <= 900) return 'tablet';
  return 'desktop';
}

function formFactorLabel(formFactor: FormFactor): string {
  switch (formFactor) {
    case 'mobile':
      return 'mobile app screen';
    case 'tablet':
      return 'tablet web screen';
    case 'desktop':
      return 'desktop web screen';
  }
}

function isScreenStory(
  story: string | Pick<StoryCatalogEntry, 'id' | 'title'>
): boolean {
  const id = typeof story === 'string' ? story : story.id;
  const title = typeof story === 'string' ? '' : story.title;
  return (
    id.startsWith('screens-') ||
    id.startsWith('space-') ||
    id.startsWith('templates-') ||
    id.startsWith('layouts-') ||
    title.startsWith('Screens/') ||
    title.startsWith('Templates/')
  );
}

export function matchesScopeAndPattern(
  story: string | Pick<StoryCatalogEntry, 'id' | 'title'>,
  scope: UiClipScope,
  pattern?: RegExp
): boolean {
  const id = typeof story === 'string' ? story : story.id;
  if (scope === 'screens' && !isScreenStory(story)) return false;
  if (pattern && !pattern.test(id)) return false;
  return true;
}

function humanizeSegment(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function screenCaptionOf(options: {
  readonly title: string;
  readonly storyName: string;
  readonly width: number;
  readonly globals: Readonly<Record<string, string>>;
}): string {
  const formFactor = formFactorLabel(formFactorOfWidth(options.width));
  const cleanedTitle = humanizeSegment(
    options.title.replace(/^screens\//i, '')
  );
  const cleanedName = humanizeSegment(options.storyName);
  const extras = Object.entries(options.globals)
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([, value]) => humanizeSegment(value))
    .filter((value) => value.length > 0);
  const parts = [cleanedTitle, cleanedName, ...extras].filter(
    (part) => part.length > 0
  );
  return `${formFactor} for ${parts.join(', ')}`;
}

export function promptsForFormFactor(formFactor: FormFactor): {
  readonly positive: string;
  readonly negative: string;
} {
  const label = formFactorLabel(formFactor);
  return {
    positive: `${POSITIVE_PREFIX}${label}`,
    negative: `${NEGATIVE_PREFIX}${label}`,
  };
}

export function l2Normalize(vector: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vector.length; i++) {
    const value = vector[i] ?? 0;
    sumSq += value * value;
  }
  const norm = Math.sqrt(sumSq);
  const out = new Float32Array(vector.length);
  if (norm === 0) return out;
  const inv = 1 / norm;
  for (let i = 0; i < vector.length; i++) {
    out[i] = (vector[i] ?? 0) * inv;
  }
  return out;
}

export function averageAndNormalizeEmbeddings(
  embeddings: readonly Float32Array[]
): Float32Array {
  const first = embeddings[0];
  if (!first) throw new RangeError('Cannot average empty embedding list');
  assert.positiveInteger(
    embeddings.length,
    'embedding list length must be positive'
  );
  const dim = first.length;
  const avg = new Float32Array(dim);
  const invCount = 1 / embeddings.length;
  for (const emb of embeddings) {
    if (emb.length !== dim) {
      throw new RangeError('Inconsistent embedding dimensions');
    }
    for (let i = 0; i < dim; i++) {
      avg[i] = (avg[i] ?? 0) + (emb[i] ?? 0) * invCount;
    }
  }
  return l2Normalize(avg);
}

function dotProduct(left: Float32Array, right: Float32Array): number {
  if (left.length !== right.length) {
    throw new RangeError('Dot product vectors must share dimension');
  }
  let total = 0;
  for (let i = 0; i < left.length; i++) {
    total += (left[i] ?? 0) * (right[i] ?? 0);
  }
  return total;
}

export function scoreAgainstPrompts(
  imageEmbedding: Float32Array,
  positiveTextEmbedding: Float32Array,
  negativeTextEmbedding: Float32Array,
  logitScale = UICLIP_LOGIT_SCALE
): UiClipScoreResult {
  const rawScore =
    logitScale * dotProduct(imageEmbedding, positiveTextEmbedding);
  const poorScore =
    logitScale * dotProduct(imageEmbedding, negativeTextEmbedding);
  const margin = rawScore - poorScore;
  const score =
    margin >= 0
      ? 1 / (1 + Math.exp(-margin))
      : Math.exp(margin) / (1 + Math.exp(margin));
  return { score, rawScore, poorScore, margin };
}

export function partitionBalanced<
  T extends { readonly key: string; readonly width: number },
>(items: readonly T[], shardSpec: string): T[] {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(shardSpec);
  const current = Number(match?.[1]);
  const total = Number(match?.[2]);
  if (!Number.isSafeInteger(total) || current > total) {
    throw new RangeError(`Invalid shard specification ${shardSpec}`);
  }
  const ordered = [...items].sort((left, right) => {
    if (right.width !== left.width) return right.width - left.width;
    return compareCodeUnits(left.key, right.key);
  });
  const target = current - 1;
  return ordered.filter((_, index) => {
    assert.positiveInteger(total, 'shard total must be positive');
    return index % total === target;
  });
}

export function encodeFloat32Base64(values: Float32Array): string {
  const bytes = new Uint8Array(
    values.buffer,
    values.byteOffset,
    values.byteLength
  );
  return Buffer.from(bytes).toString('base64');
}

export function decodeFloat32Base64(encoded: string): Float32Array {
  const buf = Buffer.from(encoded, 'base64');
  const aligned = new Uint8Array(buf.byteLength);
  aligned.set(buf);
  return new Float32Array(aligned.buffer);
}
