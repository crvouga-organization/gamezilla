import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  DefectCalibrationEntry,
  DefectCalibrationMap,
  DefectFeedbackItem,
} from './types';

export const DEFAULT_Z_TRIGGER_THRESHOLD = 1.5;
const MIN_SCALE_FLOOR = 0.15;
const MAD_TO_SIGMA = 1.4826;
const MIN_CORPUS_FOR_SELF_CALIBRATION = 10;

function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function stdDevOf(values: readonly number[], center: number): number {
  if (values.length < 2) return 0;
  assert.positiveInteger(
    values.length,
    'standard deviation requires a positive sample count'
  );
  let sumSq = 0;
  for (const value of values) {
    const diff = value - center;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / values.length);
}

function calibrationEntryFor(
  values: readonly number[]
): DefectCalibrationEntry {
  const median = medianOf(values);
  const absDevs = values.map((v) => Math.abs(v - median));
  const madSigma = MAD_TO_SIGMA * medianOf(absDevs);
  const scale = Math.max(
    MIN_SCALE_FLOOR,
    madSigma > 0.001 ? madSigma : stdDevOf(values, median)
  );
  return {
    median: Number(median.toFixed(4)),
    scale: Number(scale.toFixed(4)),
  };
}

export function buildDefectCalibration(
  screens: readonly { readonly feedbackWords: readonly DefectFeedbackItem[] }[]
): DefectCalibrationMap {
  const byTag = new Map<string, number[]>();
  for (const screen of screens) {
    for (const item of screen.feedbackWords) {
      const list = byTag.get(item.tag) ?? [];
      list.push(item.delta);
      byTag.set(item.tag, list);
    }
  }
  const result: Record<string, DefectCalibrationEntry> = {};
  for (const [tag, deltas] of byTag.entries()) {
    if (deltas.length === 0) continue;
    result[tag] = calibrationEntryFor(deltas);
  }
  return result;
}

export function calibrateDefectFeedback(
  items: readonly DefectFeedbackItem[],
  calibration: DefectCalibrationMap,
  options?: { readonly zThreshold?: number; readonly topLimit?: number }
): DefectFeedbackItem[] {
  const zThreshold = options?.zThreshold ?? DEFAULT_Z_TRIGGER_THRESHOLD;
  const topLimit = options?.topLimit ?? 5;
  const calibrated = items.map((item): DefectFeedbackItem => {
    const entry = calibration[item.tag];
    if (!entry) {
      return {
        ...item,
        zScore: 0,
        corpusMedian: item.delta,
        triggered: false,
      };
    }
    const scale = Math.max(MIN_SCALE_FLOOR, entry.scale);
    assert.positive(scale, 'defect calibration scale must be positive');
    const zScore = (item.delta - entry.median) / scale;
    return {
      ...item,
      zScore: Number(zScore.toFixed(3)),
      corpusMedian: entry.median,
      triggered: zScore >= zThreshold,
    };
  });
  calibrated.sort((left, right) => (right.zScore ?? 0) - (left.zScore ?? 0));
  const triggered = calibrated.filter((item) => item.triggered);
  const selected = triggered.length > 0 ? triggered : calibrated.slice(0, 3);
  return selected.slice(0, topLimit);
}

export function resolveCorpusCalibration(
  screens: readonly { readonly feedbackWords: readonly DefectFeedbackItem[] }[],
  referenceCalibration?: DefectCalibrationMap
): DefectCalibrationMap {
  if (screens.length >= MIN_CORPUS_FOR_SELF_CALIBRATION) {
    return buildDefectCalibration(screens);
  }
  if (referenceCalibration && Object.keys(referenceCalibration).length > 0) {
    return referenceCalibration;
  }
  return buildDefectCalibration(screens);
}
