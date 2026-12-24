import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createSignal, flush } from 'solid-js';
import { Entry } from '../src/semantic-collection';
import { TaskContext } from './task-context';

test.each([320, 1440])(
  'router and link share the live destination at width %d',
  (width) => {
    const [href, setHref] = createSignal('/account');
    const routes: string[] = [];
    const view = renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width, height: 800 }}>
        <Entry
          behavior="visit"
          title="Settings"
          href={href()}
          navigate={(url) => routes.push(url)}
        />
      </TaskContext>
    ));
    try {
      for (const url of ['/account', '/billing']) {
        setHref(url);
        flush();
        const link = view.getByRole('link', { name: 'Settings' });
        expect(link.getAttribute('href')).toBe(url);
        link.click();
      }
      expect(routes).toEqual(['/account', '/billing']);
    } finally {
      view.unmount();
    }
  }
);

test('losing a capability removes the action and keeps the record', () => {
  const [available, change] = createSignal(false);
  let calls = 0;
  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 760 }}>
      <Entry
        behavior="open"
        title="Invite"
        whenAvailable={available() ? () => calls++ : undefined}
      />
    </TaskContext>
  ));
  try {
    flush();
    expect(view.queryByRole('button')).toBeNull();
    change(true);
    flush();
    view.getByRole('button', { name: 'Invite' }).click();
    expect(calls).toBe(1);
    change(false);
    flush();
    expect(view.queryByRole('button')).toBeNull();
    expect(view.getByText('Invite')).toBeDefined();
  } finally {
    view.unmount();
  }
});
