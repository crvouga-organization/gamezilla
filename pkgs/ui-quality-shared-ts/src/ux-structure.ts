import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { PixelBox } from './types';

export type UxControl = {
  readonly target: string;
  readonly name: string;
  readonly rect: PixelBox;
  readonly primary: boolean;
  readonly destructive: boolean;
  readonly disabled: boolean;
  readonly explained: boolean;
  readonly repeated: boolean;
  readonly board: boolean;
  readonly bleeds: boolean;
  readonly chrome: boolean;
  readonly truncated: boolean;
  readonly iconOnly: boolean;
  readonly inline: boolean;
};

export type UxText = {
  readonly target: string;
  readonly text: string;
  readonly rect: PixelBox;
  readonly fontSize: number;
  readonly weight: number;
  readonly charactersPerLine: number;
  readonly lines: number;
};

export type UxState = {
  readonly target: string;
  readonly kind: 'empty' | 'error';
  readonly actions: number;
};

export type UxStructure = {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly dialog: boolean;
  readonly screen: boolean;
  readonly named: boolean;
  readonly headings: readonly {
    readonly level: number;
    readonly text: string;
    readonly truncated: boolean;
  }[];
  readonly controls: readonly UxControl[];
  readonly texts: readonly UxText[];
  readonly states: readonly UxState[];
  readonly edges: readonly { readonly target: string; readonly left: number }[];
  readonly nestedCards: readonly string[];
};

export type UxRule =
  | 'competing-primary-actions'
  | 'screen-without-title'
  | 'heading-level-skipped'
  | 'title-truncated'
  | 'action-label-truncated'
  | 'state-without-next-step'
  | 'disabled-without-reason'
  | 'primary-action-below-fold'
  | 'duplicate-action'
  | 'choice-overload'
  | 'line-too-long'
  | 'too-many-type-styles'
  | 'near-miss-alignment'
  | 'nested-cards'
  | 'small-touch-target'
  | 'control-at-screen-edge';

export type UxFinding = {
  readonly rule: UxRule;
  readonly target: string;
  readonly detail: string;
  readonly weight: number;
};

export const UX_RULE_BASIS: Readonly<Record<UxRule, string>> = {
  'competing-primary-actions':
    'Material 3 Buttons and Apple HIG Buttons: one prominent action per view',
  'screen-without-title':
    'WCAG 2.4.2 and 2.4.6: pages and headings have titles',
  'heading-level-skipped': 'WCAG 1.3.1 and G141: headings follow their order',
  'title-truncated': 'Nielsen 1: the current place stays visible',
  'action-label-truncated': 'Nielsen 6: an action is recognizable by its label',
  'state-without-next-step':
    'Nielsen 9 and Material empty states: offer a way forward',
  'disabled-without-reason':
    'Nielsen 1 and GOV.UK Buttons: say why an action is unavailable',
  'primary-action-below-fold':
    'Apple HIG Layout: essential controls are visible on arrival',
  'duplicate-action': 'Nielsen 4: one name stands for one action',
  'choice-overload': "Hick's law: decision time grows with visible choices",
  'line-too-long': 'WCAG 1.4.8: at most 80 characters in a line',
  'too-many-type-styles': 'Material 3 Typography: a small set of type roles',
  'near-miss-alignment': 'Gestalt continuity: edges align or clearly differ',
  'nested-cards': 'Material 3 Cards: a card does not contain another card',
  'small-touch-target': 'WCAG 2.5.5: touch targets are at least 44 by 44',
  'control-at-screen-edge':
    'Apple HIG Layout and Material 3 Layout: controls keep the side margin',
};

export const UX_GATED_RULES: ReadonlySet<UxRule> = new Set<UxRule>([
  'competing-primary-actions',
  'heading-level-skipped',
  'near-miss-alignment',
  'screen-without-title',
]);

const TOUCH_WIDTH = 480;
const TOUCH_EDGE = 44;
const TOUCH_TOLERANCE = 0.5;
const EDGE_MARGIN = 4;
const MAX_LINE_CHARACTERS = 90;
const MAX_TYPE_STYLES = 8;
const MAX_CHOICES = 12;
const MAX_OWN_LABEL = 32;
const NEAR_MISS_MIN = 1.5;
const NEAR_MISS_MAX = 6;

