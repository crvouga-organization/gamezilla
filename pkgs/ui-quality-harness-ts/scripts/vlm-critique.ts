// @io-wall-ok filesystem network
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  VlmCritique,
  VlmCritiqueIssue,
} from '@pkgs/ui-quality-shared-ts/types';
import type { RankedScreen } from '../src/report';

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

export function buildVlmRubricPrompt(screen: RankedScreen): string {
  const violationSummary =
    screen.violations.length > 0
      ? screen.violations
          .slice(0, 5)
          .map((v) => `${v.category}/${v.rule}: ${v.detail}`)
          .join('; ')
      : 'none';
  const tags = screen.feedbackWords
    .filter((f) => f.triggered)
    .map((f) => `${f.tag} (z=${(f.zScore ?? 0).toFixed(1)})`)
    .join(', ');
  return [
    `Review this UI screenshot for "${screen.title} — ${screen.storyName}" (${String(screen.width)}x${String(screen.height)}).`,
    `Deterministic violations already detected: ${violationSummary}.`,
    `Calibrated visual tags: ${tags || 'none'}.`,
    'Return strict JSON with keys: {"summary": string, "overallScore": 0-100, "issues": [{"severity": "critical"|"major"|"minor", "category": string, "element": string, "description": string, "suggestion": string}]}.',
    'Focus on genuine layout, hierarchy, contrast, clipping, spacing, and visual polish bugs. Do not invent issues if the screen looks clean.',
  ].join('\n');
}

function parseIssue(raw: unknown): VlmCritiqueIssue | null {
  if (!isRecord(raw)) return null;
  const sev = raw['severity'];
  const severity =
    sev === 'critical' || sev === 'major' || sev === 'minor' ? sev : 'minor';
  const description =
    typeof raw['description'] === 'string' ? raw['description'].trim() : '';
  if (!description) return null;
  return {
    severity,
    category:
      typeof raw['category'] === 'string' ? raw['category'].trim() : 'visual',
    element:
      typeof raw['element'] === 'string' ? raw['element'].trim() : 'screen',
    description,
    suggestion:
      typeof raw['suggestion'] === 'string' ? raw['suggestion'].trim() : '',
  };
}

export function parseVlmCritiqueResponse(
  rawText: string,
  model: string
): VlmCritique | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const summary =
    typeof parsed['summary'] === 'string' ? parsed['summary'].trim() : '';
  const scoreRaw = parsed['overallScore'];
  const overallScore =
    typeof scoreRaw === 'number' && Number.isFinite(scoreRaw)
      ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
      : 50;
  const issues = Array.isArray(parsed['issues'])
    ? parsed['issues']
        .map(parseIssue)
        .filter((item): item is VlmCritiqueIssue => item !== null)
        .slice(0, 6)
    : [];
  if (!summary && issues.length === 0) return null;
  return { model, summary, overallScore, issues };
}

async function requestScreenCritique(
  config: VlmCritiqueConfig,
  screen: RankedScreen,
  pngPath: string
): Promise<VlmCritique | null> {
  const imageB64 = readFileSync(pngPath).toString('base64');
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey ?? ''}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: buildVlmRubricPrompt(screen) },
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${imageB64}` },
            },
          ],
        },
      ],
    }),
  });
  if (!response.ok) return null;
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body['choices'])) return null;
  const first = body['choices'][0];
  if (!isRecord(first) || !isRecord(first['message'])) return null;
  const content = first['message']['content'];
  return typeof content === 'string'
    ? parseVlmCritiqueResponse(content, config.model)
    : null;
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
    const critique = await requestScreenCritique(config, screen, pngPath).catch(
      () => null
    );
    if (critique) critiques.set(screen.key, critique);
  }
  return { critiques };
}
