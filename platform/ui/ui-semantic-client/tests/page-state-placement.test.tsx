import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { JSX } from '@solidjs/web';
import { Empty, Failure } from '../src/semantic-state';
import { TaskContext } from './task-context';

function centredInItsSpace(
  component: 'ErrorState' | 'EmptyState',
  content: () => JSX.Element
): boolean {
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 800 }}>
      {content()}
    </TaskContext>
  ));
  try {
    const block = view.container.querySelector(
      `[data-component="${component}"]`
    );
    if (block === null) throw new Error(`${component} did not render`);
    return block.classList.contains('justify-center');
  } finally {
    view.unmount();
  }
}

const retry = { onClick: () => undefined };

test("a page's failure starts at the top, where its empty state does", () => {
  const failed = centredInItsSpace('ErrorState', () => (
    <Failure
      scope="page"
      title="Your friends could not be loaded"
      body="Check your connection and try again."
      retry={retry}
    />
  ));
  const empty = centredInItsSpace('EmptyState', () => (
    <Empty
      scope="page"
      title="No friends yet"
      body="Search for people by username."
    />
  ));
  expect(failed).toBe(false);
  expect(empty).toBe(false);
});
