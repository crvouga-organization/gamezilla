// @io-wall-ok filesystem process random
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { matchChangedStoryIds } from '@pkgs/ui-quality-shared-ts/presets';
import * as ort from 'onnxruntime-node';
import {
  defectPromptFor,
  UICLIP_DEFECT_TAGS,
  UICLIP_GLOBAL_POOR_PROMPT,
} from '../src/feedback';
import {
  expandVisualScenarios,
  formFactorForWidth,
  type ManifestPromptBank,
  type ManifestScenario,
  type UiQualityManifest,
} from '../src/manifest';
import {
  encodeFloat32Base64,
  type FormFactor,
  l2Normalize,
  matchesScopeAndPattern,
  promptsForFormFactor,
  type ScreenScenarioSpec,
  type StoryCatalogEntry,
  screenCaptionOf,
  type UiClipScope,
} from '../src/scoring';
import { createClipTokenizer } from '../src/tokenizer';
import { CLIP_DIMS } from '../src/transformer-ops';
import { identifyBundle, verifyCapture } from './ci-size';
import {
  ensureUiClipModels,
  UICLIP_MODEL_ID,
  UICLIP_REVISION,
} from './model-store';

const TEXT_BATCH_SIZE = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStory(raw: Record<string, unknown>, key: string): boolean {
  if (raw['type'] === 'docs') {
    const imports = raw['storiesImports'];
    if (
      Array.isArray(imports) &&
      imports.every(text) &&
      !('subtype' in raw) &&
      !('exportName' in raw)
    )
      return false;
  } else if (
    raw['type'] === 'story' &&
    raw['subtype'] === 'story' &&
    text(raw['exportName'])
  )
    return true;
  throw new TypeError('Unexpected Storybook entry for ' + key);
}

function entry(key: string, raw: unknown): StoryCatalogEntry | null {
  if (!isRecord(raw) || !text(key) || raw['id'] !== key)
    throw new TypeError('Invalid Storybook identity for ' + key);
  const { title, name, importPath, tags } = raw;
  if (
    !text(title) ||
    !text(name) ||
    !text(importPath) ||
    !Array.isArray(tags) ||
    !tags.every(text)
  )
    throw new TypeError('Invalid Storybook metadata for ' + key);
  if (!isStory(raw, key)) return null;
  return { id: key, type: 'story', title, name, importPath, tags };
}

export function storyCatalog(index: unknown): StoryCatalogEntry[] {
  if (!isRecord(index) || index['v'] !== 5 || !isRecord(index['entries']))
    throw new TypeError('Malformed or unsupported Storybook index');
  const stories: StoryCatalogEntry[] = [];
  for (const [key, raw] of Object.entries(index['entries'])) {
    const parsed = entry(key, raw);
    if (parsed) stories.push(parsed);
  }
  if (!stories.length) throw new Error('Empty Storybook catalog');
  return stories.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function storyScope(value: string): UiClipScope {
  if (value === 'all' || value === 'screens') return value;
  throw new TypeError('Unknown UI quality scope ' + value);
}

function readVocab(path: string): Record<string, number> {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(parsed)) {
    throw new TypeError('CLIP vocab.json is not an object');
  }
  const vocab: Record<string, number> = {};
  for (const [token, id] of Object.entries(parsed)) {
    if (typeof id === 'number') vocab[token] = id;
  }
  return vocab;
}

