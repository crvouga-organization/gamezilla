import { expect, test } from 'bun:test';
import { join } from 'node:path';

const css = await Bun.file(
  join(import.meta.dir, '..', 'src/evidence-studio.module.css')
).text();

test('horizontal feedback draft strips disable vertical scrolling', () => {
  for (const selector of ['.categoryBar', '.gallery']) {
    const pattern = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`);
    const body = pattern.exec(css)?.[1];
    expect(body, selector).toMatch(/overflow-x:\s*auto;/);
    expect(body, selector).toMatch(/overflow-y:\s*hidden;/);
  }
});

test('feedback actions wrap instead of clipping labels or keyboard focus inside a scroller', () => {
  const actions = /\.mediaActions\s*\{([^}]*)\}/.exec(css)?.[1];
  expect(actions).toContain('flex-wrap: wrap');
  expect(actions).not.toMatch(/overflow/);
});

test('moving the picker exposes the entire previous half of the screen, even with a full tray', () => {
  const panel = /\.pickerHud\s*\{([^}]*)\}/.exec(css)?.[1];
  const top = /\.pickerHud\[data-placement="top"\]\s*\{([^}]*)\}/.exec(
    css
  )?.[1];
  const tray = /\.pickerTray\s*\{([^}]*)\}/.exec(css)?.[1];
  expect(panel).toContain('bottom: var(--picker-inset)');
  expect(panel).toContain('max-height: calc(50dvh - var(--picker-inset))');
  expect(top).toContain('top: var(--picker-inset)');
  expect(top).toContain('bottom: auto');
  expect(tray).not.toContain('position: fixed');
  expect(tray).toContain('overflow-y: auto');
  expect(tray).toContain('touch-action: pan-y');
});
