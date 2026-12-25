import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  calibrateDefectFeedback,
  resolveCorpusCalibration,
} from '@pkgs/ui-quality-shared-ts/calibration';
import {
  type AggregateProfile,
  aggregateProfiles,
  buildShardProfile,
  percentile,
  type ScreenTimings,
  type ShardProfile,
} from '@pkgs/ui-quality-shared-ts/profiling';
import type {
  DefectCalibrationMap,
  DefectFeedbackItem,
  FixtureWarning,
  HighlightedElement,
  PatchHotspot,
  Violation,
  ViolationCategory,
  VlmCritique,
} from '@pkgs/ui-quality-shared-ts/types';

export { buildShardProfile, type ScreenTimings, type ShardProfile };

const UICLIP_PASS_THRESHOLD = 0.5;

export type ScreenScoreRecord = {
  readonly key: string;
  readonly storyId: string;
  readonly globals: Readonly<Record<string, string>>;
  readonly title: string;
  readonly storyName: string;
  readonly width: number;
  readonly height: number;
  readonly caption: string;
  readonly crops: number;
  readonly score: number;
  readonly rawScore: number;
  readonly poorScore: number;
  readonly margin: number;
  readonly nonBgInkRatio: number;
  readonly captureMs: number;
  readonly timings: ScreenTimings;
  readonly feedbackWords: readonly DefectFeedbackItem[];
  readonly highlightedElements: readonly HighlightedElement[];
  readonly hotspots: readonly PatchHotspot[];
  readonly violations: readonly Violation[];
  readonly warnings: readonly FixtureWarning[];
  readonly critique?: VlmCritique;
  readonly thumbnail?: string;
  readonly rawScreenshot?: string;
};

export type ShardOutput = {
  readonly commit: string;
  readonly manifestDigest: string;
  readonly shard: string;
  readonly assignedKeys: readonly string[];
  readonly modelId: string;
  readonly revision: string;
  readonly durationMs: number;
  readonly inferenceMs: number;
  readonly totalCrops: number;
  readonly profile: ShardProfile;
  readonly results: readonly ScreenScoreRecord[];
  readonly errors: readonly {
    readonly key: string;
    readonly message: string;
  }[];
};

export type BaselineSnapshot = {
  readonly generatedAt: string;
  readonly sha?: string;
  readonly modelId: string;
  readonly revision: string;
  readonly defectCalibration?: DefectCalibrationMap;
  readonly scores: Readonly<
    Record<string, { readonly score: number; readonly rawScore: number }>
  >;
};

export type RankedScreen = ScreenScoreRecord & {
  readonly rank: number;
  readonly baselineScore?: number;
  readonly delta?: number;
  readonly rawDelta?: number;
};

type AreaStats = {
  readonly area: string;
  readonly count: number;
  readonly meanScore: number;
  readonly minScore: number;
};

type RecurringDefectStat = {
  readonly tag: string;
  readonly category: string;
  readonly tip: string;
  readonly triggeredCount: number;
  readonly meanDelta: number;
  readonly meanZScore: number;
};

type ViolationBreakdown = Readonly<Record<ViolationCategory, number>>;

export type UiQualitySummary = {
  readonly generatedAt: string;
  readonly modelId: string;
  readonly revision: string;
  readonly totalScreens: number;
  readonly passingScreens: number;
  readonly failingScoreScreens: number;
  readonly screensWithViolations: number;
  readonly totalViolations: number;
  readonly violationsByCategory: ViolationBreakdown;
  readonly screensWithFixtureWarnings: number;
  readonly totalFixtureWarnings: number;
  readonly errorCount: number;
  readonly totalCrops: number;
  readonly maxShardMs: number;
  readonly totalInferenceMs: number;
  readonly meanScore: number;
  readonly medianScore: number;
  readonly p10Score: number;
  readonly p90Score: number;
  readonly minScore: number;
  readonly maxScore: number;
  readonly hasBaseline: boolean;
  readonly regressionThreshold: number;
  readonly defectCalibration: DefectCalibrationMap;
  readonly regressions: readonly RankedScreen[];
  readonly improvements: readonly RankedScreen[];
  readonly lowest: readonly RankedScreen[];
  readonly violatedScreens: readonly RankedScreen[];
  readonly fixtureWarningScreens: readonly RankedScreen[];
  readonly areas: readonly AreaStats[];
  readonly recurringDefects: readonly RecurringDefectStat[];
  readonly profile: AggregateProfile;
  readonly results: readonly RankedScreen[];
  readonly errors: readonly {
    readonly key: string;
    readonly message: string;
  }[];
};