function within(rect: PixelBox, height: number): boolean {
  return rect.y < height && rect.y + rect.height > 0;
}

function actionFindings(page: UxStructure): UxFinding[] {
  const out: UxFinding[] = [];
  const primary = page.controls.filter(
    (control) => control.primary && !control.repeated && !control.board
  );
  const visible = primary.filter((control) =>
    within(control.rect, page.viewport.height)
  );
  if (visible.length > 1)
    out.push({
      rule: 'competing-primary-actions',
      target: visible[0]?.target ?? '',
      detail: visible.map((control) => `"${control.name}"`).join(' and '),
      weight: 8,
    });
  const [first] = primary;
  if (first && visible.length === 0)
    out.push({
      rule: 'primary-action-below-fold',
      target: first.target,
      detail: `"${first.name}" starts at ${Math.round(first.rect.y)}px of a ${page.viewport.height}px screen`,
      weight: 4,
    });
  return [...out, ...labelFindings(page), ...reasonFindings(page)];
}

function labelFindings(page: UxStructure): UxFinding[] {
  return page.controls
    .filter(
      (control) => control.truncated && control.name.length <= MAX_OWN_LABEL
    )
    .map((control) => ({
      rule: 'action-label-truncated',
      target: control.target,
      detail: `"${control.name}" is cut short`,
      weight: 6,
    }));
}

function reasonFindings(page: UxStructure): UxFinding[] {
  return page.controls
    .filter(
      (control) => control.primary && control.disabled && !control.explained
    )
    .map((control) => ({
      rule: 'disabled-without-reason',
      target: control.target,
      detail: `"${control.name}" is unavailable without a reason beside it`,
      weight: 3,
    }));
}

function choiceFindings(page: UxStructure): UxFinding[] {
  const out: UxFinding[] = [];
  const own = page.controls.filter(
    (control) => !control.board && !control.repeated
  );
  const seen = new Map<string, number>();
  for (const control of own) {
    if (control.disabled || control.chrome || control.name === 'Close')
      continue;
    if (control.name === '') continue;
    seen.set(control.name, (seen.get(control.name) ?? 0) + 1);
  }
  for (const [name, count] of seen)
    if (count > 1)
      out.push({
        rule: 'duplicate-action',
        target: name,
        detail: `${count} controls are named "${name}"`,
        weight: 3,
      });
  const visible = own.filter((control) =>
    within(control.rect, page.viewport.height)
  );
  if (visible.length > MAX_CHOICES)
    out.push({
      rule: 'choice-overload',
      target: 'screen',
      detail: `${visible.length} separate choices are visible at once`,
      weight: 2,
    });
  return out;
}

function titleFindings(page: UxStructure): UxFinding[] {
  const [first] = page.headings;
  if (first?.truncated)
    return [
      {
        rule: 'title-truncated',
        target: `h${first.level}`,
        detail: `"${first.text}" is cut short`,
        weight: 5,
      },
    ];
  if (first || page.named || !(page.dialog || page.screen)) return [];
  return [
    {
      rule: 'screen-without-title',
      target: page.dialog ? 'dialog' : 'screen',
      detail: 'nothing names this place',
      weight: 6,
    },
  ];
}

function headingFindings(page: UxStructure): UxFinding[] {
  const out = titleFindings(page);
  for (const [index, heading] of page.headings.entries()) {
    const before = page.headings[index - 1];
    if (!before || heading.level <= before.level + 1) continue;
    out.push({
      rule: 'heading-level-skipped',
      target: `h${heading.level}`,
      detail: `"${heading.text}" (h${heading.level}) follows "${before.text}" (h${before.level})`,
      weight: 3,
    });
  }
  return out;
}

