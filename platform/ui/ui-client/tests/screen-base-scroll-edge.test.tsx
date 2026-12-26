// @io-wall-ok timers
import { afterEach, expect, test } from 'bun:test';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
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
    const siblingReads: string[] = [];
    const [active, show] = createSignal(true);

    function Harness() {
      const [root, setRoot] = createSignal<HTMLElement | undefined>();
      scrolled = useBodyScrolled(root);
      return (
        <div ref={setRoot}>
          <div data-testid="scroller" class="scroll" />
        </div>
      );
    }

    const view = render(() => (
      <KeepAlivePane paneId="compact" active={active}>
        <Harness />
      </KeepAlivePane>
    ));
    flush();
    const scroller = view.getByTestId('scroller');
    Object.defineProperties(scroller, {
      scrollHeight: { configurable: true, value: 800 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, value: 24, writable: true },
    });

    scheduleFrameBatch(window, () => siblingReads.push('read'), 'read');
    expect(frames).toHaveLength(1);
    expect(scrolled?.()).toBe(false);

    frames[0]?.(0);
    flush();
    expect(siblingReads).toEqual(['read']);
    expect(scrolled?.()).toBe(true);
    show(false);
    flush();
    scroller.scrollTop = 0;
    scroller.dispatchEvent(new Event('scroll'));
    flush();
    expect(scrolled?.()).toBe(true);
    show(true);
    flush();
    expect(frames).toHaveLength(2);
    frames[1]?.(16);
    flush();
    expect(scrolled?.()).toBe(false);
    view.unmount();
  } finally {
    window.requestAnimationFrame = origRaf;
    window.cancelAnimationFrame = origCancel;
  }
});