function groupAreas(ranked: readonly RankedScreen[]): AreaStats[] {
  const byArea = new Map<string, number[]>();
  for (const item of ranked) {
    const parts = item.title.split('/').filter((part) => part.length > 0);
    const area =
      parts.length >= 2 ? `${parts[0]}/${parts[1]}` : (parts[0] ?? 'Other');
    const list = byArea.get(area) ?? [];
    list.push(item.score);
    byArea.set(area, list);
  }
  return [...byArea.entries()]
    .map(([area, values]) => {
      assert.positiveInteger(
        values.length,
        'grouped area must contain at least one score'
      );
      return {
        area,
        count: values.length,
        meanScore: values.reduce((sum, v) => sum + v, 0) / values.length,
        minScore: Math.min(...values),
      };
    })
    .sort((left, right) => left.meanScore - right.meanScore);
}

function summarizeRecurringDefects(
  ranked: readonly RankedScreen[]
): RecurringDefectStat[] {
  const map = new Map<
    string,
    {
      category: string;
      tip: string;
      count: number;
      deltaSum: number;
      zSum: number;
    }
  >();
  for (const screen of ranked) {
    for (const item of screen.feedbackWords) {
      if (!item.triggered) continue;
      const prev = map.get(item.tag) ?? {
        category: item.category,
        tip: item.tip,
        count: 0,
        deltaSum: 0,
        zSum: 0,
      };
      prev.count += 1;
      prev.deltaSum += item.delta;
      prev.zSum += item.zScore ?? 0;
      map.set(item.tag, prev);
    }
  }
  return [...map.entries()]
    .map(([tag, stat]) => {
      assert.positiveInteger(
        stat.count,
        'recurring defect stat count must be positive'
      );
      return {
        tag,
        category: stat.category,
        tip: stat.tip,
        triggeredCount: stat.count,
        meanDelta: stat.deltaSum / stat.count,
        meanZScore: stat.zSum / stat.count,
      };
    })
    .sort((left, right) => right.triggeredCount - left.triggeredCount);
}

export function buildBaselineSnapshot(
  results: readonly ScreenScoreRecord[],
  meta: {
    readonly generatedAt: string;
    readonly sha?: string;
    readonly modelId: string;
    readonly revision: string;
    readonly defectCalibration?: DefectCalibrationMap;
  }
): BaselineSnapshot {
  const scores: Record<string, { score: number; rawScore: number }> = {};
  for (const item of results) {
    scores[item.key] = {
      score: Number(item.score.toFixed(6)),
      rawScore: Number(item.rawScore.toFixed(4)),
    };
  }
  return {
    generatedAt: meta.generatedAt,
    ...(meta.sha ? { sha: meta.sha } : {}),
    modelId: meta.modelId,
    revision: meta.revision,
    ...(meta.defectCalibration
      ? { defectCalibration: meta.defectCalibration }
      : {}),
    scores,
  };
}

function rankAndCalibrateScreens(
  shards: readonly ShardOutput[],
  baseline: BaselineSnapshot | undefined
): {
  readonly ranked: RankedScreen[];
  readonly calibration: DefectCalibrationMap;
} {
  const raw = shards.flatMap((shard) => shard.results);
  const calibration = resolveCorpusCalibration(
    raw,
    baseline?.defectCalibration
  );
  const ranked = [...raw]
    .sort((left, right) => left.score - right.score)
    .map((item, idx) => {
      const base = baseline?.scores[item.key];
      const feedbackWords = calibrateDefectFeedback(
        item.feedbackWords,
        calibration
      );
      return {
        ...item,
        feedbackWords,
        rank: idx + 1,
        ...(base
          ? {
              baselineScore: base.score,
              delta: item.score - base.score,
              rawDelta: item.rawScore - base.rawScore,
            }
          : {}),
      };
    });
  return { ranked, calibration };
}

function countQualityStats(ranked: readonly RankedScreen[]) {
  let passingScreens = 0;
  let failingScoreScreens = 0;
  let screensWithViolations = 0;
  let totalViolations = 0;
  let screensWithFixtureWarnings = 0;
  let totalFixtureWarnings = 0;
  const violationsByCategory: Record<ViolationCategory, number> = {
    layout: 0,
    a11y: 0,
    contrast: 0,
    runtime: 0,
    typography: 0,
    structure: 0,
  };
  for (const item of ranked) {
    const vCount = item.violations.length;
    totalViolations += vCount;
    if (vCount > 0) screensWithViolations += 1;
    for (const v of item.violations) {
      violationsByCategory[v.category] += 1;
    }
    const wCount = item.warnings.length;
    totalFixtureWarnings += wCount;
    if (wCount > 0) screensWithFixtureWarnings += 1;
    if (item.score < UICLIP_PASS_THRESHOLD) failingScoreScreens += 1;
    if (item.score >= UICLIP_PASS_THRESHOLD && vCount === 0) {
      passingScreens += 1;
    }
  }
  return {
    passingScreens,
    failingScoreScreens,
    screensWithViolations,
    totalViolations,
    violationsByCategory,
    screensWithFixtureWarnings,
    totalFixtureWarnings,
  };
}

