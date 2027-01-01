import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { hrefToPath, TaskContext } from '@platform/ui-semantic-client/testing';
import { DailyPuzzleArchiveScreenView } from '@product/game-puzzle-client/daily-puzzle-archive-screen-view';
import {
  DailyPuzzlesEntryView,
  DailyPuzzlesScreenView,
} from '@product/game-puzzle-client/daily-puzzles-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const streak = { current: 5, best: 12, today: true };
const games = ['Example', 'Second', 'Third', 'Fourth'].map((title, index) => ({
  id: title.toLowerCase(),
  title: `${title} game`,
  number: 22,
  status: index === 0 ? '3 stars · 1:12' : 'Not played yet',
  solved: index === 0,
  run: index === 0 ? 5 : null,
}));

function click(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

function deepLink(visits: string[]): AppRouter {
  const visit: AppRouter['push'] = (href) => visits.push(hrefToPath(href));
  return {
    canGoBack: () => false,
    back: () => {
      throw new Error('No previous page');
    },
    push: visit,
    replace: visit,
  };
}

test.each([320, 390, 768, 1440])(
  'Today and Archive each offer one destination per game at %dpx',
  (width) => {
    const visits: string[] = [];
    renderWithI18n(() => (
      <TaskContext
        viewport={{ width, height: 844 }}
        destination={deepLink(visits)}
      >
        <DailyPuzzlesScreenView
          games={games}
          ready
          streak={streak}
          navigate={(href) => visits.push(href)}
        />
      </TaskContext>
    ));
    for (const game of games) {
      expect(screen.getAllByText(game.title)).toHaveLength(1);
      expect(
        screen.getByTestId(`daily-puzzle-today-${game.id}`)
      ).toHaveAttribute('href', `/daily/${game.id}/22`);
    }
    expect(screen.getByText('Dec 22, 2026')).toBeVisible();
    expect(
      screen.getByRole('tab', { name: 'Today', selected: true })
    ).toBeVisible();
    click('daily-puzzle-today-third');
    click('daily-puzzles-archive');
    expect(
      screen.getByRole('tab', { name: 'Archive', selected: true })
    ).toBeVisible();
    expect(screen.queryByTestId('daily-puzzles-streak')).toBeNull();
    expect(screen.queryByTestId('daily-puzzle-today-example')).toBeNull();
    for (const game of games) {
      expect(screen.getAllByText(game.title)).toHaveLength(1);
      expect(
        screen.getByTestId(`daily-puzzle-archive-${game.id}`)
      ).toHaveAttribute('href', `/daily/${game.id}`);
    }
    click('daily-puzzle-archive-second');
    click('daily-puzzles-today');
    expect(screen.queryByTestId('daily-puzzle-archive-second')).toBeNull();
    const solved = screen.getByTestId('daily-puzzle-today-example');
    expect(solved).toHaveTextContent('No. 22 · 3 stars · 1:12');
    expect(solved).toHaveTextContent('5-day run');
    expect(screen.getByTestId('daily-puzzles-streak')).toHaveTextContent(
      'Best run'
    );
    click('nav-back');
    expect(visits).toEqual(['/daily/third/22', '/daily/second', '/']);
  }
);

test('a new UTC puzzle is shown on return from Archive while results load', () => {
  const [number, setNumber] = createSignal(31);
  const visits: string[] = [];
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 320, height: 568 }}>
      <DailyPuzzlesScreenView
        games={games.map((game) => ({ ...game, number: number() }))}
        ready={false}
        streak={streak}
        navigate={(href) => visits.push(href)}
      />
    </TaskContext>
  ));
  expect(screen.getByText('Dec 31, 2026')).toBeVisible();
  const today = screen.getByRole('tab', { name: 'Today' });
  const archive = screen.getByRole('tab', { name: 'Archive' });
  today.focus();
  fireEvent.keyDown(today, { key: 'ArrowRight' });
  flush();
  expect(archive).toHaveFocus();
  expect(screen.getByTestId('daily-puzzle-archive-fourth')).toBeVisible();
  setNumber(32);
  flush();
  fireEvent.keyDown(archive, { key: 'ArrowLeft' });
  flush();
  expect(today).toHaveFocus();
  expect(screen.getByText('Jan 1, 2027')).toBeVisible();
  click('daily-puzzle-today-fourth');
  expect(visits).toEqual(['/daily/fourth/32']);
});

test.each([390, 1440])(
  'an archive deep link offers earlier days and a way back to Daily Puzzles at %dpx',
  (width) => {
    const visits: string[] = [];
    const navigate = (href: string) => visits.push(href);
    renderWithI18n(() => (
      <TaskContext
        viewport={{ width, height: 844 }}
        destination={deepLink(visits)}
      >
        <DailyPuzzleArchiveScreenView
          game={{ id: 'second', title: 'Second game' }}
          days={[
            {
              number: 21,
              date: 'Dec 21, 2026',
              result: 'Not played yet',
              state: 'open',
            },
          ]}
          navigate={navigate}
        />
      </TaskContext>
    ));
    click('daily-puzzle-day-21');
    click('nav-back');
    expect(visits).toEqual(['/daily/second/21', '/daily']);
  }
);

test.each([false, true])(
  'a returning archive focuses the chosen row when it loads unless focus moved (moved=%s)',
  (moved) => {
    const [ready, setReady] = createSignal(false);
    renderWithI18n(() => (
      <TaskContext
        viewport={{ width: 390, height: 844 }}
        destination={deepLink([])}
      >
        <DailyPuzzleArchiveScreenView
          game={{ id: 'second', title: 'Second game' }}
          days={
            ready()
              ? [22, 21].map((number) => ({
                  number,
                  date: `Dec ${number}, 2026`,
                  result: 'Not played yet',
                  state: 'open' as const,
                }))
              : []
          }
          selected={21}
          navigate={() => undefined}
        />
      </TaskContext>
    ));
    const back = screen.getByTestId('nav-back');
    if (moved) back.focus();
    setReady(true);
    flush();
    const selected = screen.getByTestId('daily-puzzle-day-21');
    expect(selected).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('daily-puzzle-day-22')).not.toHaveAttribute(
      'aria-current'
    );
    expect(moved ? back : selected).toHaveFocus();
  }
);

test('the Daily Puzzles entry opens the cross-game hub', () => {
  const visits: string[] = [];
  renderWithI18n(() => (
    <TaskContext viewport={{ width: 320, height: 568 }}>
      <DailyPuzzlesEntryView
        streak={streak}
        navigate={(href) => visits.push(href)}
      />
    </TaskContext>
  ));
  fireEvent.click(screen.getByRole('link', { name: /Daily Puzzles/ }));
  expect(visits).toEqual(['/daily']);
});
