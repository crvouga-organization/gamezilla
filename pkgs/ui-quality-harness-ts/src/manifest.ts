import type {
  DefectEmbeddingBank,
  DefectFeedbackItem,
  HighlightedElement,
  PatchHotspot,
} from './feedback';
import type {
  BaselineSnapshot,
  LayoutViolation,
  ScreenScoreRecord,
  ScreenTimings,
  ShardOutput,
  ShardProfile,
} from './report';
import {
  decodeFloat32Base64,
  type FormFactor,
  type ScreenScenarioSpec,
  type UiClipScope,
} from './scoring';

export function formFactorForWidth(width: number): FormFactor {
  if (width <= 480) return 'mobile';
  if (width <= 900) return 'tablet';
  return 'desktop';
}

const VIEWPORT_PHONE = { width: 390, height: 844 } as const;
const VIEWPORT_TABLET = { width: 768, height: 1024 } as const;
const VIEWPORT_DESKTOP = { width: 1440, height: 900 } as const;
const MIN_DESKTOP_WIDTH = 1024;

const SPACE_STORY_VIEWPOINTS = [
  'host',
  'hostControl',
  'hostMirror',
  'hostOffline',
  'guest',
  'guestMirror',
  'guestHostOffline',
] as const;

export type ManifestScenario = ScreenScenarioSpec & {
  readonly posEmbedding?: string;
  readonly negEmbedding?: string;
};

export type ManifestPromptPair = {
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
  readonly modelId: string;
  readonly revision: string;
  readonly scope: UiClipScope;
  readonly generatedAt: string;
  readonly promptBank?: ManifestPromptBank;
  readonly defectBank: ManifestDefectBank;
  readonly scenarios: readonly ManifestScenario[];
};

export type VisualScenario = {
  readonly width: number;
  readonly height: number;
  readonly suffix: string;
  readonly globals: Readonly<Record<string, string>>;
};

type StoryGlobalsMatrix = Readonly<Record<string, readonly string[]>>;

const SPACE_GAMES = [
  'light-cycles',
  'chess',
  'hearts',
  'battleship',
  'word-tiles',
] as const;

