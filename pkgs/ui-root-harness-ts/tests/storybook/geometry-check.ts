import {
  formatGeometryViolation,
  geometryViolations,
  obstructionViolations,
  probePoints,
} from '@pkgs/a11y-shared-ts/geometry-audit';
import {
  GEOMETRY_COLLECT_SCRIPT,
  geometryProbeScript,
} from '@pkgs/a11y-shared-ts/geometry-script';
import type { GeometrySnapshot } from '@pkgs/a11y-shared-ts/geometry-snapshot';
import type { Page } from '@playwright/test';
import { expect } from '../../storybook/browser-test';

export async function expectUsableGeometry(page: Page): Promise<void> {
  expect(
    await page.evaluate(templateConflicts),
    'Controls have independent targets and readable labels'
  ).toEqual([]);
  const snapshot = await page.evaluate<GeometrySnapshot>(
    GEOMETRY_COLLECT_SCRIPT
  );
  const points = probePoints(snapshot);
  const tops = await page.evaluate<string[]>(geometryProbeScript(points));
  const violations = [
    ...geometryViolations(snapshot),
    ...obstructionViolations(snapshot, points, tops),
  ];
  expect(
    violations.map(formatGeometryViolation),
    'Every control and line of text is reachable, uncovered and unclipped'
  ).toEqual([]);
}

export function templateConflicts() {
  const conflicts: string[] = [];
  const action =
    'button, a[href], input:not([type="hidden"]), select, textarea';
  for (const target of document.querySelectorAll<HTMLElement>(action)) {
    if (!target.getClientRects().length || target.closest('[inert]')) continue;
    if (target.parentElement?.closest('button, a[href]')) {
      conflicts.push('Nested control in ' + target.outerHTML.slice(0, 150));
    }
    if (!target.matches('button.btn')) continue;
    for (const label of target.querySelectorAll<HTMLElement>('p.text')) {
      if (label.clientWidth <= 1 || label.closest('[aria-hidden="true"]'))
        continue;
      if (
        label.scrollWidth > label.clientWidth + 1 ||
        label.getBoundingClientRect().height >
          target.getBoundingClientRect().height + 1
      )
        conflicts.push('Clipped button label ' + label.textContent);
    }
  }
  return conflicts;
}
