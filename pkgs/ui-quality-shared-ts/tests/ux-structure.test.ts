import { expect, test } from 'bun:test';
import {
  evaluateUxStructure,
  UX_GATED_RULES,
  UX_RULE_BASIS,
  type UxStructure,
  uxPriority,
} from '../src/ux-structure';
import { uxControl, uxPage } from './ux-page.example';

function rules(over: Partial<UxStructure>): string[] {
  return evaluateUxStructure(uxPage(over)).map((finding) => finding.rule);
}

test('a titled screen with one main action has nothing to report', () => {
  expect(
    rules({
      controls: [
        uxControl({ primary: true }),
        uxControl({ name: 'Cancel', target: 'Button "Cancel"' }),
      ],
    })
  ).toEqual([]);
});

test('two main actions compete unless one belongs to a row or a board', () => {
  const save = uxControl({ primary: true });
  const send = uxControl({ primary: true, name: 'Send' });
  expect(rules({ controls: [save, send] })).toEqual([
    'competing-primary-actions',
  ]);
  expect(rules({ controls: [save, { ...send, repeated: true }] })).toEqual([]);
  expect(rules({ controls: [save, { ...send, board: true }] })).toEqual([]);
});

test('headings follow their order', () => {
  const heading = (level: number) => ({
    level,
    text: `Level ${level}`,
    truncated: false,
  });
  expect(rules({ headings: [heading(1), heading(3)] })).toEqual([
    'heading-level-skipped',
  ]);
  expect(
    rules({ headings: [heading(1), heading(2), heading(3), heading(2)] })
  ).toEqual([]);
  expect(rules({ headings: [] })).toEqual(['screen-without-title']);
});

test('edges either line up or clearly differ', () => {
  const edge = (left: number) => ({ target: `at ${left}`, left });
  expect(rules({ edges: [edge(16), edge(20)] })).toEqual([
    'near-miss-alignment',
  ]);
  expect(rules({ edges: [edge(16), edge(17), edge(32)] })).toEqual([]);
});

test('only a label the app wrote has to fit', () => {
  const cut = uxControl({ truncated: true });
  expect(rules({ controls: [cut] })).toEqual(['action-label-truncated']);
  expect(
    rules({ controls: [{ ...cut, name: 'A name somebody made up'.repeat(3) }] })
  ).toEqual([]);
});

test('one name stands for one action, except a way out that is always there', () => {
  const back = uxControl({ name: 'Back to Spaces' });
  expect(rules({ controls: [back, back] })).toEqual(['duplicate-action']);
  expect(rules({ controls: [{ ...back, chrome: true }, back] })).toEqual([]);
  const close = uxControl({ name: 'Close' });
  expect(rules({ dialog: true, controls: [close, close] })).toEqual([]);
});

test('touch size counts on a phone only', () => {
  const small = uxControl({ rect: { x: 16, y: 0, width: 70, height: 24 } });
  expect(rules({ controls: [small] })).toEqual(['small-touch-target']);
  expect(
    rules({ controls: [small], viewport: { width: 1440, height: 900 } })
  ).toEqual([]);
});

test('a control keeps a side margin on a phone', () => {
  const at = (x: number, width: number, over = {}) =>
    rules({
      controls: [uxControl({ rect: { x, y: 0, width, height: 48 }, ...over })],
    });
  expect(at(0, 120)).toEqual(['control-at-screen-edge']);
  expect(at(268, 120)).toEqual(['control-at-screen-edge']);
  expect(at(16, 120)).toEqual([]);
  expect(at(0, 390)).toEqual([]);
  expect(at(-40, 60)).toEqual([]);
  expect(at(0, 120, { bleeds: true })).toEqual([]);
  expect(at(0, 120, { board: true })).toEqual(['control-at-screen-edge']);
});

test('repeats of one rule cannot outrank a screen with several problems', () => {
  const small = uxControl({ rect: { x: 16, y: 0, width: 24, height: 24 } });
  const many = evaluateUxStructure(
    uxPage({
      controls: Array.from({ length: 10 }, (_, i) => ({
        ...small,
        name: `Move ${i}`,
      })),
    })
  );
  const several = evaluateUxStructure(
    uxPage({
      headings: [],
      controls: [
        uxControl({ primary: true }),
        uxControl({ primary: true, name: 'Send' }),
      ],
    })
  );
  expect(uxPriority(several)).toBeGreaterThan(uxPriority(many));
});

test('every gated rule names the guideline it comes from', () => {
  for (const rule of UX_GATED_RULES)
    expect(UX_RULE_BASIS[rule].length).toBeGreaterThan(0);
});

test('a main action has to be on screen on arrival', () => {
  const below = uxControl({
    primary: true,
    rect: { x: 16, y: 5000, width: 200, height: 48 },
  });
  expect(rules({ controls: [below] })).toEqual(['primary-action-below-fold']);
  expect(
    rules({ controls: [below, uxControl({ primary: true, name: 'Send' })] })
  ).toEqual([]);
});

test('an unavailable main action says why', () => {
  const blocked = uxControl({ primary: true, disabled: true });
  expect(rules({ controls: [blocked] })).toEqual(['disabled-without-reason']);
  expect(rules({ controls: [{ ...blocked, explained: true }] })).toEqual([]);
});

test('separate choices are limited, rows of a list are not', () => {
  const choices = (count: number, repeated: boolean) =>
    Array.from({ length: count }, (_, i) =>
      uxControl({ name: `Choice ${i}`, repeated })
    );
  expect(rules({ controls: choices(12, false) })).toEqual([]);
  expect(rules({ controls: choices(13, false) })).toEqual(['choice-overload']);
  expect(rules({ controls: choices(13, true) })).toEqual([]);
});

test('a title that is cut short is reported once, as a title', () => {
  const cut = { level: 1, text: 'Friday chess club', truncated: true };
  expect(rules({ headings: [cut] })).toEqual(['title-truncated']);
});

test('a dialog without a title is reported as a dialog', () => {
  const [finding] = evaluateUxStructure(
    uxPage({ headings: [], dialog: true, screen: false })
  );
  expect(finding?.target).toBe('dialog');
});

test('running text keeps a readable measure', () => {
  const text = {
    target: 'p',
    text: 'About this game',
    rect: { x: 0, y: 0, width: 900, height: 48 },
    fontSize: 16,
    weight: 400,
    charactersPerLine: 120,
    lines: 2,
  };
  expect(rules({ texts: [text] })).toEqual(['line-too-long']);
  expect(rules({ texts: [{ ...text, lines: 1 }] })).toEqual([]);
  expect(rules({ texts: [{ ...text, charactersPerLine: 90 }] })).toEqual([]);
  const sizes = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      ...text,
      lines: 1,
      fontSize: 12 + i,
    }));
  expect(rules({ texts: sizes(8) })).toEqual([]);
  expect(rules({ texts: sizes(9) })).toEqual(['too-many-type-styles']);
});

test('a card does not hold another card', () => {
  expect(rules({ nestedCards: ['Card "Rules"'] })).toEqual(['nested-cards']);
});

test('an empty or failed state offers a next step, and a failure weighs more', () => {
  const findings = evaluateUxStructure(
    uxPage({
      states: [
        { target: 'EmptyState', kind: 'empty', actions: 0 },
        { target: 'ErrorState', kind: 'error', actions: 0 },
        { target: 'EmptyState with a button', kind: 'empty', actions: 1 },
      ],
    })
  );
  expect(findings.map((finding) => finding.target)).toEqual([
    'ErrorState',
    'EmptyState',
  ]);
});
