import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import type { AppRouter } from '@pkgs/ui-root-client-ts/app-router';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { Failure, Loading, Restriction } from '../src/semantic-state';
import { TaskContext } from './task-context';

function mount(content: () => JSX.Element, destination?: AppRouter) {
  const view = renderWithI18n(() => (
    <TaskContext
      scope="content"
      viewport={{ width: 390, height: 844 }}
      destination={destination}
    >
      {content()}
    </TaskContext>
  ));
  flush();
  return view;
}

test('a dead end with one way out shows it as the primary action', () => {
  let left = 0;
  const view = mount(() => (
    <Failure
      scope="page"
      title="This game can’t be played online"
      body="Open Spaces and pick a game there."
      next={{ label: 'Go to Spaces', onClick: () => left++ }}
    />
  ));
  try {
    const way = view.getByRole('button', { name: 'Go to Spaces' });
    expect(way.getAttribute('data-face')).toBe('primary');
    expect(view.queryByRole('button', { name: 'Retry' })).toBeNull();
    way.click();
    expect(left).toBe(1);
  } finally {
    view.unmount();
  }
});

test('a denied page with no permitted action still offers the way back', () => {
  const visits: string[] = [];
  const router: AppRouter = {
    push: () => undefined,
    replace: (href) => visits.push(String(href)),
    back: () => visits.push('back'),
    canGoBack: () => false,
  };
  const view = mount(
    () => (
      <Restriction
        denial={{
          subject: 'permission',
          title: 'Only the puzzle team can load puzzles',
          dataSet: { testid: 'denial' },
        }}
      />
    ),
    router
  );
  try {
    view.getByRole('button', { name: 'Go back' }).click();
    expect(visits).toEqual(['/']);
  } finally {
    view.unmount();
  }
});

test('a denial inside a task leaves the way forward to the task', () => {
  const view = mount(() => (
    <Restriction
      scope="task"
      denial={{
        subject: 'permission',
        title: 'Export needs a connection',
        dataSet: { testid: 'denial' },
      }}
    />
  ));
  try {
    expect(view.queryByRole('button')).toBeNull();
  } finally {
    view.unmount();
  }
});

test('a list that is coming waits in the shape of its rows and says so', () => {
  const view = mount(() => (
    <Loading scope="page" awaiting="list" caption="Loading your devices…" />
  ));
  try {
    const status = view.getByRole('status');
    expect(status.textContent).toContain('Loading your devices…');
    expect(
      status.querySelectorAll('[data-placeholder]').length
    ).toBeGreaterThan(3);
    expect(status.querySelector('[aria-hidden="true"]')).not.toBeNull();
  } finally {
    view.unmount();
  }
});
