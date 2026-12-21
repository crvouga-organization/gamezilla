import {
  geometryViolations,
  obstructionViolations,
} from '@pkgs/a11y-shared-ts/geometry-audit';
import {
  evaluateRenderedContrast,
  evaluateSurfaceSeparation,
} from './contrast';
import { evaluateRuntimeHygiene } from './runtime-hygiene';
import type { ScreenCapture, ScreenStage1Result, Violation } from './types';
import {
  evaluateFixtureWarnings,
  evaluateTypographyViolations,
  measureNonBgInkRatio,
} from './typography-fixture';
import {
  evaluateUxStructure,
  UX_GATED_RULES,
  UX_RULE_BASIS,
} from './ux-structure';

function collectGeometryViolations(capture: ScreenCapture): Violation[] {
  if (!capture.geometrySnapshot) return [];
  const raw = [
    ...geometryViolations(capture.geometrySnapshot),
    ...obstructionViolations(
      capture.geometrySnapshot,
      capture.probePoints,
      capture.probeResults
    ),
  ];
  return raw.map((v) => ({
    category: 'layout',
    rule: v.rule,
    target: v.target,
    detail: v.detail,
  }));
}

function collectA11yViolations(capture: ScreenCapture): Violation[] {
  return capture.a11yFailures.map((failure) => ({
    category: 'a11y',
    rule: failure.rule,
    target: failure.target,
    detail: `${failure.title} (WCAG ${failure.wcag.join(', ')})`,
  }));
}

/** Rules every screen already meets. Only these fail a check; the rest rank screens for review. */
function collectStructureViolations(capture: ScreenCapture): Violation[] {
  if (!capture.title.startsWith('Screens/')) return [];
  return evaluateUxStructure(capture.structure)
    .filter((finding) => UX_GATED_RULES.has(finding.rule))
    .map((finding) => ({
      category: 'structure',
      rule: finding.rule,
      target: finding.target,
      detail: `${finding.detail} (${UX_RULE_BASIS[finding.rule]})`,
    }));
}

export function evaluateScreenStage1(
  capture: ScreenCapture
): ScreenStage1Result {
  const nonBgInkRatio = measureNonBgInkRatio(capture.pixels);
  const violations: Violation[] = [
    ...collectGeometryViolations(capture),
    ...collectA11yViolations(capture),
    ...evaluateRenderedContrast(capture.pixels, capture.textSamples),
    ...evaluateSurfaceSeparation(capture.pixels, capture.surfaceSamples),
    ...evaluateRuntimeHygiene(capture.runtimeSignals),
    ...evaluateTypographyViolations(
      capture.typographySamples,
      capture.keyValueRows
    ),
    ...collectStructureViolations(capture),
  ];
  const warnings = evaluateFixtureWarnings({
    title: capture.title,
    storyId: capture.storyId,
    nonBgInkRatio,
  });
  return {
    violations,
    warnings,
    nonBgInkRatio: Number(nonBgInkRatio.toFixed(4)),
  };
}
