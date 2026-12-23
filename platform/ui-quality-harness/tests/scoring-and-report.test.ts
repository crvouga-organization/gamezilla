import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  expandVisualScenarios,
  formFactorForWidth,
  parseBaselineSnapshot,
  parseShardOutput,
} from '@platform/experience-coverage-harness/manifest';
import {
  buildBaselineSnapshot,
  requireAccessibleStories,
  summarizeShards,
} from '@platform/experience-coverage-harness/report';
import {
  averageAndNormalizeEmbeddings,
  decodeFloat32Base64,
  encodeFloat32Base64,
  l2Normalize,
  matchesScopeAndPattern,
  partitionBalanced,
  promptsForFormFactor,
  scoreAgainstPrompts,
  screenCaptionOf,
} from '@platform/experience-coverage-harness/scoring';
import {
  parseVlmCritiqueResponse,
  resolveVlmConfigFromEnv,
  runSelectiveVlmCritique,
  selectVlmCandidates,
} from '@platform/experience-coverage-harness/vlm-critique';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  computeSlidingWindows,
  extractClipChwCrop,
  rgbBytesToClipChw,
} from '@platform/ui-quality-shared/preprocess';
import { VIOLATION_CATEGORIES } from '@platform/ui-quality-shared/types';
import { scenarioInventory } from '../scripts/ci-size';
import { generateUiQualityReport } from '../scripts/report-cli';
import {
  computePatchHotspots,
  type DefectEmbeddingBank,
  evaluateDefectFeedback,
  highlightUiElements,
  UICLIP_DEFECT_TAGS,
} from '../src/feedback';
import { formatMarkdownReport, formatPrComment } from '../src/format-report';
import { CLIP_DIMS } from '../src/transformer-ops';
import { fixtureScore, fixtureShard } from './report-fixture';

function unitVec(hotIndex: number, dim = CLIP_DIMS.projection): Float32Array {
  const vec = new Float32Array(dim);
  vec[hotIndex] = 1;
  return vec;
}

describe('sliding window preprocessing', () => {
  test('matches BigLab preresize and sliding window coverage', () => {
    const phone = computeSlidingWindows(390, 844);
    expect(phone.resizedWidth).toBe(224);
    expect(phone.resizedHeight).toBe(484);
    expect(phone.crops).toHaveLength(3);
    expect(phone.crops[2]?.top).toBe(260);
    expect(computeSlidingWindows(1440, 900).crops).toHaveLength(2);
    expect(computeSlidingWindows(512, 512).crops).toHaveLength(1);
  });

  test('normalizes interleaved RGB bytes into CHW float32 tensor', () => {
    const rgb = Uint8Array.from([255, 0, 128, 0, 255, 0]);
    const chw = rgbBytesToClipChw(rgb, 2, 1);
    expect(chw).toHaveLength(6);
    expect(chw[0]).toBeCloseTo((1 - 0.48145466) / 0.26862954, 4);
    expect(chw[3]).toBeCloseTo((1 - 0.4578275) / 0.26130258, 4);
    const direct = extractClipChwCrop(rgb, 2, {
      left: 0,
      top: 0,
      width: 2,
      height: 1,
    });
    expect(Array.from(direct)).toEqual(Array.from(chw));
  });
});

