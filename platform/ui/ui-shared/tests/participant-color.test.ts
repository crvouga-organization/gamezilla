import { describe, expect, it } from 'bun:test';
import {
  assignParticipantColors,
  resolveParticipantColor,
} from '@pkgs/ui-root-shared-ts/color-palette';

describe('participant colors', () => {
  it('is deterministic for a single key', () => {
    expect(resolveParticipantColor('alice').css).toBe(
      resolveParticipantColor('alice').css
    );
  });

  it('de-collides within a room', () => {
    const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const map = assignParticipantColors(keys);
    const indexes = [...map.values()].map((c) => c.paletteIndex);
    expect(new Set(indexes).size).toBe(keys.length);
  });
});
