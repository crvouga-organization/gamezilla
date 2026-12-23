import {
  expandVisualScenarios,
  formFactorForWidth,
} from '@pkgs/ui-quality-shared-ts/presets';
import type {
  DefectCalibrationEntry,
  DefectCalibrationMap,
  DefectFeedbackItem,
  FixtureWarning,
  HighlightedElement,
  PatchHotspot,
  Violation,
  ViolationCategory,
  VlmCritique,
} from '@pkgs/ui-quality-shared-ts/types';
import type {
  BaselineSnapshot,
  ScreenScoreRecord,
  ScreenTimings,
  ShardOutput,
  ShardProfile,
} from './report';
import type { FormFactor, ScreenScenarioSpec, UiClipScope } from './scoring';

export { expandVisualScenarios, formFactorForWidth };

export type ManifestScenario = ScreenScenarioSpec & {
  readonly posEmbedding?: string;
  readonly negEmbedding?: string;
};

type ManifestPromptPair = {
  readonly positive: string;
  readonly negative: string;
};

export type ManifestPromptBank = Readonly<
  Record<FormFactor, ManifestPromptPair>
>;

export type DecodedPromptBank = Readonly<
  Record<
    FormFactor,
    {
      readonly positive: Float32Array;
      readonly negative: Float32Array;
    }
  >
>;

export type ManifestDefectBank = {
  readonly globalPoorEmbedding: string;
  readonly tagEmbeddings: Readonly<Record<string, string>>;
};

export type UiQualityManifest = {
  readonly commit: string;
  readonly bundleDigest: string;
  readonly preparationId: string;
  readonly modelId: string;
  readonly revision: string;
  readonly scope: UiClipScope;
  readonly generatedAt: string;
  readonly promptBank?: ManifestPromptBank;
  readonly defectBank: ManifestDefectBank;
  readonly scenarios: readonly ManifestScenario[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') throw new TypeError(`Expected string ${key}`);
  return value;
}

function digestField(record: Record<string, unknown>, key: string) {
  const text = readStringField(record, key);
  const format = key === 'commit' ? /^[0-9a-f]{40}$/ : /^[0-9a-f]{64}$/;
  if (!format.test(text)) throw new TypeError('Invalid UI ' + key);
  return text;
}

function readNumberField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw new TypeError(`Expected number ${key}`);
  return value;
}

function normalizedScore(value: Record<string, unknown>) {
  const score = readNumberField(value, 'score');
  if (score < 0 || score > 1) throw new TypeError('Invalid normalized score');
  return score;
}

function positiveInteger(record: Record<string, unknown>, key: string): number {
  const value = readNumberField(record, key);
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new TypeError('Expected positive integer ' + key);
  return value;
}

function readStringMap(
  record: Record<string, unknown>,
  key: string
): Record<string, string> {
  const value = record[key];
  if (!isRecord(value)) throw new TypeError(`Expected object ${key}`);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== 'string')
      throw new TypeError(`Expected string ${key}.${k}`);
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function parseFormFactor(value: unknown, width: number): FormFactor {
  if (value === 'mobile' || value === 'tablet' || value === 'desktop') {
    return value;
  }
  return formFactorForWidth(width);
}

function parsePromptPair(value: unknown): ManifestPromptPair {
  if (!isRecord(value)) throw new TypeError('Prompt pair must be object');
  return {
    positive: readStringField(value, 'positive'),
    negative: readStringField(value, 'negative'),
  };
}

function parsePromptBank(value: unknown): ManifestPromptBank | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new TypeError('Prompt bank must be object');
  return {
    mobile: parsePromptPair(value['mobile']),
    tablet: parsePromptPair(value['tablet']),
    desktop: parsePromptPair(value['desktop']),
  };
}

function parseManifestScenario(value: unknown): ManifestScenario {
  if (!isRecord(value)) throw new TypeError('Manifest scenario is not object');
  const width = positiveInteger(value, 'width');
  const posEmbedding = value['posEmbedding'];
  const negEmbedding = value['negEmbedding'];
  return {
    key: readStringField(value, 'key'),
    storyId: readStringField(value, 'storyId'),
    title: readStringField(value, 'title'),
    storyName: readStringField(value, 'storyName'),
    width,
    height: positiveInteger(value, 'height'),
    formFactor: parseFormFactor(value['formFactor'], width),
    suffix: readStringField(value, 'suffix'),
    globals: readStringMap(value, 'globals'),
    caption: readStringField(value, 'caption'),
    ...(typeof posEmbedding === 'string' ? { posEmbedding } : {}),
    ...(typeof negEmbedding === 'string' ? { negEmbedding } : {}),
  };
}