describe('scoring, captions, and sharding', () => {
  test('selects all screen and template stories including non-screens IDs', () => {
    expect(
      matchesScopeAndPattern('screens-game-home--default', 'screens')
    ).toBe(true);
    expect(
      matchesScopeAndPattern(
        {
          id: 'profile-match-activity--recent-matches',
          title: 'Screens/Profile/Match activity',
        },
        'screens'
      )
    ).toBe(true);
    expect(
      matchesScopeAndPattern(
        {
          id: 'templates-form-editor--default',
          title: 'Templates/FormScreen',
        },
        'screens'
      )
    ).toBe(true);
    expect(matchesScopeAndPattern('primitives-button--states', 'screens')).toBe(
      false
    );
    expect(
      expandVisualScenarios({
        id: 'profile-match-activity--recent-matches',
        title: 'Screens/Profile/Match activity',
      }).map((s) => s.width)
    ).toEqual([390, 1440]);
  });

  test('builds form-factor prompts and descriptive metadata captions', () => {
    expect(promptsForFormFactor(formFactorForWidth(390)).positive).toBe(
      'ui screenshot. well-designed. mobile app screen'
    );
    expect(promptsForFormFactor(formFactorForWidth(768)).positive).toBe(
      'ui screenshot. well-designed. tablet web screen'
    );
    expect(promptsForFormFactor(formFactorForWidth(1440)).positive).toBe(
      'ui screenshot. well-designed. desktop web screen'
    );
    expect(
      screenCaptionOf({
        title: 'Screens/Game/Home',
        storyName: 'WithPuzzlesAndSettings',
        width: 390,
        globals: { spaceGame: 'chess', spaceViewpoint: 'host' },
      })
    ).toBe(
      'mobile app screen for game home, with puzzles and settings, chess, host'
    );
  });
});

describe('embedding scoring and sharding', () => {
  test('computes softmax score, base64 round-trip, and balanced shards', () => {
    const img = averageAndNormalizeEmbeddings([
      Float32Array.from([1, 0, 0]),
      Float32Array.from([1, 0, 0]),
    ]);
    const pos = l2Normalize(Float32Array.from([1, 0, 0]));
    const neg = l2Normalize(Float32Array.from([0, 1, 0]));
    expect(scoreAgainstPrompts(img, pos, neg, 10).score).toBeGreaterThan(0.999);
    expect(Array.from(decodeFloat32Base64(encodeFloat32Base64(img)))).toEqual(
      Array.from(img)
    );
    const items = Array.from({ length: 17 }, (_, i) => ({
      key: `screens-item-${String(i)}`,
      width: i % 2 === 0 ? 390 : 1440,
    }));
    const shards = [1, 2, 3].map((i) =>
      partitionBalanced(items, `${String(i)}/3`)
    );
    expect(shards.flat().length).toBe(17);
  });
});

describe('UIClip defect words and element highlighting', () => {
  test('ranks triggered defect tags and maps hot patches to UI elements', () => {
    const tags = new Map<string, Float32Array>();
    UICLIP_DEFECT_TAGS.forEach((spec, index) => {
      tags.set(spec.tag, unitVec(index + 2));
    });
    const bank: DefectEmbeddingBank = { globalPoor: unitVec(1), tags };
    const feedback = evaluateDefectFeedback(unitVec(3), bank);
    expect(feedback[0]?.tag).toBe(UICLIP_DEFECT_TAGS[1]?.tag);
    expect(feedback[0]?.triggered).toBe(true);

    const patches = new Float32Array(
      CLIP_DIMS.patchCount * CLIP_DIMS.projection
    );
    patches.set(unitVec(3), 0);
    const plan = computeSlidingWindows(224, 224);
    const hotspots = computePatchHotspots({
      patchEmbeddings: [patches],
      plan,
      origWidth: 224,
      origHeight: 224,
      posEmbedding: unitVec(0),
      negEmbedding: unitVec(3),
      bank,
    });
    const highlighted = highlightUiElements(
      [
        {
          label: 'Header',
          component: 'AppBar',
          role: 'banner',
          x: 0,
          y: 0,
          width: 40,
          height: 40,
        },
        {
          label: 'Footer',
          component: 'TabBar',
          role: 'navigation',
          x: 160,
          y: 160,
          width: 40,
          height: 40,
        },
      ],
      hotspots
    );
    expect(highlighted[0]?.component).toBe('AppBar');
    expect(highlighted[0]?.topTag).toBe(UICLIP_DEFECT_TAGS[1]?.tag);
  });
});

