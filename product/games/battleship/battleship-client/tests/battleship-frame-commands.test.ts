import { expect, test } from 'bun:test';
import { battleshipFrame } from '@product/battleship-client/battleship-frame';

test('Battleship offers no draw by agreement among its commands', () => {
  expect(battleshipFrame.drawOffers).toBe(false);
});
