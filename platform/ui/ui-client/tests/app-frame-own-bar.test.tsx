import { afterEach, expect, test } from 'bun:test';
import { AppFrame } from '@platform/ui-client/app-frame';
import {
  AppFrameChromeProvider,
  useSetAppFrameHeader,
} from '@platform/ui-client/app-frame-chrome';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, flush, Loading } from 'solid-js';

afterEach(cleanup);

function renderInFrame(screenOf: () => JSX.Element) {
  return render(() => (
    <ThemeProvider fixedLayout={{ width: 1440, height: 900 }}>
      <AppFrameChromeProvider>
        <AppFrame header={<p>{'App bar'}</p>}>
          <Loading fallback={<p>{'Opening saved data'}</p>}>
            {screenOf()}
          </Loading>
        </AppFrame>
      </AppFrameChromeProvider>
    </ThemeProvider>
  ));
}

// regression: app-bar-gone-before-screen-is-ready
test('a screen that is still being read leaves the app bar where it is', async () => {
  const saved = Promise.withResolvers<string>();
  function OpenSpace(): JSX.Element {
    useSetAppFrameHeader(false);
    const name = createMemo(() => saved.promise);
    return <p>{name()}</p>;
  }
  renderInFrame(() => <OpenSpace />);
  expect(screen.getByText('Opening saved data')).toBeDefined();
  expect(screen.getByText('App bar')).toBeDefined();
  saved.resolve('Friday game night');
  expect(await screen.findByText('Friday game night')).toBeDefined();
  flush();
  expect(screen.queryByText('App bar')).toBeNull();
});

test('a screen takes the app bar away only while it has its own', () => {
  const [entered, setEntered] = createSignal(false);
  function Space(): JSX.Element {
    useSetAppFrameHeader(false, entered);
    return <p>{'Space'}</p>;
  }
  renderInFrame(() => <Space />);
  flush();
  expect(screen.getByText('App bar')).toBeDefined();
  setEntered(true);
  flush();
  expect(screen.queryByText('App bar')).toBeNull();
  setEntered(false);
  flush();
  expect(screen.getByText('App bar')).toBeDefined();
});
