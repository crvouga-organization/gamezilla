import { expect, test } from 'bun:test';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import { initialPongState } from '@product/pong-shared/pong-state';

// regression: pong-position-decoded-per-reader
test('one position is decoded once for every reader of the same tick', () => {
  const start = initialPongState(pongConfig(), () => 0);
  const position = pongPositionCodec.encode(start);
  const first = pongPositionCodec.decode(position);
  expect(first).toEqual(start);
  expect(pongPositionCodec.decode(`${position}`)).toBe(first);
  const next = pongPositionCodec.encode({
    ...start,
    countdown: start.countdown - 1,
  });
  expect(pongPositionCodec.decode(next)).not.toBe(first);
  expect(pongPositionCodec.decode(next)?.countdown).toBe(start.countdown - 1);
  const second = pongPositionCodec.decode(next);
  expect(pongPositionCodec.decode(position)).toBe(first);
  expect(pongPositionCodec.decode(next)).toBe(second);
  expect(pongPositionCodec.decode(position)).toBe(first);
  expect(pongPositionCodec.decode('pong:not-a-position')).toBeNull();
  expect(pongPositionCodec.decode(position)).toBe(first);
});

test('a position that was just read stays decoded when a new one arrives', () => {
  const start = initialPongState(pongConfig(), () => 0);
  const at = (countdown: number) =>
    pongPositionCodec.encode({ ...start, countdown });
  const read = pongPositionCodec.decode(at(30));
  pongPositionCodec.decode(at(20));
  expect(pongPositionCodec.decode(at(30))).toBe(read);
  pongPositionCodec.decode(at(10));
  expect(pongPositionCodec.decode(at(30))).toBe(read);
});
