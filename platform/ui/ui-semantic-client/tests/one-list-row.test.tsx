import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { portraitPolicy } from '../src/content-policy';
import { Collection } from '../src/semantic-collection';
import {
  PreferenceSelection,
  PreferenceToggle,
} from '../src/semantic-selection';
import { TaskContext } from './task-context';

test('a person in a list row is the same 40px avatar in every list', () => {
  for (const purpose of [
    'directory',
    'candidate',
    'requester',
    'observer',
    'notification',
    'owner',
    'player',
  ] as const) {
    expect([purpose, portraitPolicy(purpose)]).toEqual([purpose, 'md']);
  }
});

test.each([390, 1440])(
  'a switch and a dropdown preference are both settings rows at width %d',
  (width) => {
    const view = renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width, height: 800 }}>
        <Collection scope="topic" title="Interactions">
          <PreferenceToggle
            title="Discoverable in search"
            description="Find me by username."
            value={false}
            change={() => undefined}
          />
          <PreferenceSelection<'everyone' | 'nobody'>
            title="Friend requests"
            description="Who can send you one."
            value="everyone"
            change={() => undefined}
            options={[
              { value: 'everyone', label: 'Everyone' },
              { value: 'nobody', label: 'Nobody' },
            ]}
          />
        </Collection>
      </TaskContext>
    ));
    try {
      const rows = view.container.querySelectorAll(
        '[data-component="MenuRow"]'
      );
      expect(rows.length).toBe(2);
      const dropdown = view.getByRole('button', {
        name: 'Friend requests Everyone',
      });
      const title = view.getByText('Friend requests', {
        selector: '.textRowTitle',
      });
      expect(title.parentElement?.contains(dropdown)).toBe(true);
      expect(view.container.querySelector('[data-component="Card"]')).toBe(
        null
      );
    } finally {
      view.unmount();
    }
  }
);
