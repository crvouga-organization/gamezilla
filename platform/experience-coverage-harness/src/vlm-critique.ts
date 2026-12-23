// @io-wall-ok filesystem environment
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { VlmCritique } from '@platform/ui-quality-shared/types';
import type { RankedScreen } from './report';
import {
  type ExperienceFinding,
  parseVlmCritiqueResponse,
  type ReviewFrame,
  requestReview,
  requestSettings,
  reviewPrompt,
  sameDefect,
  systemMessage,
} from './vlm-review';

export { parseVlmCritiqueResponse };

export type VlmCritiqueConfig = {
  readonly enabled: boolean;
  readonly apiKey?: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly topK: number;
  readonly screenshotsDir?: string;
};

export type VlmRunResult = {
  readonly skippedReason?: string;
  readonly critiques: ReadonlyMap<string, VlmCritique>;
};

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4.1-mini';

export function resolveVlmConfigFromEnv(options: {
  readonly enabled: boolean;
  readonly topK: number;
  readonly screenshotsDir?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
}): VlmCritiqueConfig {
  const { env } = options;
  const apiKey = env['UI_QUALITY_VLM_API_KEY'] ?? env['OPENAI_API_KEY'];
  return {
    enabled: options.enabled,
    ...(apiKey ? { apiKey } : {}),
    baseUrl: (env['UI_QUALITY_VLM_BASE_URL'] ?? DEFAULT_BASE_URL).replace(
      /\/+$/,
      ''
    ),
    model: env['UI_QUALITY_VLM_MODEL'] ?? DEFAULT_MODEL,
    topK: Math.max(0, options.topK),
    ...(options.screenshotsDir
      ? { screenshotsDir: options.screenshotsDir }
      : {}),
  };
}

export function selectVlmCandidates(
  screens: readonly RankedScreen[],
  topK: number
): RankedScreen[] {
  if (topK <= 0) return [];
  const eligible = screens.filter(
    (s) => s.warnings.length === 0 && typeof s.rawScreenshot === 'string'
  );
  const scored = [...eligible].sort((a, b) => {
    const aPriority =
      (a.violations.length > 0 ? 100 : 0) +
      ((a.delta ?? 0) <= -0.05 ? 50 : 0) +
      (1 - a.score) * 20;
    const bPriority =
      (b.violations.length > 0 ? 100 : 0) +
      ((b.delta ?? 0) <= -0.05 ? 50 : 0) +
      (1 - b.score) * 20;
    return bPriority - aPriority;
  });
  return scored.slice(0, topK);
}

function rankedFrame(screen: RankedScreen): ReviewFrame {
  return {
    ...screen,
    context: JSON.stringify({
      elements: screen.highlightedElements,
      visualHints: screen.feedbackWords.filter((tag) => tag.triggered),
    }),
  };
}

export function buildVlmRubricPrompt(screen: RankedScreen): string {
  return reviewPrompt(rankedFrame(screen), 'primary');
}

function createReviewCache() {
  let activeProvider: string | undefined;
  let reviews = new Map<string, VlmCritique>();
  return (apiKey: string | undefined) => {
    if (activeProvider !== apiKey) {
      activeProvider = apiKey;
      reviews = new Map();
    }
    return reviews;
  };
}

const providerReviews = createReviewCache();

function validateInput(
  config: VlmCritiqueConfig,
  frame: ReviewFrame,
  png: Buffer
) {
  if (!config.apiKey?.trim())
    throw new Error(
      'Set UI_QUALITY_VLM_API_KEY or OPENAI_API_KEY for critique'
    );
  if (
    !frame.key.trim() ||
    !frame.context.trim() ||
    !png.length ||
    !Number.isSafeInteger(frame.width) ||
    !Number.isSafeInteger(frame.height) ||
    frame.width <= 0 ||
    frame.height <= 0
  )
    throw new Error('Incomplete VLM review input');
}

async function reviewScreen(
  config: VlmCritiqueConfig,
  frame: ReviewFrame,
  png: Buffer
): Promise<VlmCritique> {
  validateInput(config, frame, png);
  const processReviews = providerReviews(config.apiKey);
  const primary = reviewPrompt(frame, 'primary');
  const independent = reviewPrompt(frame, 'independent');
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        config.baseUrl,
        config.model,
        systemMessage,
        requestSettings,
        primary,
        independent,
      ])
    )
    .update(png)
    .digest('hex');
  const cached = processReviews.get(key);
  if (cached) return cached;
  const image = `data:image/png;base64,${png.toString('base64')}`;
  const first = await requestReview(config, frame, image, primary);
  const second = first.issues.length
    ? await requestReview(config, frame, image, independent)
    : null;
  const remaining = second?.issues ?? [];
  const issues = first.issues.map((issue) => {
    const index = remaining.findIndex((other) => sameDefect(issue, other));
    const match = remaining[index];
    if (!match || match.severity !== issue.severity) {
      throw new Error(
        `Unconfirmed VLM finding for ${frame.key} (${issue.category}, ${issue.element})`
      );
    }
    remaining.splice(index, 1);
    return {
      ...issue,
      description: [
        issue.description,
        `Evidence for ${frame.key} at ${JSON.stringify(issue.rect)} — ${issue.evidence}`,
        `Independent review — ${match.evidence}`,
      ].join(' '),
    };
  });
  if (remaining.length)
    throw new Error(
      `Unconfirmed VLM findings for ${frame.key} in independent review`
    );
  const result = { ...first, issues };
  processReviews.set(key, result);
  return result;
}

export async function critiqueExperience(
  input: ReviewFrame & { readonly png: Buffer }
): Promise<ExperienceFinding[]> {
  const config = resolveVlmConfigFromEnv({
    enabled: true,
    topK: 1,
    env: process.env,
  });
  const review = await reviewScreen(config, input, input.png);
  return review.issues.map((issue) => ({
    category: 'critique',
    rule: issue.category,
    target: issue.element,
    detail: `[${issue.severity}] ${issue.description} Suggested fix — ${issue.suggestion}`,
  }));
}

export async function runSelectiveVlmCritique(
  screens: readonly RankedScreen[],
  config: VlmCritiqueConfig
): Promise<VlmRunResult> {
  const critiques = new Map<string, VlmCritique>();
  if (!config.enabled) {
    return { skippedReason: 'disabled (opt-in)', critiques };
  }
  if (!config.apiKey) {
    return {
      skippedReason:
        'unconfigured (set UI_QUALITY_VLM_API_KEY or OPENAI_API_KEY)',
      critiques,
    };
  }
  if (!config.screenshotsDir || !existsSync(config.screenshotsDir)) {
    return {
      skippedReason: 'no raw screenshots directory available',
      critiques,
    };
  }
  const candidates = selectVlmCandidates(screens, config.topK);
  for (const screen of candidates) {
    if (!screen.rawScreenshot) continue;
    const pngPath = join(config.screenshotsDir, screen.rawScreenshot);
    if (!existsSync(pngPath)) continue;
    const critique = await reviewScreen(
      config,
      rankedFrame(screen),
      readFileSync(pngPath)
    );
    critiques.set(screen.key, critique);
  }
  return { critiques };
}