function reportFixture() {
  const good = fixtureScore({
    key: 'screens-home--default-1440',
    width: 1440,
    crops: 2,
    score: 0.88,
    rawScore: 28,
    poorScore: 26,
    margin: 2,
  });
  const bad = fixtureScore({
    score: 0.42,
    violations: [
      {
        category: 'layout',
        rule: 'controls-overlap',
        target: 'Play Now',
        detail: 'overlaps Banner',
      },
    ],
  });
  const shardA = parseShardOutput(
    JSON.stringify(fixtureShard('1/2', 12_000, good))
  );
  const shardB = parseShardOutput(
    JSON.stringify(fixtureShard('2/2', 14_000, bad))
  );
  const baseline = parseBaselineSnapshot(
    JSON.stringify(
      buildBaselineSnapshot(
        [
          { ...bad, score: 0.65 },
          { ...good, score: 0.87 },
        ],
        {
          generatedAt: '2026-12-15T00:00:00Z',
          modelId: 'biglab/uiclip',
          revision: '505d4731',
        }
      )
    )
  );
  const summary = summarizeShards({
    shards: [shardA, shardB],
    ...(baseline ? { baseline } : {}),
    generatedAt: '2026-12-16T00:00:00Z',
  });
  return { summary, bad, good };
}

describe('worst-to-best report and profiling', () => {
  test('retains linked thumbnails outside the lowest scores', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui-highlights-'));
    try {
      const { good, bad: flagged } = reportFixture();
      const bad = { ...flagged, violations: [] };
      const thumbnail = 'highlights/good.png';
      mkdirSync(join(dir, 'highlights'));
      writeFileSync(join(dir, thumbnail), 'preview');
      const first = fixtureShard('1/2', 12000, { ...good, thumbnail });
      const last = fixtureShard('2/2', 14000, bad);
      writeFileSync(join(dir, 'shard-1.json'), JSON.stringify(first));
      writeFileSync(join(dir, 'shard-2.json'), JSON.stringify(last));
      const outDir = join(dir, 'report');
      const report = generateUiQualityReport({
        shardsDir: dir,
        outDir,
        expectedInventory: scenarioInventory(first, [
          ...first.results,
          ...last.results,
        ]),
        lowestLimit: 1,
      });
      expect(report.lowest.map((item) => item.key)).toEqual([bad.key]);
      expect(readFileSync(join(outDir, thumbnail), 'utf8')).toBe('preview');
    } finally {
      removeTree(dir, { whenLocked: 'leave' });
    }
  });

  test('orders screens worst-to-best with feedback, highlights, and profiling', () => {
    const { summary, bad, good } = reportFixture();
    expect(summary.results.map((r) => r.key)).toEqual([bad.key, good.key]);
    expect(summary.passingScreens).toBe(1);
    expect(summary.screensWithViolations).toBe(1);
    expect(summary.violationsByCategory.layout).toBe(1);
    expect(formatMarkdownReport(summary)).toContain('controls-overlap');
    const comment = formatPrComment(summary);
    expect(comment).toContain('Worst 2 Screens');
    expect(comment).toContain("--pattern '^(screens-home--default)$'");
    expect(comment.indexOf('controls-overlap')).toBeLessThan(
      comment.indexOf('## Visual scores and fixture warnings')
    );
    const failed = formatPrComment({
      ...summary,
      errorCount: 1,
      errors: [
        { key: 'settings--volume', message: 'Expected 55%\nReceived 50%' },
      ],
    });
    expect(failed).toContain('settings--volume');
    expect(failed).toContain('Expected 55% Received 50%');
  });
});

