import { expect, test } from 'bun:test';
import { TEST_ONLY_MARKS } from '@platform/ui-shared/component-id';
import { designVocabularyOk } from './lint-package-source-rules';
import { liveMarkViolations } from './live-marks';

const STYLES = 'product/play/game-ui-client/src/bar.module.css';
const CODE = 'platform/ui/ui-client/src/pull-to-refresh/use-pull.ts';

const violations = (text: string, path = STYLES) =>
  liveMarkViolations([{ path, text }]);

// regression: styles-lost-in-live-app
test('a style that waits for a test-only mark is refused where it stands', () => {
  const found = violations(
    '.bar {\n  gap: 0;\n}\n.bar [data-component="Icon"] {\n  display: none;\n}\n'
  );
  expect(found).toHaveLength(1);
  expect(found[0]).toStartWith(`${STYLES}:4: `);
  expect(found[0]).toContain('[data-component="Icon"]');
  expect(found[0]).toContain('the live app ignores this');
});

test('the lint of a package fails on it', () => {
  const path = 'src/bar.module.css';
  const lint = (text: string) =>
    designVocabularyOk('product/play/game-ui-client', [{ path, text }]);
  expect(lint('.bar [data-component="Icon"] { display: none; }')).toBe(false);
  expect(lint('.bar [data-button-icon] { display: none; }')).toBe(true);
});

test('each one in a list of selectors is named', () => {
  expect(
    violations(
      '.a :is([data-component="StackVertical"], [data-component=StackHorizontal]) { display: contents; }'
    )
  ).toHaveLength(2);
});

test('marks the live app writes, attributes and classes are accepted', () => {
  expect(
    violations(
      '[data-component="PopoverAnchor"], [data-component="Tabs"], [data-button-icon], .box.flex-row { flex: 1; }'
    )
  ).toEqual([]);
});

test('running code that looks for a test-only mark is refused', () => {
  const looks = `host.querySelector('.scroll, [data-component="VirtualList"]')`;
  expect(violations(looks, CODE)).toHaveLength(1);
  expect(violations(looks.replaceAll('"', '\\"'), CODE)).toHaveLength(1);
});

test('a selector for part of a name counts every mark it would find', () => {
  expect(violations('[data-component^="Stack"] { gap: 0; }')).toHaveLength(1);
  expect(violations('[data-component$="List"] { gap: 0; }')).toHaveLength(1);
  expect(violations('[data-component*="croll"] { gap: 0; }')).toHaveLength(1);
  expect(violations('[data-component^="Game"] { gap: 0; }')).toHaveLength(1);
  expect(violations('[data-component^="Companion"] { gap: 0; }')).toEqual([]);
});

test('tests, stories and test tools may look for them', () => {
  const looks = `canvas.querySelector('[data-component="Icon"]')`;
  for (const path of [
    'platform/ui/ui-client/tests/icon.test.tsx',
    'platform/ui/ui-client/src/icon/icon.stories.tsx',
    'platform/ui/ui-client/src/icon/icon.example.tsx',
    'platform/testing/ui-testing-solid-dom-client/src/find.ts',
    'product/developer-tools/ui-quality-shared/src/browser-probes.ts',
  ])
    expect(violations(looks, path)).toEqual([]);
});

test('every test-only mark is listed once', () => {
  expect(new Set(TEST_ONLY_MARKS).size).toBe(TEST_ONLY_MARKS.length);
});