export function parseUiQualityManifest(text: string): UiQualityManifest {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new TypeError('Manifest root is not an object');
  const scope = parsed['scope'];
  const scenarios = parsed['scenarios'];
  const defectBank = parsed['defectBank'];
  if (
    (scope !== 'screens' && scope !== 'all') ||
    !Array.isArray(scenarios) ||
    !isRecord(defectBank)
  ) {
    throw new TypeError('Malformed UI quality manifest header');
  }
  const promptBank = parsePromptBank(parsed['promptBank']);
  return {
    modelId: readStringField(parsed, 'modelId'),
    revision: readStringField(parsed, 'revision'),
    scope,
    generatedAt: readStringField(parsed, 'generatedAt'),
    commit: digestField(parsed, 'commit'),
    bundleDigest: digestField(parsed, 'bundleDigest'),
    preparationId: digestField(parsed, 'preparationId'),
    ...(promptBank ? { promptBank } : {}),
    defectBank: {
      globalPoorEmbedding: readStringField(defectBank, 'globalPoorEmbedding'),
      tagEmbeddings: readStringMap(defectBank, 'tagEmbeddings'),
    },
    scenarios: scenarios.map(parseManifestScenario),
  };
}

function optNum(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  return typeof value === 'number' ? value : 0;
}

function parseTimings(value: unknown, fallbackMs: number): ScreenTimings {
  const rec = isRecord(value) ? value : {};
  return {
    navMs: optNum(rec, 'navMs'),
    readyMs: optNum(rec, 'readyMs'),
    fontsMs: optNum(rec, 'fontsMs'),
    domMs: optNum(rec, 'domMs'),
    geometryMs: optNum(rec, 'geometryMs'),
    screenshotMs: isRecord(value) ? optNum(rec, 'screenshotMs') : fallbackMs,
    cropMs: optNum(rec, 'cropMs'),
    inferenceWaitMs: optNum(rec, 'inferenceWaitMs'),
    totalMs: isRecord(value) ? optNum(rec, 'totalMs') : fallbackMs,
  };
}

function parseViolationCategory(value: unknown): ViolationCategory {
  if (
    value === 'layout' ||
    value === 'a11y' ||
    value === 'contrast' ||
    value === 'runtime' ||
    value === 'typography'
  ) {
    return value;
  }
  throw new TypeError('Invalid UI quality violation category');
}

function parseViolation(value: unknown): Violation {
  if (!isRecord(value)) throw new TypeError('Violation must be object');
  return {
    category: parseViolationCategory(value['category']),
    rule: readStringField(value, 'rule'),
    target: readStringField(value, 'target'),
    detail: readStringField(value, 'detail'),
  };
}

function parseFixtureWarning(value: unknown): FixtureWarning {
  if (!isRecord(value)) throw new TypeError('Fixture warning must be object');
  return {
    rule: 'empty-canvas-fixture',
    detail: readStringField(value, 'detail'),
    nonBgInkRatio: optNum(value, 'nonBgInkRatio'),
  };
}

function parseFeedbackItem(value: unknown): DefectFeedbackItem {
  if (!isRecord(value)) throw new TypeError('Feedback item must be object');
  const zScore = value['zScore'];
  const corpusMedian = value['corpusMedian'];
  return {
    tag: readStringField(value, 'tag'),
    category: readStringField(value, 'category'),
    tip: readStringField(value, 'tip'),
    score: readNumberField(value, 'score'),
    delta: readNumberField(value, 'delta'),
    ...(typeof zScore === 'number' ? { zScore } : {}),
    ...(typeof corpusMedian === 'number' ? { corpusMedian } : {}),
    triggered: value['triggered'] === true,
  };
}

function parseHighlightedElement(value: unknown): HighlightedElement {
  if (!isRecord(value))
    throw new TypeError('Highlighted element must be object');
  return {
    label: readStringField(value, 'label'),
    component: readStringField(value, 'component'),
    role: readStringField(value, 'role'),
    x: readNumberField(value, 'x'),
    y: readNumberField(value, 'y'),
    width: readNumberField(value, 'width'),
    height: readNumberField(value, 'height'),
    heat: readNumberField(value, 'heat'),
    peakHeat: readNumberField(value, 'peakHeat'),
    topTag: readStringField(value, 'topTag'),
  };
}