describe('Stage 3 selective VLM critique', () => {
  test('skips cleanly when disabled or unconfigured and parses JSON responses', async () => {
    const disabled = await runSelectiveVlmCritique(
      [],
      resolveVlmConfigFromEnv({ enabled: false, topK: 5, env: {} })
    );
    expect(disabled.skippedReason).toContain('disabled');
    expect(disabled.critiques.size).toBe(0);

    const unconfigured = await runSelectiveVlmCritique(
      [],
      resolveVlmConfigFromEnv({ enabled: true, topK: 5, env: {} })
    );
    expect(unconfigured.skippedReason).toContain('unconfigured');

    const parsed = parseVlmCritiqueResponse(
      '```json\n{"summary":"Crisp dark UI","overallScore":84,"issues":[{"severity":"minor","category":"Spacing","element":"Header","description":"Tight padding","suggestion":"Increase padding"}]}\n```',
      'gpt-4.1-mini'
    );
    expect(parsed?.overallScore).toBe(84);
    expect(parsed?.issues).toHaveLength(1);

    const candidates = selectVlmCandidates(
      [
        {
          ...fixtureScore({
            key: 'bare',
            rawScreenshot: 'bare.png',
            warnings: [
              {
                rule: 'empty-canvas-fixture',
                detail: 'sparse',
                nonBgInkRatio: 0.02,
              },
            ],
          }),
          rank: 1,
        },
        {
          ...fixtureScore({
            key: 'violated',
            rawScreenshot: 'violated.png',
            violations: [
              {
                category: 'contrast',
                rule: 'low-text-contrast',
                target: 'p',
                detail: 'low',
              },
            ],
          }),
          rank: 2,
        },
      ],
      3
    );
    expect(candidates.map((c) => c.key)).toEqual(['violated']);
  });
});

test.each([
  ['a11y', 'dialog-name'],
  ['contrast', 'low-text-contrast'],
  ['layout', 'touch-target-too-small'],
  ['layout', 'modal-without-exit'],
  ['layout', 'control-obscured'],
  ['layout', 'page-scrolls-sideways'],
] as const)('a high visual score cannot override %s / %s', (category, rule) => {
  const issue = { category, rule, target: 'Board', detail: 'Not accessible' };
  const shard = fixtureShard(
    '1/1',
    1000,
    fixtureScore({ score: 0.99, violations: [issue] })
  );
  const parsed = parseShardOutput(JSON.stringify(shard));
  expect(() => requireAccessibleStories([parsed])).toThrow(rule);
});

test('a report reads every kind of violation a shard can record', () => {
  const violations = VIOLATION_CATEGORIES.map((category) => ({
    category,
    rule: `${category}-rule`,
    target: 'Board',
    detail: 'Recorded by a shard',
  }));
  const shard = fixtureShard('1/1', 1000, fixtureScore({ violations }));
  const parsed = parseShardOutput(JSON.stringify(shard));
  expect(parsed.results[0]?.violations).toEqual(violations);
  expect(() =>
    parseShardOutput(JSON.stringify(shard).replace('"a11y"', '"unknown"'))
  ).toThrow('violation category');
});

test('a report needs one complete audit per unique scenario and shard', () => {
  const primary = fixtureShard('1/2', 1000, fixtureScore());
  const secondary = fixtureShard(
    '2/2',
    1200,
    fixtureScore({ key: 'screens-game--default' })
  );
  expect(() => requireAccessibleStories([secondary, primary])).not.toThrow();
  for (const incomplete of [
    [],
    [primary],
    [primary, { ...secondary, assignedKeys: [] }],
    [primary, { ...secondary, assignedKeys: ['other-story'] }],
    [
      primary,
      { ...secondary, assignedKeys: [...secondary.assignedKeys, 'omitted'] },
    ],
    [primary, primary],
    [primary, { ...secondary, results: [] }],
    [primary, { ...secondary, results: primary.results }],
    [
      primary,
      {
        ...secondary,
        assignedKeys: [...secondary.assignedKeys, 'details'],
        errors: [{ key: 'details', message: 'Audit failed' }],
      },
    ],
  ])
    expect(() => requireAccessibleStories(incomplete)).toThrow();
  const raw = JSON.stringify(primary, (key, value: unknown) =>
    key === 'violations' ? undefined : value
  );
  expect(() => parseShardOutput(raw)).toThrow('Missing UI quality violations');
});
