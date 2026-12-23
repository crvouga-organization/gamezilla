// @io-wall-ok filesystem
import { resolve } from 'node:path';
import type { ActFailure } from '@platform/a11y-shared/act-rule';
import { probePoints } from '@platform/a11y-shared/geometry-audit';
import {
  GEOMETRY_COLLECT_SCRIPT,
  geometryProbeScript,
} from '@platform/a11y-shared/geometry-script';
import type { GeometrySnapshot } from '@platform/a11y-shared/geometry-snapshot';
import { parseActFailures } from '@platform/ui-quality-shared/browser-probes';
import type { UxStructure } from '@platform/ui-quality-shared/ux-structure';
import { errors, type Page } from '@playwright/test';

const STILL_LAYOUT_LIMIT_MS = 500;

export async function buildAuditTreeInitScript(): Promise<string> {
  const auditEntry = resolve(import.meta.dirname, 'browser-audit.ts');
  const probe = JSON.stringify(resolve(import.meta.dirname, 'ux-probe.ts'));
  const built = await Bun.build({
    entrypoints: [auditEntry],
    files: {
      [auditEntry]: `
        import { auditTree } from '@platform/a11y-shared/audit';
        import { collectUxStructure } from ${probe};
        Object.defineProperty(window, '__uiQualityAuditTree__', { value: auditTree });
        Object.defineProperty(window, '__uiQualityStructure__', { value: collectUxStructure });
      `,
    },
    target: 'browser',
    format: 'iife',
    minify: true,
  });
  const output = built.outputs[0];
  if (!built.success || !output) {
    throw new Error('Failed to bundle @platform/a11y-shared/audit');
  }
  return output.text();
}

export async function runAuditTreeInPage(
  page: Page
): Promise<readonly ActFailure[]> {
  const raw = await page.evaluate<unknown>(() => {
    const fn: unknown = Reflect.get(window, '__uiQualityAuditTree__');
    if (typeof fn !== 'function')
      throw new Error('The accessibility audit did not initialize');
    const modals = Array.from(
      document.body.querySelectorAll('[aria-modal="true"], dialog[open]')
    ).filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width >= 2 && r.height >= 2;
    });
    const target =
      modals.at(-1) ??
      document.getElementById('storybook-root') ??
      document.body;
    return Reflect.apply(fn, window, [target]);
  });
  return parseActFailures(raw);
}

export async function collectGeometryInPage(page: Page) {
  const snapshot = await page.evaluate<GeometrySnapshot>(
    GEOMETRY_COLLECT_SCRIPT
  );
  const points = probePoints(snapshot);
  const results =
    points.length > 0
      ? await page.evaluate<string[]>(geometryProbeScript(points))
      : [];
  return { snapshot, points, results };
}

export function runStructureInPage(
  page: Page,
  viewport: UxStructure['viewport']
): Promise<UxStructure> {
  return page.evaluate((size) => {
    const collect: unknown = Reflect.get(window, '__uiQualityStructure__');
    if (typeof collect !== 'function')
      throw new Error('This page was opened without the audit script');
    return collect(size);
  }, viewport);
}

type LayoutWatch = { last: string; still: number };

function layoutIsStillInPage(watch: LayoutWatch): boolean {
  const layout = Array.from(document.body.querySelectorAll('*'), (element) =>
    element instanceof HTMLElement
      ? `${element.offsetTop},${element.offsetLeft},${element.offsetWidth},${element.offsetHeight}`
      : ''
  ).join(' ');
  watch.still = layout === watch.last ? watch.still + 1 : 0;
  watch.last = layout;
  return watch.still >= 2;
}

export async function waitForStillLayout(page: Page): Promise<boolean> {
  const watch = await page.evaluateHandle<LayoutWatch>(() => ({
    last: '',
    still: 0,
  }));
  try {
    const still = await page.waitForFunction(layoutIsStillInPage, watch, {
      polling: 'raf',
      timeout: STILL_LAYOUT_LIMIT_MS,
    });
    await still.dispose();
    return true;
  } catch (error) {
    if (error instanceof errors.TimeoutError) return false;
    throw error;
  } finally {
    await watch.dispose();
  }
}
