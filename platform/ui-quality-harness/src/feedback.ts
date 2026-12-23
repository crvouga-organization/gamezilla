import type {
  DecodedPromptBank,
  ManifestDefectBank,
  ManifestPromptBank,
} from '@platform/experience-coverage-harness/manifest';
import {
  decodeFloat32Base64,
  l2Normalize,
  UICLIP_LOGIT_SCALE,
} from '@platform/experience-coverage-harness/scoring';
import type { SlidingWindowPlan } from '@platform/ui-quality-shared/preprocess';
import type {
  DefectFeedbackItem,
  DomElementBox,
  HighlightedElement,
  PatchHotspot,
} from '@platform/ui-quality-shared/types';
import { CLIP_DIMS } from './transformer-ops';

export type {
  DefectFeedbackItem,
  DomElementBox,
  HighlightedElement,
  PatchHotspot,
};

export type DefectTagSpec = {
  readonly tag: string;
  readonly category: string;
  readonly tip: string;
};

export const UICLIP_DEFECT_TAGS: readonly DefectTagSpec[] = [
  {
    tag: 'bad text sizing',
    category: 'Typography',
    tip: 'Review font size hierarchy and legibility across headings and body text.',
  },
  {
    tag: 'bad text contrast',
    category: 'Contrast',
    tip: 'Increase foreground/background contrast for readable text.',
  },
  {
    tag: 'bad color choice',
    category: 'Color',
    tip: 'Harmonize surface and accent colors and reduce clashing tones.',
  },
  {
    tag: 'bad alignment',
    category: 'Alignment',
    tip: 'Align controls, labels, and containers to a consistent grid.',
  },
  {
    tag: 'poor spacing',
    category: 'Spacing',
    tip: 'Balance padding and gaps to group related elements cleanly.',
  },
  {
    tag: 'cluttered layout',
    category: 'Clutter',
    tip: 'Reduce competing elements and strengthen focal hierarchy.',
  },
  {
    tag: 'overlapping elements',
    category: 'Overlap',
    tip: 'Resolve overlapping text, icons, or container bounds.',
  },
  {
    tag: 'inconsistent typography',
    category: 'Typography',
    tip: 'Standardize font families, weights, and scale across the screen.',
  },
  {
    tag: 'poor visual hierarchy',
    category: 'Hierarchy',
    tip: 'Make the primary action and heading stand out over secondary content.',
  },
  {
    tag: 'unbalanced whitespace',
    category: 'Whitespace',
    tip: 'Avoid awkward empty voids or cramped container edges.',
  },
  {
    tag: 'low contrast controls',
    category: 'Affordance',
    tip: 'Make buttons and interactive targets clearly distinguishable.',
  },
  {
    tag: 'broken layout',
    category: 'Layout',
    tip: 'Fix broken flow, clipped bounds, or displaced regions.',
  },
];

export const UICLIP_GLOBAL_POOR_PROMPT = 'ui screenshot. poor design.';

export type DefectEmbeddingBank = {
  readonly globalPoor: Float32Array;
  readonly tags: ReadonlyMap<string, Float32Array>;
};

export function defectPromptFor(tag: string): string {
  return `ui screenshot. poor design. ${tag}.`;
}

function dot(left: Float32Array, right: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < left.length; i++) {
    sum += (left[i] ?? 0) * (right[i] ?? 0);
  }
  return sum;
}

export function evaluateDefectFeedback(
  imageEmbedding: Float32Array,
  bank: DefectEmbeddingBank,
  topLimit?: number
): DefectFeedbackItem[] {
  const basePoor = UICLIP_LOGIT_SCALE * dot(imageEmbedding, bank.globalPoor);
  const scored: DefectFeedbackItem[] = [];
  for (const spec of UICLIP_DEFECT_TAGS) {
    const emb = bank.tags.get(spec.tag);
    if (!emb) continue;
    const score = UICLIP_LOGIT_SCALE * dot(imageEmbedding, emb);
    const delta = score - basePoor;
    scored.push({
      tag: spec.tag,
      category: spec.category,
      tip: spec.tip,
      score,
      delta,
      triggered: delta > 0,
    });
  }
  scored.sort((left, right) => right.delta - left.delta);
  if (topLimit === undefined) return scored;
  const triggered = scored.filter((item) => item.triggered);
  const selected = triggered.length >= 3 ? triggered : scored.slice(0, 3);
  return selected.slice(0, topLimit);
}

