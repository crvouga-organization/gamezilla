import { expect, test } from 'bun:test';
import { appIcon, DINOSAUR, LAUNCH_ICON_VARIANTS } from '../src/app-icon';

test('the violet variant keeps the shipped DINOSAUR fills', () => {
  const svg = appIcon('launcher', 'violet');
  for (const { d, fill } of DINOSAUR)
    expect(svg).toContain(`<path d="${d}" fill="${fill}"/>`);
});

test('every launch icon variant renders distinct launcher and foreground art', () => {
  const launchers = new Set(
    LAUNCH_ICON_VARIANTS.map((v) => appIcon('launcher', v))
  );
  const foregrounds = new Set(
    LAUNCH_ICON_VARIANTS.map((v) => appIcon('foreground', v))
  );
  expect(launchers.size).toBe(LAUNCH_ICON_VARIANTS.length);
  expect(foregrounds.size).toBe(LAUNCH_ICON_VARIANTS.length);
  expect(LAUNCH_ICON_VARIANTS[0]).toBe('violet');
});
