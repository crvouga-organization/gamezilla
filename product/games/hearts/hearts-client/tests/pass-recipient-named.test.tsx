import { expect, test } from 'bun:test';
import {
  encodeHearts,
  INITIAL_HEARTS,
} from '@product/hearts-shared/hearts-position';
import {
  passActionTo,
  passHeading,
  passInstructionTo,
} from '../src/hearts-copy';
import { passRecipient } from '../src/hearts-table-view';

// regression: hearts-pass-recipient-unnamed
test('South passing left in the first deal is told the cards go to jordan_plays, West', () => {
  const names: Record<string, string> = { black: 'jordan_plays' };
  const recipient = passRecipient(
    encodeHearts(INITIAL_HEARTS),
    'white',
    (side) => names[side] ?? null
  );
  expect(recipient).toBe('jordan_plays');
  expect(passActionTo('left', recipient)).toBe('Pass to jordan_plays');
  expect(passHeading('left', 'choosing', recipient)).toBe(
    'Passing to jordan_plays, on your left'
  );
  expect(passHeading('left', 'sent', recipient)).toBe(
    'Passed to jordan_plays, on your left'
  );
  expect(passHeading('hold', 'sent', recipient)).toBe('No passing this deal');
  expect(passInstructionTo('left', recipient)).toBe(
    'Pass three cards to the left, to jordan_plays.'
  );
  expect(passRecipient(encodeHearts(INITIAL_HEARTS), null, () => null)).toBe(
    null
  );
});
