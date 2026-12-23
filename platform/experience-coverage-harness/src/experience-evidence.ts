// @io-wall-ok filesystem
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type ScreenReport,
  screenReport,
} from '@platform/experience-harness/screen-report';
import type { Observation } from './experience-capture';
import {
  DOM_ELEMENT_BUDGET,
  fitsViewport,
  reachedFocus,
  resizeTarget,
} from './experience-probe';
import type { ScreenScenarioSpec } from './scoring';
import { decodePixels } from './screen-frame';

export function readHistory(directory: string) {
  const path = join(directory, 'report.json');
  if (!existsSync(path)) return;
  const report = screenReport.parse(JSON.parse(readFileSync(path, 'utf8')));
  if (new Set(report.rows.map((row) => row.key)).size !== report.rows.length)
    throw Error('Duplicate keys in previous report');
  return report;
}

export function history(previous: ScreenReport | undefined) {
  if (!previous) return [];
  const { revision, generatedAt, rows } = previous;
  const passed = rows.filter((r) => r.status === 'pass' && r.image).length;
  const failed = rows.filter((r) => r.status === 'fail').length;
  return [
    ...previous.history,
    {
      revision,
      generatedAt,
      passed,
      failed,
      unverified: rows.length - passed - failed,
    },
  ].slice(-30);
}

type Identity = Pick<Observation, 'storyId' | 'width' | 'height' | 'globals'>;
function sameState(a: Identity, b: Identity) {
  return (
    a.storyId === b.storyId &&
    a.width === b.width &&
    a.height === b.height &&
    JSON.stringify(a.globals) === JSON.stringify(b.globals)
  );
}
function substantiated(row: Observation) {
  return (
    row.image &&
    row.findings.every(
      (f) =>
        f.category === 'fixture-warning' && f.rule === 'empty-canvas-fixture'
    ) &&
    Number.isFinite(row.metrics['readyMs']) &&
    (row.metrics['readyMs'] ?? -1) >= 0 &&
    (row.metrics['changedPixels'] ?? 0) === 0 &&
    (row.metrics['ink'] ?? 0) > 0
  );
}
function keySequence(checks: number | undefined, presses: number) {
  return checks === 0
    ? presses === 3
    : checks === 2 && [2, 3, 4].includes(presses);
}

function keyboardEvidence(metrics: Observation['metrics']) {
  const checks = metrics['dialogChecks'];
  const presses = metrics['tabPresses'] ?? -1;
  const stops = metrics['focusedStops'] ?? -1;
  const candidates = metrics['keyboardCandidates'] ?? -1;
  return (
    Number.isSafeInteger(candidates) &&
    candidates >= 0 &&
    Number.isInteger(stops) &&
    stops >= 0 &&
    stops <= presses &&
    keySequence(checks, presses) &&
    reachedFocus(checks, candidates, stops)
  );
}

function probed({ metrics, width }: Observation) {
  const count = metrics['domElements'] ?? -1;
  return (
    Number.isSafeInteger(count) &&
    count >= 0 &&
    count <= DOM_ELEMENT_BUDGET &&
    keyboardEvidence(metrics) &&
    (metrics['textScale'] ?? 0) >= 1.99 &&
    metrics['resizeWidth'] === resizeTarget(width).width &&
    metrics['reducedMotionTargets'] === 0 &&
    ['textOverflowPx', 'resizeOverflowPx', 'restoredOverflowPx'].every((key) =>
      fitsViewport(metrics[key])
    )
  );
}

function verifyPass(row: Observation, interactive: boolean) {
  const surfaces = row.metrics['modalSurfaces'] ?? -1;
  if (!Number.isSafeInteger(surfaces) || surfaces < 0)
    throw Error('Missing overlay inventory for ' + row.key);
  if ((interactive || surfaces > 0) && !probed(row))
    throw Error('Missing interaction evidence for ' + row.key);
  if (!substantiated(row)) throw Error('Unsubstantiated pass for ' + row.key);
}

export function complete(
  expected: readonly ScreenScenarioSpec[],
  rows: readonly Observation[],
  interactive: ReadonlySet<string>
) {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  if (
    !expected.length ||
    rows.length !== byKey.size ||
    byKey.size !== expected.length
  )
    throw Error('Incomplete or duplicate screen evidence');
  for (const state of expected) {
    const row = byKey.get(state.key);
    if (!row || !sameState(row, state))
      throw Error('Missing or mismatched evidence for ' + state.key);
    if (row.status === 'pass') verifyPass(row, interactive.has(state.key));
  }
  return rows.every((row) => row.status === 'pass');
}

function verifiedImage(dir: string, hash: string) {
  const png = readFileSync(join(dir, 'images', hash + '.png'));
  if (Bun.SHA256.hash(png, 'hex') !== hash)
    throw Error('Invalid screenshot ' + hash);
  return png;
}

function referenceImage(
  actual: Observation,
  previous: Observation | undefined
) {
  if (
    !previous?.image ||
    previous.status !== 'pass' ||
    !sameState(actual, previous) ||
    !substantiated(previous)
  )
    throw Error('Missing or incompatible baseline for ' + actual.key);
  return previous.image;
}

export async function compareImages(
  out: string,
  actual: Observation,
  previous: Observation | undefined,
  baseline?: string
) {
  if (!actual.image) return;
  const png = verifiedImage(out, actual.image);
  if (!baseline) {
    const before = previous?.image;
    if (before && existsSync(join(out, 'images', before + '.png')))
      actual.previousImage = before;
    return;
  }
  const before = referenceImage(actual, previous);
  const reference = verifiedImage(baseline, before);
  if (actual.image === before) {
    actual.metrics['changedPixels'] = 0;
    return;
  }
  await Bun.write(join(out, 'images', before + '.png'), reference);
  actual.previousImage = before;
  const changed = await differentPixels(actual.key, png, reference);
  actual.metrics['changedPixels'] = changed;
  if (changed > 0) {
    actual.status = 'fail';
    actual.reason = 'Visual difference against pinned baseline';
    actual.findings.push({
      category: 'visual',
      rule: 'pixel-change',
      target: actual.key,
      detail: String(changed) + ' pixels differ by more than 16 per channel',
    });
  }
}

async function differentPixels(key: string, png: Buffer, reference: Buffer) {
  const [a, b] = await Promise.all([
    decodePixels(png),
    decodePixels(reference),
  ]);
  if (a.width !== b.width || a.height !== b.height)
    throw Error('Baseline dimensions differ for ' + key);
  let changed = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    for (let c = i; c < i + 3; c++) {
      if (Math.abs((a.data[c] ?? 0) - (b.data[c] ?? 0)) > 16) {
        changed++;
        break;
      }
    }
  }
  return changed;
}