function parseHotspot(value: unknown): PatchHotspot {
  if (!isRecord(value)) throw new TypeError('Hotspot must be object');
  return {
    x: readNumberField(value, 'x'),
    y: readNumberField(value, 'y'),
    width: readNumberField(value, 'width'),
    height: readNumberField(value, 'height'),
    heat: readNumberField(value, 'heat'),
    topTag: readStringField(value, 'topTag'),
  };
}

function parseCritiqueSeverity(
  value: unknown
): VlmCritique['issues'][number]['severity'] {
  if (value === 'critical' || value === 'major') return value;
  return 'minor';
}

function readTextOrDefault(value: unknown, fallback: string): string {
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
    ? String(value)
    : fallback;
}

function parseOptionalCritique(value: unknown): VlmCritique | undefined {
  if (!isRecord(value)) return undefined;
  const rawIssues = Array.isArray(value['issues']) ? value['issues'] : [];
  const issues = rawIssues.filter(isRecord).map((entry) => ({
    severity: parseCritiqueSeverity(entry['severity']),
    category: readTextOrDefault(entry['category'], 'visual'),
    element: readTextOrDefault(entry['element'], 'screen'),
    description: readTextOrDefault(entry['description'], ''),
    suggestion: readTextOrDefault(entry['suggestion'], ''),
  }));
  return {
    model: readStringField(value, 'model'),
    summary: readStringField(value, 'summary'),
    overallScore: readNumberField(value, 'overallScore'),
    issues,
  };
}

function parseArrayField<T>(value: unknown, parser: (item: unknown) => T): T[] {
  return Array.isArray(value) ? value.map(parser) : [];
}

function parseViolationsField(record: Record<string, unknown>): Violation[] {
  const source = record['violations'];
  if (!Array.isArray(source))
    throw new TypeError('Missing UI quality violations');
  return source.map(parseViolation);
}

function parseScoreRecord(value: unknown): ScreenScoreRecord {
  if (!isRecord(value)) throw new TypeError('Score record is not an object');
  const captureMs = readNumberField(value, 'captureMs');
  if (captureMs <= 0) throw new TypeError('Expected positive capture time');
  const thumbnail = value['thumbnail'];
  const rawScreenshot = value['rawScreenshot'];
  const critique = parseOptionalCritique(value['critique']);
  return {
    key: readStringField(value, 'key'),
    storyId: readStringField(value, 'storyId'),
    title: readStringField(value, 'title'),
    storyName: readStringField(value, 'storyName'),
    width: positiveInteger(value, 'width'),
    height: positiveInteger(value, 'height'),
    globals: readStringMap(value, 'globals'),
    caption: readStringField(value, 'caption'),
    crops: positiveInteger(value, 'crops'),
    score: normalizedScore(value),
    rawScore: readNumberField(value, 'rawScore'),
    poorScore: readNumberField(value, 'poorScore'),
    margin: readNumberField(value, 'margin'),
    nonBgInkRatio: optNum(value, 'nonBgInkRatio'),
    captureMs,
    timings: parseTimings(value['timings'], captureMs),
    feedbackWords: parseArrayField(value['feedbackWords'], parseFeedbackItem),
    highlightedElements: parseArrayField(
      value['highlightedElements'],
      parseHighlightedElement
    ),
    hotspots: parseArrayField(value['hotspots'], parseHotspot),
    violations: parseViolationsField(value),
    warnings: parseArrayField(value['warnings'], parseFixtureWarning),
    ...(critique ? { critique } : {}),
    ...(typeof thumbnail === 'string' ? { thumbnail } : {}),
    ...(typeof rawScreenshot === 'string' ? { rawScreenshot } : {}),
  };
}

