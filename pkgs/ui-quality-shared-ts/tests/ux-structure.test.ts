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
  const small = uxControl({ rect: { x: 0, y: 0, width: 70, height: 24 } });
  expect(rules({ controls: [small] })).toEqual(['small-touch-target']);
  expect(
    rules({ controls: [small], viewport: { width: 1440, height: 900 } })
  ).toEqual([]);
});

test('repeats of one rule cannot outrank a screen with several problems', () => {
  const small = uxControl({ rect: { x: 0, y: 0, width: 24, height: 24 } });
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
