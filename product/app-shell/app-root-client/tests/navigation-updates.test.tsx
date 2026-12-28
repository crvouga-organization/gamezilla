import { afterEach, expect, mock, test } from 'bun:test';
import { DesignSystemProvider } from '@platform/design-system-client/testing';
import { Resume } from '@platform/ui-semantic-client/semantic-collection';
import { renderBar } from '@product/app-root-client/app-bar-story.example';
import { AppBarView } from '@product/app-root-client/app-bar-view';
import { AppTabBarView } from '@product/app-root-client/app-tab-bar-view';
import {
  STORY_APP_TABS,
  STORY_LONG_APP_TABS,
} from '@product/app-root-client/app-tabs-story.example';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

for (const Bar of [AppBarView, AppTabBarView]) {
  test(`${Bar.name} retains keyboard focus and uses fresh route data when labels change`, () => {
    const [tabs, setTabs] = createSignal(STORY_APP_TABS);
    const select = mock();
    renderChrome(() => (
      <Bar tabs={tabs()} pathname="/search" onSelect={select} />
    ));
    const search = screen.getByRole('button', { name: 'Search' });
    search.focus();
    setTabs(STORY_LONG_APP_TABS);
    flush();
    expect(document.activeElement === search).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Search and everything else' })
    ).toBe(search);
    expect(search.getAttribute('aria-current')).toBe('page');
    fireEvent.click(search);
    expect(select).toHaveBeenCalledWith(STORY_LONG_APP_TABS[1]);
  });

  test.each([true, false])(
    `${Bar.name} reselection respects reduced motion (%s) and preserves hidden scroll positions`,
    (reduced) => {
      renderChrome(() => (
        <DesignSystemProvider reducedMotion={reduced}>
          <Bar tabs={STORY_APP_TABS} pathname="/" onSelect={() => undefined} />
        </DesignSystemProvider>
      ));
      const nav = screen.getByRole('navigation');
      const pane = document.createElement('div');
      pane.dataset['tabActive'] = 'true';
      pane.dataset['tabPane'] = '/';
      nav.before(pane);
      const visible = document.createElement('div');
      visible.className = 'scroll';
      const hidden = document.createElement('div');
      hidden.dataset['tabActive'] = 'false';
      hidden.hidden = true;
      const saved = document.createElement('div');
      saved.className = 'scroll';
      hidden.append(saved);
      pane.append(visible, hidden);
      visible.scrollTop = 20;
      saved.scrollTop = 40;
      visible.scrollTo = mock();
      saved.scrollTo = mock();
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
      expect(visible.scrollTo).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Spaces' }));
      expect(visible.scrollTo).toHaveBeenCalledWith({
        top: 0,
        behavior: reduced ? 'instant' : 'smooth',
      });
      expect(saved.scrollTo).not.toHaveBeenCalled();
    }
  );
}

test.each([
  [1279, 800, 'unreachable'],
  [1440, 844, 'connected'],
  [1920, 1080, 'connected'],
] as const)(
  'a minimized space publishes a single desktop return control at %dx%d (%s)',
  async (width, height, cause) => {
    const open = mock();
    const reconnecting = cause === 'unreachable';
    const label = reconnecting
      ? 'Return to Chess, reconnecting'
      : 'Return to Chess, your turn';
    renderChrome(
      () =>
        renderBar(
          {
            tabs: reconnecting ? STORY_LONG_APP_TABS : STORY_APP_TABS,
            pathname: '/',
            onSelect: () => undefined,
          },
          cause,
          () => (
            <Resume
              title="Chess"
              detail={reconnecting ? 'reconnecting' : 'your turn'}
              status={reconnecting ? 'reconnecting' : 'live'}
              label={label}
              open={open}
            />
          )
        ),
      { width, height }
    );
    const banner = await screen.findByRole('banner');
    const resume = await within(banner).findByRole('button', { name: label });
    expect(screen.getAllByRole('button', { name: label })).toHaveLength(1);
    expect(resume.getAttribute('data-placement')).toBe('bar');
    fireEvent.click(resume);
    expect(open).toHaveBeenCalledTimes(1);
  }
);
