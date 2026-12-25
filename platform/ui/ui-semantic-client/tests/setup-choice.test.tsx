import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { flush } from 'solid-js';
import { ChoiceOption, SetupChoice } from '../src/semantic-selection';
import { TaskContext } from './task-context';

for (const [width, placement] of [
  [320, 'sheetBottomEnter'],
  [1280, 'dialogEnter'],
] as const) {
  test(`setup fields share a trigger and open a ${placement} at ${width}px`, () => {
    const view = renderWithI18n(() => (
      <TaskContext viewport={{ width, height: 720 }}>
        <SetupChoice
          label="Mode"
          options={[{ key: 'duel', label: 'Duel' }]}
          value="duel"
          change={() => {}}
          dataSet={{ testid: 'mode' }}
        />
        <SetupChoice
          title="Time"
          label="5 min"
          value="5"
          dataSet={{ testid: 'time' }}
        >
          {(close) => (
            <ChoiceOption
              label="Fast"
              name="Fast"
              selected={false}
              run={close}
              dataSet={{ testid: 'fast' }}
            />
          )}
        </SetupChoice>
      </TaskContext>
    ));
    try {
      flush();
      const mode = view.getByTestId('mode');
      const time = view.getByTestId('time');
      expect(time.className).toBe(mode.className);
      for (const field of [mode, time]) {
        field.click();
        flush();
        if (field === mode) {
          expect(
            document.querySelector('[data-component="Popover"]')
          ).not.toBeNull();
          expect(document.querySelector(`.${placement}`)).toBeNull();
        } else {
          expect(view.getByRole('dialog')).toBeDefined();
          expect(document.querySelector(`.${placement}`)).not.toBeNull();
        }
        (field === mode
          ? view.getByRole('option')
          : view.getByTestId('fast')
        ).click();
        flush();
        expect(view.queryByRole('dialog')).toBeNull();
        expect(field.getAttribute('aria-expanded')).toBe('false');
      }
    } finally {
      view.unmount();
    }
  });
}

for (const width of [320, 1280]) {
  test(`two setup choices share one row at ${width}px`, () => {
    const changes: string[] = [];
    const view = renderWithI18n(() => (
      <TaskContext viewport={{ width, height: 720 }}>
        <SetupChoice
          label="Mode"
          options={[
            { key: 'classic', label: 'Classic' },
            { key: 'hill', label: 'King of the Hill' },
          ]}
          value="hill"
          change={(value) => changes.push(value)}
        />
      </TaskContext>
    ));
    try {
      flush();
      const group = view.getByRole('radiogroup', { name: 'Mode' });
      expect(group.classList.contains('flex-wrap')).toBe(false);
      const hill = view.getByRole('radio', { name: 'King of the Hill' });
      expect(hill.getAttribute('aria-checked')).toBe('true');
      view.getByRole('radio', { name: 'Classic' }).click();
      expect(changes).toEqual(['classic']);
      expect(view.queryByRole('listbox')).toBeNull();
    } finally {
      view.unmount();
    }
  });
}