function collectScenarios(options: {
  readonly stories: readonly StoryCatalogEntry[];
  readonly scope: UiClipScope;
  readonly pattern?: RegExp;
  readonly changedFiles?: readonly string[];
  readonly limit?: number;
}): ScreenScenarioSpec[] {
  const eligible = options.stories.filter((story) =>
    matchesScopeAndPattern(story, options.scope, options.pattern)
  );
  const changedStoryIds =
    options.changedFiles &&
    options.changedFiles.length > 0 &&
    options.changedFiles.every(
      (file) =>
        file.endsWith('.stories.tsx') ||
        /^libs\/[^/]+-client-ts\/src\//.test(file)
    )
      ? matchChangedStoryIds(options.changedFiles, eligible)
      : null;
  const scenarios: ScreenScenarioSpec[] = [];
  for (const story of eligible) {
    if (changedStoryIds?.size && !changedStoryIds.has(story.id)) continue;
    const expanded = expandVisualScenarios(story);
    if (!expanded.length) throw new Error('No viewports for story ' + story.id);
    for (const scenario of expanded) {
      scenarios.push({
        key: `${story.id}${scenario.suffix}`,
        storyId: story.id,
        title: story.title,
        storyName: story.name,
        width: scenario.width,
        height: scenario.height,
        formFactor: formFactorForWidth(scenario.width),
        suffix: scenario.suffix,
        globals: scenario.globals,
        caption: screenCaptionOf({
          title: story.title,
          storyName: story.name,
          width: scenario.width,
          globals: scenario.globals,
        }),
      });
    }
  }
  return options.limit !== undefined
    ? scenarios.slice(0, options.limit)
    : scenarios;
}

async function encodePromptSlice(
  session: ort.InferenceSession,
  tokenizer: ReturnType<typeof createClipTokenizer>,
  slice: readonly string[],
  target: Map<string, string>
): Promise<void> {
  const { inputIds, seqLen } = tokenizer.encodeBatch(slice);
  const input = new ort.Tensor('int64', inputIds, [slice.length, seqLen]);
  const result = await session.run({ input_ids: input });
  const out = result['text_embeds'];
  if (!out || !(out.data instanceof Float32Array)) {
    throw new Error('ONNX text session returned missing text_embeds');
  }
  const flat = out.data;
  slice.forEach((prompt, index) => {
    const start = index * CLIP_DIMS.projection;
    const normalized = l2Normalize(
      flat.slice(start, start + CLIP_DIMS.projection)
    );
    target.set(prompt, encodeFloat32Base64(normalized));
  });
}

async function encodeAllPrompts(
  textOnnxPath: string,
  vocabPath: string,
  mergesPath: string,
  prompts: readonly string[]
): Promise<Map<string, string>> {
  const tokenizer = createClipTokenizer(
    readVocab(vocabPath),
    readFileSync(mergesPath, 'utf8')
  );
  const session = await ort.InferenceSession.create(textOnnxPath, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: Math.max(1, availableParallelism()),
    interOpNumThreads: 1,
  });
  const embeddings = new Map<string, string>();
  const batchCount = Math.ceil(prompts.length / TEXT_BATCH_SIZE);
  try {
    for (let batch = 0; batch < batchCount; batch++) {
      const start = batch * TEXT_BATCH_SIZE;
      const slice = prompts.slice(start, start + TEXT_BATCH_SIZE);
      await encodePromptSlice(session, tokenizer, slice, embeddings);
    }
  } finally {
    await session.release();
  }
  return embeddings;
}

const FORM_FACTORS: readonly FormFactor[] = ['mobile', 'tablet', 'desktop'];

function buildScoringPrompts(): readonly string[] {
  return FORM_FACTORS.flatMap((factor) => {
    const pair = promptsForFormFactor(factor);
    return [pair.positive, pair.negative];
  });
}

function collectPromptBank(
  encoded: ReadonlyMap<string, string>
): ManifestPromptBank {
  function pairFor(factor: FormFactor) {
    const pair = promptsForFormFactor(factor);
    const positive = encoded.get(pair.positive);
    const negative = encoded.get(pair.negative);
    if (!positive || !negative) {
      throw new Error(`Missing encoded scoring prompt for ${factor}`);
    }
    return { positive, negative };
  }
  return {
    mobile: pairFor('mobile'),
    tablet: pairFor('tablet'),
    desktop: pairFor('desktop'),
  };
}

function buildDefectPrompts(): readonly string[] {
  return [
    UICLIP_GLOBAL_POOR_PROMPT,
    ...UICLIP_DEFECT_TAGS.map((spec) => defectPromptFor(spec.tag)),
  ];
}

