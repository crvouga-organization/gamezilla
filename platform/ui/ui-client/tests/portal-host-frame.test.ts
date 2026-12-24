import { expect, test } from 'bun:test';
import { createEffect, createRoot, createSignal, flush } from 'solid-js';
import {
  createHostFrame,
  ZERO_PORTAL_HOST_FRAME,
} from '../src/portal-host-frame';

test('idle portal hosts skip layout until a positioned overlay needs their frame', () => {
  const host = document.createElement('div');
  let reads = 0;
  host.getBoundingClientRect = () => {
    reads += 1;
    return new DOMRect(4, 8, 240, 300);
  };
  const [element, setElement] = createSignal<HTMLElement>();
  const [open, setOpen] = createSignal(false);
  const seen: unknown[] = [];
  const dispose = createRoot((dispose) => {
    const frame = createHostFrame(element);
    createEffect(
      () => (open() ? frame() : null),
      (value) => {
        seen.push(value);
      }
    );
    return dispose;
  });
  try {
    setElement(host);
    flush();
    expect(reads).toBe(0);
    setOpen(true);
    flush();
    expect(reads).toBe(1);
    expect(seen.at(-1)).toEqual({ x: 4, y: 8, width: 240, height: 300 });
    setElement(undefined);
    flush();
    expect(seen.at(-1)).toEqual(ZERO_PORTAL_HOST_FRAME);
    setOpen(false);
    flush();
    setElement(host);
    flush();
    expect(reads).toBe(1);
  } finally {
    dispose();
  }
});
