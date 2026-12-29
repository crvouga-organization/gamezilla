import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { flush } from 'solid-js';
import type { ChoicePurpose } from '../src/interaction-policy';
import {
  Choice,
  type ChoiceArtwork,
  ChoiceOption,
  SetupChoice,
} from '../src/semantic-selection';
import { TaskContext } from './task-context';

function renderFields(width: number) {
  return renderWithI18n(() => (
    <TaskContext viewport={{ width, height: 720 }}>
      <SetupChoice
        help={<button type="button">About modes</button>}
        label="Mode"
        options={[{ key: 'duel', label: 'Duel' }]}
        value="duel"
        change={() => {}}
        dataSet={{ testid: 'mode' }}
      />
      <SetupChoice
        help={<button type="button">About time</button>}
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
}

for (const [width, placement] of [
  [320, 'sheetBottomEnter'],
  [1280, 'dialogEnter'],
] as const) {
  test(`setup fields share a trigger and open a ${placement} at ${width}px`, () => {
    const view = renderFields(width);
    try {
      flush();
      const mode = view.getByTestId('mode');
      const time = view.getByTestId('time');
      expect(view.getByText('Time').closest('[hidden]')).toBeNull();
      expect(view.getByRole('button', { name: 'Mode Duel' })).toBe(mode);
      expect(view.getByRole('button', { name: 'Time 5 min' })).toBe(time);
      expect(time.className).toBe(mode.className);
      for (const field of [mode, time]) {
        const help = view.getByRole('button', {
          name: field === mode ? 'About modes' : 'About time',
        });
        expect(help.closest('label, button button')).toBeNull();
        help.click();
        flush();
        expect(field.getAttribute('aria-expanded')).toBe('false');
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
          help={<button type="button">About modes</button>}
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
      expect(
        view.getByRole('button', { name: 'About modes' }).previousElementSibling
          ?.textContent
      ).toBe('Mode');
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

const CLOCKS = ['Untimed', '3 + 2', '5 min', '10 min', 'Custom'].map(
  (label) => ({ key: label, label })
);

for (const width of [320, 1280]) {
  test(`five short setup choices are all in view at ${width}px`, () => {
    const changes: string[] = [];
    const view = renderWithI18n(() => (
      <TaskContext viewport={{ width, height: 720 }}>
        <SetupChoice
          label="Time control"
          options={CLOCKS}
          value="5 min"
          change={(value) => changes.push(value)}
          dataSet={{ testid: 'time' }}
        />
      </TaskContext>
    ));
    try {
      flush();
      const group = view.getByRole('radiogroup', { name: 'Time control' });
      expect(view.getByTestId('time').getAttribute('data-value')).toBe('5 min');
      expect(group.classList.contains('flex-wrap')).toBe(true);
      expect(view.getAllByRole('radio').map((it) => it.textContent)).toEqual(
        CLOCKS.map(({ label }) => label)
      );
      expect(
        view.getByRole('radio', { name: '5 min' }).getAttribute('aria-checked')
      ).toBe('true');
      view.getByRole('radio', { name: 'Custom' }).click();
      expect(changes).toEqual(['Custom']);
    } finally {
      view.unmount();
    }
  });
}

test('handing a seat to someone takes a press in a list, however few the answers', () => {
  const view = renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <SetupChoice
        purpose="assignment"
        label="Who plays Black"
        options={[
          { key: 'me', label: 'Me' },
          { key: 'open', label: 'Open seat' },
        ]}
        value="open"
        change={() => {}}
        dataSet={{ testid: 'holder' }}
      />
    </TaskContext>
  ));
  try {
    flush();
    expect(view.queryByRole('radiogroup')).toBeNull();
    view.getByTestId('holder').click();
    flush();
    expect(view.getAllByRole('option')).toHaveLength(2);
  } finally {
    view.unmount();
  }
});

for (const count of [2, 3, 7]) {
  for (const complete of [true, false]) {
    test(`setup artwork covers all or none of ${count} choices (complete: ${complete})`, () => {
      const options = Array.from({ length: count }, (_, index) => ({
        key: String(index),
        label: 'Map ' + String(index),
        art:
          complete || index !== 1
            ? { lines: 'M4 4h24', accent: 'M6 6h8v8H6z' }
            : undefined,
      }));
      const view = renderWithI18n(() => (
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <SetupChoice
            label="Map"
            options={options}
            value="0"
            change={() => {}}
            dataSet={{ testid: 'maps' }}
          />
        </TaskContext>
      ));
      try {
        flush();
        const trigger = view.getByTestId('maps');
        const marks = (element: Element) =>
          element.querySelectorAll('[data-choice-art][aria-hidden="true"]');
        const listed = count > 6;
        if (listed) {
          expect(marks(trigger)).toHaveLength(complete ? 1 : 0);
          trigger.click();
          flush();
        }
        const items = view.getAllByRole(listed ? 'option' : 'radio');
        expect(items).toHaveLength(count);
        for (const item of items) {
          expect(marks(item)).toHaveLength(complete ? 1 : 0);
        }
        if (listed) expect(marks(trigger)).toHaveLength(complete ? 1 : 0);
      } finally {
        view.unmount();
      }
    });
  }
}

const WINDOWS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
] as const;
const PICTURE = null;
const ART = { lines: 'M4 4h24', accent: 'M6 6h8v8H6z' };

function standsOnScreen(
  labels: readonly (string | typeof PICTURE)[],
  art?: ChoiceArtwork
) {
  return WINDOWS.map((viewport) => {
    const view = renderWithI18n(() => (
      <TaskContext viewport={viewport}>
        <SetupChoice
          label="Setting"
          options={labels.map((label, index) => ({
            key: String(index),
            label: label ?? <i />,
            art,
          }))}
          value="0"
          change={() => {}}
        />
      </TaskContext>
    ));
    try {
      flush();
      return view.queryByRole('radiogroup') !== null;
    } finally {
      view.unmount();
    }
  });
}

const EVERYWHERE = WINDOWS.map(() => true);
const NOWHERE = WINDOWS.map(() => false);

// regression: few-short-choices-behind-a-list
test('few short answers stand side by side in every window', () => {
  for (const labels of [
    ['Classic', 'King of the Hill with a long name'],
    ['Easy', 'Medium', 'Hard'],
    ['Untimed', '3 + 2', '5 min', '10 min', 'Custom'],
    ['Any clock', 'Untimed', '3 + 2', '5 min', '10 min', 'Custom'],
    ['7×6 · Connect 4', '8×7 · Connect 4', '9×7 · Connect 5'],
    [PICTURE, PICTURE],
  ])
    expect(standsOnScreen(labels)).toEqual(EVERYWHERE);
  expect(standsOnScreen(['Round robin', 'Arena', 'Swiss'], ART)).toEqual(
    EVERYWHERE
  );
});

test('many, long or unmeasurable answers wait in a list', () => {
  for (const labels of [
    [],
    ['Only one'],
    ['1', '2', '3', '4', '5', '6', '7'],
    ['Reach the far edge', 'Reach the hill', 'Reach the opposite row'],
    ['Short', 'An answer far too long for one row of a phone', 'Hard'],
    [PICTURE, PICTURE, PICTURE],
  ])
    expect(standsOnScreen(labels)).toEqual(NOWHERE);
  expect(
    standsOnScreen(['Classic', 'King of the Hill', 'Chess960'], ART)
  ).toEqual(NOWHERE);
});

function sharesOneSwitch(purpose: ChoicePurpose, labels: readonly string[]) {
  const view = renderWithI18n(() => (
    <TaskContext viewport={{ width: 320, height: 568 }}>
      <Choice
        purpose={purpose}
        accessibleName="Preference"
        options={labels.map((label, index) => ({ key: String(index), label }))}
        value="0"
        change={() => {}}
      />
    </TaskContext>
  ));
  try {
    flush();
    expect(view.queryAllByRole('radio').map((it) => it.textContent)).toEqual([
      ...labels,
    ]);
    return (
      view.container.querySelector('[data-component="SegmentedControl"]') !==
      null
    );
  } finally {
    view.unmount();
  }
}

test('only a few answers of a preference or a sort share one switch', () => {
  for (const count of [0, 1, 2, 4, 5, 9]) {
    const labels = Array.from({ length: count }, () => 'Newest');
    for (const purpose of ['preference', 'sort'] as const)
      expect(sharesOneSwitch(purpose, labels)).toBe(count > 0 && count <= 4);
    for (const purpose of ['mode', 'classification'] as const)
      expect(sharesOneSwitch(purpose, labels)).toBe(false);
  }
});

// regression: segment-label-broken-inside-a-word
test('a switch holds only labels whose words stay whole on a phone', () => {
  for (const labels of [
    ['Easy', 'Medium', 'Hard'],
    ['Automatic', 'Regular', 'Large'],
    ['Never', 'Before passing', 'Words and passing'],
    ['Newest first', 'Oldest first'],
  ])
    expect(sharesOneSwitch('preference', labels)).toBe(true);
  for (const labels of [
    ['Paper', 'Tournament green', 'Walnut', 'Ocean'],
    ['Carved', 'Neo', 'Classic', 'High contrast'],
  ])
    expect(sharesOneSwitch('preference', labels)).toBe(false);
});