function parseShardProfile(
  value: unknown,
  durationMs: number,
  inferenceMs: number
): ShardProfile {
  const rec = isRecord(value) ? value : {};
  const onnxComputeMs = isRecord(rec['phases'])
    ? optNum(rec['phases'], 'onnxComputeMs')
    : inferenceMs;
  return {
    modelLoadMs: optNum(rec, 'modelLoadMs'),
    browserLaunchMs: optNum(rec, 'browserLaunchMs'),
    serverStartMs: optNum(rec, 'serverStartMs'),
    workWallMs: optNum(rec, 'workWallMs') || durationMs,
    overlayMs: optNum(rec, 'overlayMs'),
    totalWallMs: optNum(rec, 'totalWallMs') || durationMs,
    workerCount: optNum(rec, 'workerCount') || 1,
    batchCount: optNum(rec, 'batchCount'),
    avgBatchSize: optNum(rec, 'avgBatchSize'),
    cropsPerSec: optNum(rec, 'cropsPerSec'),
    screensPerSec: optNum(rec, 'screensPerSec'),
    peakRssMb: optNum(rec, 'peakRssMb'),
    phases: { ...parseTimings(rec['phases'], 0), onnxComputeMs },
  };
}

export function parseShardOutput(text: string): ShardOutput {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new TypeError('Shard JSON is not an object');
  const results = parsed['results'];
  const errors = parsed['errors'];
  if (!Array.isArray(results) || !Array.isArray(errors)) {
    throw new TypeError('Shard JSON missing results or errors arrays');
  }
  const durationMs = readNumberField(parsed, 'durationMs');
  const inferenceMs = readNumberField(parsed, 'inferenceMs');
  return {
    shard: readStringField(parsed, 'shard'),
    commit: digestField(parsed, 'commit'),
    manifestDigest: digestField(parsed, 'manifestDigest'),
    assignedKeys: parseArrayField(parsed['assignedKeys'], (key) => {
      if (typeof key !== 'string') throw new TypeError('Invalid scenario key');
      return key;
    }),
    modelId: readStringField(parsed, 'modelId'),
    revision: readStringField(parsed, 'revision'),
    durationMs,
    inferenceMs,
    totalCrops: readNumberField(parsed, 'totalCrops'),
    profile: parseShardProfile(parsed['profile'], durationMs, inferenceMs),
    results: results.map(parseScoreRecord),
    errors: errors.map((entry) => {
      if (!isRecord(entry)) throw new TypeError('Shard error is not object');
      return {
        key: readStringField(entry, 'key'),
        message: readStringField(entry, 'message'),
      };
    }),
  };
}

function parseDefectCalibration(
  value: unknown
): DefectCalibrationMap | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new TypeError('Invalid defect calibration');
  const out: Record<string, DefectCalibrationEntry> = {};
  for (const [tag, entry] of Object.entries(value)) {
    if (!tag.trim() || tag === '__proto__' || !isRecord(entry))
      throw new TypeError('Invalid calibration entry');
    const median = readNumberField(entry, 'median');
    const scale = readNumberField(entry, 'scale');
    if (scale <= 0) throw new TypeError('Invalid calibration scale');
    out[tag] = { median, scale };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function parseBaselineSnapshot(text: string): BaselineSnapshot | null {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed['scores'])) return null;
  const scores: Record<string, { score: number; rawScore: number }> = {};
  for (const [key, entry] of Object.entries(parsed['scores'])) {
    if (!key.trim() || key === '__proto__' || !isRecord(entry))
      throw new TypeError('Invalid baseline entry');
    scores[key] = {
      score: normalizedScore(entry),
      rawScore: readNumberField(entry, 'rawScore'),
    };
  }
  if (!Object.keys(scores).length) throw new TypeError('Empty baseline');
  const sha = parsed['sha'];
  const defectCalibration = parseDefectCalibration(parsed['defectCalibration']);
  return {
    generatedAt: readStringField(parsed, 'generatedAt'),
    ...(typeof sha === 'string' ? { sha } : {}),
    modelId: readStringField(parsed, 'modelId'),
    revision: readStringField(parsed, 'revision'),
    ...(defectCalibration ? { defectCalibration } : {}),
    scores,
  };
}

export function storyIframeUrl(
  baseUrl: string,
  scenario: Pick<ManifestScenario, 'storyId' | 'globals'>
): string {
  const globals = Object.entries(scenario.globals)
    .map(([name, value]) => `${name}:${value}`)
    .join(';');
  const query = globals
    ? `id=${encodeURIComponent(scenario.storyId)}&viewMode=story&globals=${encodeURIComponent(globals)}`
    : `id=${encodeURIComponent(scenario.storyId)}&viewMode=story`;
  return `${baseUrl}/iframe.html?${query}`;
}
