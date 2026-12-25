import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { KeepAlivePane } from '@pkgs/ui-root-client-ts/screen-focus';
import {
  ScreenKeyContext,
  screenScrollMemory,
} from '@pkgs/ui-root-client-ts/scroll';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(() => {
  cleanup();
  screenScrollMemory.forget('/scroll-view-test');
  screenScrollMemory.forget('/scroll-view-other');
});

test('a retained pane ignores other routes and restores its own position once on return', () => {
  const [route, setRoute] = createSignal('/scroll-view-test');
  const view = render(() => (
    <ScreenKeyContext value={route}>
      <KeepAlivePane
        paneId="list"
        active={() => route() === '/scroll-view-test'}
      >
        <ScrollView restorePosition dataSet={{ testid: 'scroller' }}>
          <p class="text">Body</p>
        </ScrollView>
      </KeepAlivePane>
    </ScreenKeyContext>
  ));
  const scroller = view.getByTestId('scroller');
  const writes: number[] = [];
  let top = 95;
  Object.defineProperty(scroller, 'scrollTop', {
    get: () => top,
    set: (value: number) => {
      writes.push(value);
      top = value;
    },
  });
  scroller.dispatchEvent(new Event('scroll'));
  screenScrollMemory.remember('/scroll-view-other', 45);
  setRoute('/scroll-view-other');
  flush();
  top = 0;
  scroller.dispatchEvent(new Event('scroll'));
  setRoute('/empty');
  flush();
  expect(writes).toEqual([]);
  expect(screenScrollMemory.recall('/scroll-view-other')).toBe(45);
  expect(screenScrollMemory.recall('/scroll-view-test')).toBe(95);
  setRoute('/scroll-view-test');
  flush();
  expect(writes).toEqual([95]);
  expect(top).toBe(95);

  setRoute('/empty');
  flush();
  screenScrollMemory.forget('/scroll-view-test');
  setRoute('/scroll-view-test');
  flush();
  expect(writes).toEqual([95, 0]);
});

describe('ScrollView', () => {
  test('restores and remembers scroll position without untracked reactive reads in ref', () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      screenScrollMemory.remember('/scroll-view-test', 180);
      const [screenKey, setScreenKey] = createSignal('/scroll-view-test');
      const [restore, setRestore] = createSignal(true);
      let forwarded: HTMLElement | undefined;
      let scrollEvents = 0;

      const view = render(() => (
        <ScreenKeyContext value={screenKey}>
          <ScrollView
            restorePosition={restore()}
            dataSet={{ testid: 'scroller' }}
            ref={(el) => {
              forwarded = el;
            }}
            onScroll={() => {
              scrollEvents += 1;
            }}
          >
            <p class="text">Body</p>
          </ScrollView>
        </ScreenKeyContext>
      ));

      const scroller = view.getByTestId('scroller');
      expect(forwarded).toBe(scroller);
      expect(scroller.scrollTop).toBe(180);

      scroller.scrollTop = 95;
      scroller.dispatchEvent(new Event('scroll'));
      expect(scrollEvents).toBe(1);
      expect(screenScrollMemory.recall('/scroll-view-test')).toBe(95);

      screenScrollMemory.remember('/scroll-view-other', 45);
      setScreenKey('/scroll-view-other');
      flush();
      expect(scroller.scrollTop).toBe(45);

      setRestore(false);
      flush();
      scroller.scrollTop = 12;
      scroller.dispatchEvent(new Event('scroll'));
      expect(screenScrollMemory.recall('/scroll-view-other')).toBe(45);

      const strictMessages = [...warn.mock.calls, ...error.mock.calls]
        .flat()
        .map(String)
        .filter((msg) => msg.includes('STRICT_READ_UNTRACKED'));
      expect(strictMessages).toEqual([]);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });
});
