import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { LIBRARY_COMPLAINTS } from '@platform/test-page-client/library-complaints';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, screen } from '@solidjs/testing-library';
import { createMemo, Loading } from 'solid-js';
import { ScreenBaseCompact } from '../src/screen-base-compact/index';

afterEach(cleanup);

test('a screen whose title is still loading opens once the title arrives', async () => {
  // regression: compact-screen-read-pending-breadcrumbs
  const heard: string[] = [];
  const stop = LIBRARY_COMPLAINTS.listen((error) => heard.push(String(error)));
  const title = Promise.withResolvers<string>();
  function Screen() {
    const name = createMemo(() => title.promise);
    return (
      <ScreenBaseCompact
        screenId="space"
        breadcrumbs={[{ name: 'Spaces', href: '/' }, { name: name() }]}
        content={() => <p>Space details</p>}
      />
    );
  }
  try {
    renderWithI18n(() => (
      <ThemeProvider>
        <Loading fallback={<p>Opening</p>}>
          <Screen />
        </Loading>
      </ThemeProvider>
    ));
    title.resolve('Chess night');
    expect(await screen.findByText('Space details')).toBeTruthy();
    expect(screen.getByText('Chess night')).toBeTruthy();
    expect(heard).toEqual([]);
  } finally {
    stop();
  }
});