const GLOBALS_MATRICES: Readonly<Record<string, StoryGlobalsMatrix>> = {
  'space-choosing--screen': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'space-setting-up--screen': {
    spaceGame: SPACE_GAMES,
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'space-in-game--screen': {
    spaceGame: SPACE_GAMES,
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'space-person-menu--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'screens-space-home--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'screens-space-device-control--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
  'screens-spaces-members-viewpoint--viewpoint': {
    spaceGame: ['light-cycles'],
    spaceViewpoint: SPACE_STORY_VIEWPOINTS,
  },
};

function expandGlobals(
  matrix: StoryGlobalsMatrix | undefined
): Readonly<Record<string, string>>[] {
  return Object.entries(matrix ?? {}).reduce<Record<string, string>[]>(
    (acc, [name, values]) =>
      acc.flatMap((combo) =>
        values.map((value) => ({ ...combo, [name]: value }))
      ),
    [{}]
  );
}

export function expandVisualScenarios(story: {
  readonly id: string;
  readonly title?: string;
  readonly tags?: readonly string[];
}): VisualScenario[] {
  const responsive =
    /^(templates|layouts|screens|space)-/.test(story.id) ||
    story.title?.startsWith('Screens/') === true ||
    story.title?.startsWith('Templates/') === true ||
    story.tags?.includes('viewport-responsive') === true;
  const widths: number[] = responsive
    ? [VIEWPORT_PHONE.width, VIEWPORT_DESKTOP.width]
    : [VIEWPORT_PHONE.width];
  if (story.id.startsWith('layouts-appframe'))
    widths.push(VIEWPORT_TABLET.width);
  const heights: Record<number, number> = {
    [VIEWPORT_PHONE.width]: VIEWPORT_PHONE.height,
    [VIEWPORT_TABLET.width]: VIEWPORT_TABLET.height,
    [VIEWPORT_DESKTOP.width]: VIEWPORT_DESKTOP.height,
  };
  const desktopOnly = story.tags?.includes('viewport-desktop') === true;
  const native = story.tags?.includes('viewport-native-height') === true;
  return widths
    .filter((width) => !desktopOnly || width >= MIN_DESKTOP_WIDTH)
    .flatMap((width) =>
      expandGlobals(GLOBALS_MATRICES[story.id]).map((globals) => ({
        width,
        globals,
      }))
    )
    .map(({ width, globals }) => ({
      width,
      height: native
        ? (heights[width] ?? VIEWPORT_PHONE.height)
        : VIEWPORT_PHONE.height,
      suffix: [
        width === VIEWPORT_PHONE.width ? '' : `-${String(width)}`,
        ...Object.values(globals).map((value) => `-${value}`),
      ].join(''),
      globals,
    }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') throw new TypeError(`Expected string ${key}`);
  return value;
}

function readNumberField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number') throw new TypeError(`Expected number ${key}`);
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
    out[k] = v;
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
  const width = readNumberField(value, 'width');
  const posEmbedding = value['posEmbedding'];
  const negEmbedding = value['negEmbedding'];
  return {
    key: readStringField(value, 'key'),
    storyId: readStringField(value, 'storyId'),
    title: readStringField(value, 'title'),
    storyName: readStringField(value, 'storyName'),
    width,
    height: readNumberField(value, 'height'),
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

function parseLayoutViolation(value: unknown): LayoutViolation {
  if (!isRecord(value)) throw new TypeError('Layout violation must be object');
  return {
    rule: readStringField(value, 'rule'),
    target: readStringField(value, 'target'),
    detail: readStringField(value, 'detail'),
  };
}

function parseFeedbackItem(value: unknown): DefectFeedbackItem {
  if (!isRecord(value)) throw new TypeError('Feedback item must be object');
  return {
    tag: readStringField(value, 'tag'),
    category: readStringField(value, 'category'),
    tip: readStringField(value, 'tip'),
    score: readNumberField(value, 'score'),
    delta: readNumberField(value, 'delta'),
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

function parseScoreRecord(value: unknown): ScreenScoreRecord {
  if (!isRecord(value)) throw new TypeError('Score record is not an object');
  const captureMs = readNumberField(value, 'captureMs');
  const thumbnail = value['thumbnail'];
  const rawScreenshot = value['rawScreenshot'];
  return {
    key: readStringField(value, 'key'),
    storyId: readStringField(value, 'storyId'),
    title: readStringField(value, 'title'),
    storyName: readStringField(value, 'storyName'),
    width: readNumberField(value, 'width'),
    height: readNumberField(value, 'height'),
    caption: readStringField(value, 'caption'),
    crops: readNumberField(value, 'crops'),
    score: readNumberField(value, 'score'),
    rawScore: readNumberField(value, 'rawScore'),
    poorScore: readNumberField(value, 'poorScore'),
    margin: readNumberField(value, 'margin'),
    captureMs,
    timings: parseTimings(value['timings'], captureMs),
    feedbackWords: Array.isArray(value['feedbackWords'])
      ? value['feedbackWords'].map(parseFeedbackItem)
      : [],
    highlightedElements: Array.isArray(value['highlightedElements'])
      ? value['highlightedElements'].map(parseHighlightedElement)
      : [],
    hotspots: Array.isArray(value['hotspots'])
      ? value['hotspots'].map(parseHotspot)
      : [],
    layoutViolations: Array.isArray(value['layoutViolations'])
      ? value['layoutViolations'].map(parseLayoutViolation)
      : [],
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

export function parseBaselineSnapshot(text: string): BaselineSnapshot | null {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !isRecord(parsed['scores'])) return null;
  const scores: Record<string, { score: number; rawScore: number }> = {};
  for (const [key, entry] of Object.entries(parsed['scores'])) {
    if (!isRecord(entry)) continue;
    const score = entry['score'];
    const rawScore = entry['rawScore'];
    if (typeof score === 'number' && typeof rawScore === 'number') {
      scores[key] = { score, rawScore };
    }
  }
  const sha = parsed['sha'];
  return {
    generatedAt: readStringField(parsed, 'generatedAt'),
    ...(typeof sha === 'string' ? { sha } : {}),
    modelId: readStringField(parsed, 'modelId'),
    revision: readStringField(parsed, 'revision'),
    scores,
  };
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
