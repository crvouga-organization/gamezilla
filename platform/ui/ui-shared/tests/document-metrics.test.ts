import { expect, test } from 'bun:test';
import { renderTokensCss } from '@platform/ui-shared/css-vars';
import { withDocumentPalette } from '@platform/ui-shared/document-palette';

// regression: startup-metrics-shift
test('opening typography, radius and materials resolve before the application stylesheet arrives', () => {
  const css =
    'button{letter-spacing:var(--ui-tracking-action);animation:spin var(--ui-activity-cycle);min-height:var(--ui-control-size-md);border-width:var(--ui-ring-edge);background:var(--ui-finish-action-primary);box-shadow:var(--ui-elev-button)}aside{background:var(--ui-finish-slot);box-shadow:var(--ui-elev-inset)}h1{font-weight:var(--ui-text-display-weight);font-size:var(--ui-text-display-size,26px)}main{font-family:var(--ui-font-sans);line-height:var(--ui-text-body-leading,22px);border-radius:var(--ui-radius-control,12px)}';
  const opening = withDocumentPalette(css);
  const full = renderTokensCss().split('[data-game-surface="')[0] ?? '';
  const definitions = (source: string) =>
    new Map(
      [...source.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map((match) => [
        match[1],
        match[2]?.trim(),
      ])
    );
  const resolve = (
    values: Map<string | undefined, string | undefined>,
    name: string
  ): string | undefined => {
    let current = name;
    for (let hop = 0; hop <= values.size; hop++) {
      const value = values.get(current);
      const alias = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
      if (!alias) return value;
      current = alias;
    }
    throw new Error(`${name} is part of a variable cycle`);
  };
  const initial = definitions(opening);
  const final = definitions(full);
  for (const name of [
    '--ui-activity-cycle',
    '--ui-control-size-md',
    '--ui-ring-edge',
    '--ui-tracking-action',
    '--ui-text-display-size',
    '--ui-font-sans',
    '--ui-text-display-weight',
    '--ui-text-body-leading',
    '--ui-radius-control',
    '--ui-finish-action-primary',
    '--ui-elev-button',
    '--ui-finish-slot',
    '--ui-elev-inset',
  ]) {
    expect(initial.has(name)).toBe(true);
    expect(initial.get(name)).toBe(resolve(final, name));
  }
  for (const value of initial.values()) {
    for (const alias of value?.matchAll(/var\((--[\w-]+)\)/g) ?? []) {
      expect(initial.has(alias[1])).toBe(true);
      expect(initial.get(alias[1])).toBe(final.get(alias[1]));
    }
  }
});

test('nested themes recompute shared aliases and system light inherits them from the root', () => {
  const css = renderTokensCss();
  const block = (selector: string) =>
    css.split('\n' + selector + ' {')[1]?.split('}')[0] ?? '';
  const common = block('[data-theme="light"], [data-theme="dark"]');
  const light = block('[data-theme="light"]');
  const dark = block('[data-theme="dark"]');
  const system = block('  :root:not([data-theme])');
  expect(common).toContain('--ui-color-background: var(--ui-color-bg);');
  expect(common).toContain('--ui-shadow-float: var(--ui-elev-overlay);');
  expect(common).not.toContain('--ui-color-bg:');
  expect(light).toContain('color-scheme: light;');
  expect(dark).toContain('color-scheme: dark;');
  expect(system.trim().replaceAll('\n    ', '\n  ')).toBe(light.trim());
  for (const line of common.trim().split('\n')) {
    expect(light).not.toContain(line.trim());
    expect(dark).not.toContain(line.trim());
  }
});
