import { expect, test } from 'bun:test';
import { compileOpening } from '../src/document-build';
import { fonts } from '../src/fonts';

function builtFace(stack: string, subset: string): string {
  const family = stack.split(',', 1).join('').replaceAll('"', '');
  const slug = family.replace(' Variable', '').replaceAll(' ', '-');
  return `assets/${slug.toLowerCase()}-${subset}-wght-normal-Ab1.woff2`;
}

// regression: body-font-swaps-after-opening-reveals
test('every face the opening waits for is preloaded', () => {
  for (const subject of ['application', 'installed', 'site'] as const) {
    const { preload } = compileOpening(subject);
    for (const stack of [fonts.display, fonts.sans]) {
      expect(builtFace(stack, 'latin')).toMatch(preload ?? /(?!)/);
      expect(builtFace(stack, 'latin-ext')).not.toMatch(preload ?? /(?!)/);
    }
  }
});