function collectDefectBank(encoded: ReadonlyMap<string, string>) {
  const globalPoorEmbedding = encoded.get(UICLIP_GLOBAL_POOR_PROMPT);
  if (!globalPoorEmbedding) {
    throw new Error('Missing encoded global poor prompt embedding');
  }
  const tagEmbeddings: Record<string, string> = {};
  for (const spec of UICLIP_DEFECT_TAGS) {
    const emb = encoded.get(defectPromptFor(spec.tag));
    if (!emb) throw new Error(`Missing encoded defect embedding: ${spec.tag}`);
    tagEmbeddings[spec.tag] = emb;
  }
  return { globalPoorEmbedding, tagEmbeddings };
}

export async function prepareManifest(options: {
  readonly storybookDir: string;
  readonly modelDir: string;
  readonly outPath: string;
  readonly scope: UiClipScope;
  readonly pattern?: RegExp;
  readonly changedFiles?: readonly string[];
  readonly limit?: number;
}): Promise<UiQualityManifest> {
  const bundle = identifyBundle(options.storybookDir);
  const index = readFileSync(
    resolve(options.storybookDir, 'index.json'),
    'utf8'
  );
  const stories = storyCatalog(JSON.parse(index));
  const specs = collectScenarios({
    stories,
    scope: options.scope,
    ...(options.pattern ? { pattern: options.pattern } : {}),
    ...(options.changedFiles ? { changedFiles: options.changedFiles } : {}),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  });
  if (specs.length === 0) {
    throw new Error(
      'No Storybook scenarios matched the requested UI quality scope and filters.'
    );
  }
  const models = await ensureUiClipModels(options.modelDir);
  const uniquePrompts = new Set<string>([
    ...buildScoringPrompts(),
    ...buildDefectPrompts(),
  ]);
  const encoded = await encodeAllPrompts(
    models.textOnnx,
    models.vocabJson,
    models.mergesTxt,
    [...uniquePrompts]
  );
  const scenarios: ManifestScenario[] = specs;
  const manifest: UiQualityManifest = {
    ...bundle,
    preparationId: randomBytes(32).toString('hex'),
    modelId: UICLIP_MODEL_ID,
    revision: UICLIP_REVISION,
    scope: options.scope,
    promptBank: collectPromptBank(encoded),
    defectBank: collectDefectBank(encoded),
    scenarios,
  };
  verifyCapture(manifest, options.storybookDir);
  mkdirSync(dirname(options.outPath), { recursive: true });
  writeFileSync(options.outPath, JSON.stringify(manifest));
  return manifest;
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dirname, '../../..');
  const { values } = parseArgs({
    options: {
      'storybook-dir': {
        type: 'string',
        default: resolve(repoRoot, 'pkgs/ui-root-harness-ts/.cache/storybook'),
      },
      'model-dir': {
        type: 'string',
        default: resolve(
          repoRoot,
          'pkgs/ui-quality-harness-ts/.cache/uiclip/models'
        ),
      },
      out: {
        type: 'string',
        default: resolve(
          repoRoot,
          'pkgs/ui-quality-harness-ts/.cache/uiclip/manifest.json'
        ),
      },
      scope: { type: 'string', default: 'screens' },
      pattern: { type: 'string' },
      'changed-list': { type: 'string' },
      limit: { type: 'string' },
    },
  });
  const scope = storyScope(values.scope);
  const limit = values.limit ? Number(values.limit) : undefined;
  const changedFiles = values['changed-list']
    ? readFileSync(values['changed-list'], 'utf8').split('\0').filter(Boolean)
    : [];
  const manifest = await prepareManifest({
    changedFiles,
    storybookDir: resolve(values['storybook-dir']),
    modelDir: resolve(values['model-dir']),
    outPath: resolve(values.out),
    scope,
    ...(values.pattern ? { pattern: new RegExp(values.pattern) } : {}),
    ...(limit !== undefined && Number.isFinite(limit) ? { limit } : {}),
  });
  process.stdout.write(
    `Prepared ${String(manifest.scenarios.length)} scenarios -> ${resolve(values.out)}\n`
  );
}