function topTagForVector(
  patchEmb: Float32Array,
  bank: DefectEmbeddingBank
): string {
  let bestTag = UICLIP_DEFECT_TAGS[0]?.tag ?? 'poor spacing';
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [tag, emb] of bank.tags) {
    const score = dot(patchEmb, emb);
    if (score > bestScore) {
      bestScore = score;
      bestTag = tag;
    }
  }
  return bestTag;
}

export function computePatchHotspots(options: {
  readonly patchEmbeddings: readonly Float32Array[];
  readonly plan: SlidingWindowPlan;
  readonly origWidth: number;
  readonly origHeight: number;
  readonly posEmbedding: Float32Array;
  readonly negEmbedding: Float32Array;
  readonly bank: DefectEmbeddingBank;
}): PatchHotspot[] {
  const grid = CLIP_DIMS.imageSize / CLIP_DIMS.patchSize;
  const scaleX = options.origWidth / options.plan.resizedWidth;
  const scaleY = options.origHeight / options.plan.resizedHeight;
  const hotspots: PatchHotspot[] = [];
  options.plan.crops.forEach((crop, cropIndex) => {
    const flat = options.patchEmbeddings[cropIndex];
    if (!flat) return;
    for (let patchIdx = 0; patchIdx < CLIP_DIMS.patchCount; patchIdx++) {
      const start = patchIdx * CLIP_DIMS.projection;
      const emb = l2Normalize(
        flat.subarray(start, start + CLIP_DIMS.projection)
      );
      const heat =
        UICLIP_LOGIT_SCALE *
        (dot(emb, options.negEmbedding) - dot(emb, options.posEmbedding));
      const row = Math.floor(patchIdx / grid);
      const col = patchIdx % grid;
      hotspots.push({
        x: Math.round((crop.left + col * CLIP_DIMS.patchSize) * scaleX),
        y: Math.round((crop.top + row * CLIP_DIMS.patchSize) * scaleY),
        width: Math.max(1, Math.round(CLIP_DIMS.patchSize * scaleX)),
        height: Math.max(1, Math.round(CLIP_DIMS.patchSize * scaleY)),
        heat,
        topTag: topTagForVector(emb, options.bank),
      });
    }
  });
  return hotspots.sort((left, right) => right.heat - left.heat);
}

function intersectionArea(
  a: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  b: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  }
): number {
  const xOverlap = Math.max(
    0,
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  );
  const yOverlap = Math.max(
    0,
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  );
  return xOverlap * yOverlap;
}

export function highlightUiElements(
  elements: readonly DomElementBox[],
  hotspots: readonly PatchHotspot[],
  limit = 5
): HighlightedElement[] {
  const scored: HighlightedElement[] = [];
  for (const el of elements) {
    let areaSum = 0;
    let heatWeighted = 0;
    let peakHeat = Number.NEGATIVE_INFINITY;
    let topTag = hotspots[0]?.topTag ?? 'poor spacing';
    for (const patch of hotspots) {
      const overlap = intersectionArea(el, patch);
      if (overlap <= 0) continue;
      areaSum += overlap;
      heatWeighted += overlap * patch.heat;
      if (patch.heat > peakHeat) {
        peakHeat = patch.heat;
        topTag = patch.topTag;
      }
    }
    if (areaSum <= 0) continue;
    scored.push({
      ...el,
      heat: heatWeighted / areaSum,
      peakHeat,
      topTag,
    });
  }
  scored.sort((left, right) => right.heat - left.heat);
  return scored.slice(0, limit);
}

export function decodePromptBank(
  encoded: ManifestPromptBank | undefined
): DecodedPromptBank | null {
  if (!encoded) return null;
  return {
    mobile: {
      positive: decodeFloat32Base64(encoded.mobile.positive),
      negative: decodeFloat32Base64(encoded.mobile.negative),
    },
    tablet: {
      positive: decodeFloat32Base64(encoded.tablet.positive),
      negative: decodeFloat32Base64(encoded.tablet.negative),
    },
    desktop: {
      positive: decodeFloat32Base64(encoded.desktop.positive),
      negative: decodeFloat32Base64(encoded.desktop.negative),
    },
  };
}

export function decodeDefectBank(
  encoded: ManifestDefectBank
): DefectEmbeddingBank {
  const tags = new Map<string, Float32Array>();
  for (const [tag, b64] of Object.entries(encoded.tagEmbeddings)) {
    tags.set(tag, decodeFloat32Base64(b64));
  }
  return {
    globalPoor: decodeFloat32Base64(encoded.globalPoorEmbedding),
    tags,
  };
}