export function summarizeShards(options: {
  readonly shards: readonly ShardOutput[];
  readonly baseline?: BaselineSnapshot;
  readonly regressionThreshold?: number;
  readonly lowestLimit?: number;
  readonly generatedAt: string;
}): UiQualitySummary {
  const threshold = options.regressionThreshold ?? 0.05;
  const lowestLimit = options.lowestLimit ?? 25;
  const errors = options.shards.flatMap((shard) => shard.errors);
  const { ranked, calibration } = rankAndCalibrateScreens(
    options.shards,
    options.baseline
  );
  const scores = ranked.map((item) => item.score);
  const meanScore =
    scores.length > 0
      ? scores.reduce((sum, value) => sum + value, 0) / scores.length
      : 0;
  const first = options.shards[0];
  return {
    generatedAt: options.generatedAt,
    modelId: first?.modelId ?? 'unknown',
    revision: first?.revision ?? 'unknown',
    totalScreens: ranked.length,
    ...countQualityStats(ranked),
    errorCount: errors.length,
    totalCrops: options.shards.reduce((sum, s) => sum + s.totalCrops, 0),
    maxShardMs: Math.max(0, ...options.shards.map((s) => s.durationMs)),
    totalInferenceMs: options.shards.reduce((sum, s) => sum + s.inferenceMs, 0),
    meanScore,
    medianScore: percentile(scores, 0.5),
    p10Score: percentile(scores, 0.1),
    p90Score: percentile(scores, 0.9),
    minScore: scores[0] ?? 0,
    maxScore: scores[scores.length - 1] ?? 0,
    hasBaseline: options.baseline !== undefined,
    regressionThreshold: threshold,
    defectCalibration: calibration,
    regressions: ranked
      .filter((item) => item.delta !== undefined && item.delta <= -threshold)
      .sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0)),
    improvements: ranked
      .filter((item) => item.delta !== undefined && item.delta >= threshold)
      .sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0)),
    lowest: ranked.slice(0, lowestLimit),
    violatedScreens: ranked
      .filter((item) => item.violations.length > 0)
      .sort((a, b) => b.violations.length - a.violations.length),
    fixtureWarningScreens: ranked.filter((item) => item.warnings.length > 0),
    areas: groupAreas(ranked),
    recurringDefects: summarizeRecurringDefects(ranked),
    profile: aggregateProfiles(options.shards, ranked),
    results: ranked,
    errors,
  };
}

function blocksAccessibility({ category, rule }: Violation): boolean {
  return (
    category === 'a11y' ||
    category === 'layout' ||
    rule === 'low-text-contrast' ||
    rule === 'runtime-page-error' ||
    rule === 'runtime-console-error' ||
    rule === 'runtime-console-warning'
  );
}

function collectAccessibilityErrors(
  results: readonly ScreenScoreRecord[],
  seen: Set<string>,
  errors: string[]
): void {
  for (const { key, violations } of results) {
    if (!key.trim() || seen.has(key))
      throw new Error('Invalid or duplicate accessibility scenario ' + key);
    seen.add(key);
    for (const { rule, target } of violations.filter(blocksAccessibility))
      errors.push([key, rule, target].join(' '));
  }
}

function requireAssignedScenarios(output: ShardOutput): void {
  const { assignedKeys, results, errors, shard } = output;
  const expected = new Set(assignedKeys);
  if (expected.size === 0 || expected.size !== assignedKeys.length)
    throw new Error('Empty or duplicate assignments in shard ' + shard);
  for (const { key } of [...results, ...errors]) {
    if (!expected.delete(key))
      throw new Error('Unknown or duplicate scenario ' + key);
  }
  if (expected.size > 0)
    throw new Error('Missing accessibility scenarios in shard ' + shard);
}

export function requireAccessibleStories(shards: readonly ShardOutput[]): void {
  const expected = new Set(
    shards.map((_, index) => `${index + 1}/${shards.length}`)
  );
  const seen = new Set<string>();
  const errors: string[] = [];
  const first = shards[0];
  if (!first) throw new Error('Missing accessibility results');
  for (const output of shards) {
    if (output.modelId !== first.modelId || output.revision !== first.revision)
      throw new Error('Mismatched UI model across accessibility shards');
    const { shard, results, errors: failed } = output;
    requireAssignedScenarios(output);
    if (!expected.delete(shard))
      throw new Error('Incomplete or duplicate accessibility shard ' + shard);
    for (const { key, message } of failed) errors.push(key + ' ' + message);
    collectAccessibilityErrors(results, seen, errors);
  }
  if (errors.length > 0)
    throw new Error(
      'Accessibility checks failed (' +
        String(errors.length) +
        ')\n' +
        errors.slice(0, 20).join('\n')
    );
}
