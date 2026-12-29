import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  decodeQuoridor,
  encodeQuoridor,
  legalQuoridorActions,
  newQuoridor,
  playQuoridor,
  replayQuoridor,
} from '../src/quoridor';

describe('decodeQuoridor', () => {
  test('decodes a grown history through its cached prefix', () => {
    let position = encodeQuoridor(newQuoridor('hill'));
    for (let step = 0; step < 30; step += 1) {
      const game = decodeQuoridor(position);
      const action = present(
        legalQuoridorActions(game)[0],
        'a legal action'
      );
      position = encodeQuoridor(
        present(playQuoridor(game, action), 'a legal play')
      );
    }
    const decoded = decodeQuoridor(position);
    expect(decoded.actions).toHaveLength(30);
    expect(encodeQuoridor(decodeQuoridor(position))).toBe(position);
    expect(encodeQuoridor(replayQuoridor('hill', decoded.actions))).toBe(
      position
    );
    const prefix = position.slice(0, position.lastIndexOf(','));
    expect(decodeQuoridor(prefix).actions).toHaveLength(29);
    expect(encodeQuoridor(decodeQuoridor(position))).toBe(position);
  });
});
