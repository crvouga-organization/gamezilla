import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { StudyMarkEditor } from '../src/study-mark-editor';

function editor(initial: readonly string[] = []) {
  const { clock, timers } = createHarnessClock();
  const [marks, setMarks] = createSignal(initial);
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <StudyMarkEditor marks={marks()} onChange={setMarks} />
      </TaskContext>
    </ClockProvider>
  ));
  const button = (name: string) => view.getByRole('button', { name });
  const click = (name: string) => fireEvent.click(button(name));
  const choose = (name: string) =>
    fireEvent.click(view.getByRole('radio', { name }));
  const picker = (field: string) =>
    view.getByRole('button', { name: new RegExp(`^${field} `) });
  const square = (field: string, name: string) => {
    fireEvent.click(picker(field));
    fireEvent.click(view.getByRole('option', { name }));
  };
  return { view, marks, button, click, choose, picker, square };
}

test('search for a square and add a highlight by keyboard only after opting in', () => {
  const { view, marks, button, click, picker } = editor();
  try {
    expect(button('Board markings')).toHaveAttribute('aria-expanded', 'false');
    expect(view.queryByRole('button', { name: 'Square' })).toBeNull();
    click('Board markings');
    expect(button('Board markings')).toHaveAttribute('aria-expanded', 'true');
    expect(button('Add highlight')).toBeDisabled();
    fireEvent.click(picker('Square'));
    fireEvent.input(view.getByRole('searchbox'), { target: { value: 'e4' } });
    const option = view.getByRole('option', { name: 'e4' });
    option.focus();
    fireEvent.keyDown(option, { key: 'Enter' });
    expect(marks()).toEqual([]);
    click('Add highlight');
    expect(marks()).toEqual(['Ge4']);
    expect(button('Add highlight')).toBeDisabled();
    click('Board markings');
    click('Board markings');
    expect(view.getByText('Green highlight on e4')).toBeVisible();
    click('Remove Green highlight on e4');
    expect(marks()).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('arrows require two distinct squares and preserve other markings until cleared', () => {
  const { view, marks, button, click, choose, square } = editor([
    'Yb2',
    'Bh8g7',
  ]);
  try {
    click('Board markings');
    choose('Arrow');
    choose('Red');
    square('From', 'a1');
    expect(button('Add arrow')).toBeDisabled();
    square('To', 'a1');
    expect(view.getByText('Choose two different squares.')).toBeVisible();
    expect(button('Add arrow')).toBeDisabled();
    square('To', 'a4');
    click('Add arrow');
    expect(marks()).toEqual(['Yb2', 'Bh8g7', 'Ra1a4']);
    expect(button('Add arrow')).toBeDisabled();
    expect(view.getByText('Red arrow from a1 to a4')).toBeVisible();
    click('Remove Red arrow from a1 to a4');
    expect(marks()).toEqual(['Yb2', 'Bh8g7']);
    expect(button('Remove Blue arrow from h8 to g7')).toBeVisible();
    expect(button('Remove Yellow highlight on b2')).toBeVisible();
    click('Clear markings');
    expect(marks()).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('a full move accepts a new marking only after one is removed', () => {
  const full = Array.from('abcdefgh').flatMap((file) => [
    'G' + file + '1',
    'G' + file + '2',
  ]);
  const { view, marks, button, click, square } = editor(full);
  try {
    click('Board markings');
    square('Square', 'e4');
    expect(button('Add highlight')).toBeDisabled();
    expect(view.getByText(/The limit is 16/)).toBeVisible();
    click('Remove Green highlight on a1');
    click('Add highlight');
    expect(marks()).toEqual([...full.slice(1), 'Ge4']);
  } finally {
    view.unmount();
  }
});

test('recoloring a full diagram changes only the matching shape', () => {
  const full = Array.from('abcdefgh').flatMap((file) => [
    'G' + file + '1',
    'G' + file + '1' + file + '2',
  ]);
  const { view, marks, click, choose, square } = editor(full);
  try {
    click('Board markings');
    choose('Blue');
    square('Square', 'a1');
    click('Change color');
    expect(marks()).toEqual(['Ba1', ...full.slice(1)]);
    choose('Arrow');
    square('To', 'a2');
    click('Change color');
    expect(marks()).toEqual(['Ba1', 'Ba1a2', ...full.slice(2)]);
  } finally {
    view.unmount();
  }
});
