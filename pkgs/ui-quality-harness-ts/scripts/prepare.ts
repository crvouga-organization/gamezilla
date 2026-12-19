// @io-wall-ok filesystem clock process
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
import {
  ensureUiClipModels,
  UICLIP_MODEL_ID,
  UICLIP_REVISION,
} from './model-store';

const TEXT_BATCH_SIZE = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCatalogEntry(raw: unknown): StoryCatalogEntry | null {
  if (!isRecord(raw) || raw['type'] !== 'story') return null;
  const { id, title, name, importPath, tags } = raw;
  if (
    typeof id !== 'string' ||
    typeof title !== 'string' ||
    typeof name !== 'string' ||
    typeof importPath !== 'string'
  ) {
    return null;
  }
  const tagList = Array.isArray(tags)
    ? tags.filter((item): item is string => typeof item === 'string')
    : [];
  return { id, type: 'story', title, name, importPath, tags: tagList };
}

function readStoryCatalog(indexPath: string): StoryCatalogEntry[] {
  const parsed: unknown = JSON.parse(readFileSync(indexPath, 'utf8'));
  if (!isRecord(parsed) || !isRecord(parsed['entries'])) {
    throw new Error(`Malformed Storybook index at ${indexPath}`);
  }
  const entries: StoryCatalogEntry[] = [];
  for (const raw of Object.values(parsed['entries'])) {
    const entry = parseCatalogEntry(raw);
    if (entry) entries.push(entry);
  }
  return entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
  // Shared controls and harness changes can affect every screen.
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
    for (const scenario of expandVisualScenarios(story)) {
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
  const stories = readStoryCatalog(resolve(options.storybookDir, 'index.json'));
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
    modelId: UICLIP_MODEL_ID,
    revision: UICLIP_REVISION,
    scope: options.scope,
    generatedAt: new Date().toISOString(),
    promptBank: collectPromptBank(encoded),
    defectBank: collectDefectBank(encoded),
    scenarios,
  };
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
  const scope: UiClipScope = values.scope === 'all' ? 'all' : 'screens';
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
