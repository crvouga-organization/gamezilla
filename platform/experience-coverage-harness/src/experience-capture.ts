// @io-wall-ok filesystem clock

import { join } from 'node:path';
import type { ScreenReport } from '@platform/experience-harness/screen-report';
import type { Browser } from '@playwright/test';
import {
  captureStoryFrame,
  closeWorkerPage,
  ensureFreshPage,
  launchPinnedBrowser,
  openWorkerPage,
  StoryFailure,
  startStaticStorybook,
  type WorkerPageHandle,
} from './browser-pool';
import { unverified } from './experience-plan';
import { probeExperience } from './experience-probe';
import { storyIframeUrl } from './manifest';
import { buildAuditTreeInitScript } from './page-audit';
import type { ScreenScenarioSpec } from './scoring';
import { decodePixels, runStage1ForFrame } from './screen-frame';
import { critiqueExperience } from './vlm-critique';

export type Observation = ScreenReport['rows'][number];
type Run = {
  directory: string;
  out: string;
  selected: readonly ScreenScenarioSpec[];
  interactive: ReadonlySet<string>;
  concurrency: number;
  critique: boolean;
  chrome?: string | undefined;
  report?: (message: string) => void;
};
type Pool = Run & {
  browser: Browser;
  script: string;
  baseUrl: string;
  next: () => ScreenScenarioSpec | undefined;
  record: (row: Observation) => void;
};

async function probe(
  run: Pool,
  state: ScreenScenarioSpec,
  handle: WorkerPageHandle,
  {
    png,
    metrics,
    findings,
  }: Pick<Observation, 'metrics' | 'findings'> & { png: Buffer }
) {
  if (run.critique) {
    const context = await handle.page
      .locator('body')
      .ariaSnapshot({ timeout: 5000 });
    findings.push(
      ...(await critiqueExperience({
        ...state,
        png,
        violations: findings,
        context,
      }))
    );
  }
  if (run.interactive.has(state.key) || metrics['modalSurfaces']) {
    const probe = await probeExperience(handle.page);
    findings.push(...probe.findings);
    Object.assign(metrics, probe.metrics);
  }
}

async function saveImage(out: string, png: Buffer) {
  const image = Bun.SHA256.hash(png, 'hex');
  await Bun.write(join(out, 'images', image + '.png'), png);
  return image;
}

async function measure(
  run: Pool,
  state: ScreenScenarioSpec,
  handle: WorkerPageHandle
) {
  const frame = await captureStoryFrame({
    ...state,
    handle,
    url: storyIframeUrl(run.baseUrl, state),
    now: () => performance.now(),
  });
  handle.handled++;
  const pixels = await decodePixels(frame.png);
  if (pixels.width !== state.width || pixels.height !== state.height)
    throw Error('Captured viewport mismatch');
  const image = await saveImage(run.out, frame.png);
  const stage = runStage1ForFrame(state, frame, { pixels });
  const findings: Observation['findings'] = [...stage.violations];
  if (!stage.nonBgInkRatio)
    findings.push({
      category: 'visual',
      rule: 'blank-frame',
      target: state.storyId,
      detail: 'No visible foreground pixels',
    });
  const metrics: Observation['metrics'] = {
    modalSurfaces: frame.domBundle.surfaceSamples.filter(
      (surface) => surface.kind === 'modal'
    ).length,
    navMs: frame.navMs,
    readyMs: frame.readyMs,
    domMs: frame.domMs,
    geometryMs: frame.geometryMs,
    screenshotMs: frame.screenshotMs,
    ink: stage.nonBgInkRatio,
  };
  await probe(run, state, handle, { png: frame.png, metrics, findings });
  const failed = findings.length > 0;
  for (const warning of stage.warnings)
    findings.push({
      ...warning,
      category: 'fixture-warning',
      target: state.storyId,
    });
  const row: Observation = {
    ...unverified(state),
    image,
    metrics,
    findings,
    status: failed ? 'fail' : 'pass',
    reason: failed ? 'Screen contract failed' : 'Screen contracts satisfied',
  };
  return row;
}

async function recordFailure(
  out: string,
  state: ScreenScenarioSpec,
  handle: WorkerPageHandle,
  error: unknown
) {
  const reason = Bun.stripANSI(String(error)).slice(0, 1200);
  const failed: Observation = {
    ...unverified(state),
    status: error instanceof StoryFailure ? 'fail' : 'infrastructure',
    reason,
  };
  if (error instanceof StoryFailure) {
    const png = await handle.page
      .screenshot({ timeout: 3000 })
      .catch(() => undefined);
    if (png) failed.image = await saveImage(out, png);
  }
  return failed;
}

async function worker(run: Pool) {
  let handle = await openWorkerPage(run.browser, run.script);
  try {
    for (let index = 0; index < run.selected.length; index++) {
      const state = run.next();
      if (!state) break;
      handle = await ensureFreshPage(run.browser, handle, run.script);
      try {
        run.record(await measure(run, state, handle));
      } catch (error) {
        run.record(await recordFailure(run.out, state, handle, error));
        handle = await ensureFreshPage(run.browser, handle, run.script, true);
      }
    }
  } finally {
    await closeWorkerPage(handle);
  }
}

export async function capture(run: Run) {
  const rows = new Map<string, Observation>();
  const script = await buildAuditTreeInitScript();
  const browser = await launchPinnedBrowser(run.chrome);
  const server = startStaticStorybook(run.directory);
  let index = 0;
  const pool: Pool = {
    ...run,
    browser,
    script,
    baseUrl: server.baseUrl,
    next: () => run.selected[index++],
    record: (row) => {
      if (row.status !== 'pass')
        run.report?.(
          row.key +
            ' ' +
            (row.findings[0]?.rule ?? row.reason.slice(0, 180)) +
            '\n'
        );
      rows.set(row.key, row);
      if (rows.size % 200 === 0)
        run.report?.(rows.size + '/' + run.selected.length + '\n');
    },
  };
  try {
    await Promise.all(
      Array.from(
        { length: Math.min(run.concurrency, run.selected.length) },
        () => worker(pool)
      )
    );
    return rows;
  } finally {
    server.stop();
    await browser.close();
  }
}
