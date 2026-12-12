import { describe, expect, test } from 'bun:test';
import { ScreenBaseHeader } from '@pkgs/ui-root-client-ts/screen-base-header';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';

describe('ScreenBaseHeader slots', () => {
  test('builds the global chrome once', () => {
    let built = 0;
    function AccountMenu(): JSX.Element {
      built += 1;
      return <span>account</span>;
    }
    const view = render(() => (
      <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
        <ScreenBaseHeader breadcrumbs={[]} globalTrailing={<AccountMenu />} />
      </ThemeProvider>
    ));
    expect(view.getByText('account')).toBeDefined();
    expect(built).toBe(1);
  });

  test('builds the leading content once', () => {
    let built = 0;
    function Mark(): JSX.Element {
      built += 1;
      return <span>mark</span>;
    }
    const view = render(() => (
      <ThemeProvider fixedLayout={{ width: 390, height: 800 }}>
        <ScreenBaseHeader breadcrumbs={[]} leading={<Mark />} />
      </ThemeProvider>
    ));
    expect(view.getByText('mark')).toBeDefined();
    expect(built).toBe(1);
  });
});
