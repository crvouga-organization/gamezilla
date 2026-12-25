import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { activityLocation } from '@pkgs/ui-root-client-ts/layout-props';
import { Resume } from '../src/semantic-collection';
import { Navigation } from '../src/semantic-page';
import { TaskContext } from './task-context';

test.each([
  ['workspace', 'compact', 'dock'],
  ['workspace', 'wide', 'dock'],
  ['application', 'compact', 'dock'],
  ['application', 'wide', 'bar'],
] as const)(
  'activity target follows host %s and mode %s',
  (host, mode, expected) => {
    expect(activityLocation(host, mode)).toBe(expected);
  }
);

test.each([320, 768, 1440])(
  'an independent workspace retains the live activity at width %d',
  (width) => {
    let opened = 0;
    const view = renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width, height: 800 }}>
        <Navigation
          scope="workspace"
          current={() => true}
          routes={[]}
          open={() => {}}
          ongoing={
            <Resume
              title="Chess"
              detail="your turn"
              label="Resume chess"
              open={() => {
                opened++;
              }}
            />
          }
        />
      </TaskContext>
    ));
    try {
      const target = view.getByRole('button', { name: 'Resume chess' });
      target.click();
      expect(opened).toBe(1);
    } finally {
      view.unmount();
    }
  }
);
