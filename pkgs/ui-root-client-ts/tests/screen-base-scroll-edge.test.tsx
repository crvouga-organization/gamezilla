// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { scheduleFrameBatch } from '../src/measure';
import { useBodyScrolled } from '../src/screen-base-scroll-edge';

afterEach(cleanup);

test('useBodyScrolled batches its initial scroll read with scheduleFrameBatch instead of requesting a separate rAF', () => {
  const frames: FrameRequestCallback[] = [];
  const origRaf = window.requestAnimationFrame;
  const origCancel = window.cancelAnimationFrame;
  window.requestAnimationFrame = (cb) => {
    frames.push(cb);
    return frames.length;
  };
  window.cancelAnimationFrame = () => undefined;

  try {
    let scrolled: (() => boolean) | undefined;
    let host: HTMLDivElement | undefined;
    let scroller: HTMLDivElement | undefined;
    const siblingReads: string[] = [];

    function Harness() {
      const [root, setRoot] = createSignal<HTMLElement | undefined>();
      scrolled = useBodyScrolled(root);
      return (
        <div
          ref={(el) => {
            host = el;
            setRoot(el);
          }}
        >
          <div
            ref={(el) => {
              scroller = el;
            }}
            class="scroll"
          />
        </div>
      );
    }

    const view = render(() => <Harness />);
    flush();
    if (!host || !scroller) throw new Error('Harness did not mount');
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 800 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, value: 24 },
    });

    scheduleFrameBatch(window, () => siblingReads.push('read'), 'read');
    expect(frames).toHaveLength(1);
    expect(scrolled?.()).toBe(false);

    frames[0]?.(0);
    flush();
    expect(siblingReads).toEqual(['read']);
    expect(scrolled?.()).toBe(true);
    view.unmount();
  } finally {
    window.requestAnimationFrame = origRaf;
    window.cancelAnimationFrame = origCancel;
  }
});
