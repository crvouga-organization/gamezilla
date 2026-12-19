import { expect, test } from 'bun:test';
import {
  parseDraft,
  placeInDraft,
  previewPlacement,
} from '@libs/battleship-client-ts/battleship-draft';

test('drag preview and drop agree on diagonal spacing and moving the same hull', () => {
  const draft = parseDraft('fleet:carrier@a1h', 'bs:3:notouch:');
  const next = { bow: 'f2', orientation: 'h' } as const;
  expect(previewPlacement(draft, 'destroyer', next).valid).toBe(false);
  expect(placeInDraft(draft, 'destroyer', next).ok).toBe(false);
  expect(previewPlacement(draft, 'carrier', next).valid).toBe(true);
  const classic = parseDraft('fleet:carrier@a1h');
  expect(previewPlacement(classic, 'destroyer', next).valid).toBe(true);
});