function touchFindings(page: UxStructure): UxFinding[] {
  if (page.viewport.width > TOUCH_WIDTH) return [];
  const floor = TOUCH_EDGE - TOUCH_TOLERANCE;
  return page.controls
    .filter(
      (control) =>
        !control.board &&
        !control.inline &&
        !control.disabled &&
        (control.rect.width < floor || control.rect.height < floor)
    )
    .map((control) => ({
      rule: 'small-touch-target',
      target: control.target,
      detail: `"${control.name}" is ${Math.round(control.rect.width)}x${Math.round(control.rect.height)}`,
      weight: 2,
    }));
}

/**
 * A control that starts against one side of a phone screen. Rows that span the
 * screen on purpose reach both sides, and a control scrolled out of a strip
 * starts beyond the edge, so neither counts.
 */
function edgeFindings(page: UxStructure): UxFinding[] {
  const { width } = page.viewport;
  if (width > TOUCH_WIDTH) return [];
  return page.controls
    .filter((control) => {
      if (control.bleeds || control.chrome || control.inline) return false;
      const before = control.rect.x;
      const after = width - (control.rect.x + control.rect.width);
      if (before < 0 || after < 0) return false;
      return before < EDGE_MARGIN !== after < EDGE_MARGIN;
    })
    .map((control) => ({
      rule: 'control-at-screen-edge',
      target: control.target,
      detail: `"${control.name}" touches the side of the screen`,
      weight: 3,
    }));
}

function readingFindings(page: UxStructure): UxFinding[] {
  const out: UxFinding[] = [];
  for (const text of page.texts) {
    if (text.lines < 2 || text.charactersPerLine <= MAX_LINE_CHARACTERS)
      continue;
    out.push({
      rule: 'line-too-long',
      target: text.target,
      detail: `${Math.round(text.charactersPerLine)} characters in a line`,
      weight: 3,
    });
  }
  const styles = new Set(
    page.texts.map((text) => `${text.fontSize}/${text.weight}`)
  );
  if (styles.size > MAX_TYPE_STYLES)
    out.push({
      rule: 'too-many-type-styles',
      target: 'screen',
      detail: `${styles.size} size and weight pairs: ${[...styles].sort().join(', ')}`,
      weight: 2,
    });
  return out;
}

function layoutFindings(page: UxStructure): UxFinding[] {
  const out: UxFinding[] = [];
  const edges = [...page.edges].sort((a, b) => a.left - b.left);
  for (const [index, edge] of edges.entries()) {
    const before = edges[index - 1];
    if (!before) continue;
    const gap = edge.left - before.left;
    if (gap < NEAR_MISS_MIN || gap > NEAR_MISS_MAX) continue;
    out.push({
      rule: 'near-miss-alignment',
      target: edge.target,
      detail: `starts ${gap.toFixed(1)}px beside ${before.target}`,
      weight: 2,
    });
  }
  for (const target of page.nestedCards)
    out.push({
      rule: 'nested-cards',
      target,
      detail: 'a card is drawn inside another card',
      weight: 3,
    });
  return out;
}

function stateFindings(page: UxStructure): UxFinding[] {
  return page.states
    .filter((state) => state.actions === 0)
    .map((state) => ({
      rule: 'state-without-next-step',
      target: state.target,
      detail: `the ${state.kind} state offers nothing to do next`,
      weight: state.kind === 'error' ? 5 : 3,
    }));
}

export function evaluateUxStructure(page: UxStructure): readonly UxFinding[] {
  return [
    ...actionFindings(page),
    ...headingFindings(page),
    ...stateFindings(page),
    ...choiceFindings(page),
    ...readingFindings(page),
    ...layoutFindings(page),
    ...touchFindings(page),
    ...edgeFindings(page),
  ].sort((a, b) => b.weight - a.weight);
}

export function uxPriority(findings: readonly UxFinding[]): number {
  const seen = new Map<UxRule, number>();
  let total = 0;
  for (const finding of findings) {
    const count = (seen.get(finding.rule) ?? 0) + 1;
    assert.positiveInteger(count, 'a finding counts itself');
    seen.set(finding.rule, count);
    total += finding.weight / count;
  }
  return Number(total.toFixed(2));
}
