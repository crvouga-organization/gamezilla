import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { notebookKey, type SavedVariation } from '../src/analysis-notebook';
import { AnalysisNotebook } from '../src/analysis-notebook-view';
import { createAnalysisLine } from '../src/companion-analysis';
import { usePracticeBook } from '../src/notebook-progress';

afterEach(cleanup);

function mount(kv?: KvImplInMemory) {
  const { clock, timers } = createHarnessClock();
  const line = createAnalysisLine(
    {
      notebook: { owner: 'alice', record: 'one' },
      viewer: 'white',
      suggest: () => null,
      game: {
        id: 'trail',
        Board: () => null,
        canFlip: false,
        sideLabel: (side) => side,
        endingDescription: (reason) => reason,
      },
      moves: [{ before: 'start', after: 'a', label: 'A' }],
      rules: {
        initial: () => 'start',
        legal: () => ['a', 'b'],
        play: (_before, action) => ({
          position: action,
          history: '',
          label: action.toUpperCase(),
          turn: 'black',
          winner: null,
          reason: null,
        }),
      },
    },
    0,
    () => null
  );
  if (!line || !line.play('b')) throw new Error('Missing variation');
  flush();
  const Notebook = () => {
    const book = usePracticeBook(line);
    return <AnalysisNotebook book={book} line={line} restore={line.restore} />;
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="task" viewport={{ width: 320, height: 454 }}>
        {kv ? (
          <KvProvider value={kv}>
            <Notebook />
          </KvProvider>
        ) : (
          <Notebook />
        )}
      </TaskContext>
    </ClockProvider>
  ));
  return { line, clock, close: view.unmount };
}

function press(button: HTMLElement) {
  fireEvent.click(button);
  flush();
}

function button(name: string) {
  return screen.getByTestId('companion-line-' + name);
}

function untilText(text: string) {
  return waitFor(
    () => {
      flush();
      expect(document.body.textContent).toContain(text);
    },
    { interval: 1 }
  );
}

async function save(kv: KvImplInMemory) {
  const view = mount(kv);
  await untilText('Save line on this device');
  press(button('save'));
  await untilText('Saved lines (1)');
  return view;
}

function review(due: number) {
  return { due, last: 0, streak: 1, misses: 0 };
}

async function mountSaved(
  lines: Pick<SavedVariation, 'actions' | 'practice'>[]
) {
  const kv = new KvImplInMemory();
  const scope = JSON.stringify(['alice', 'one']);
  await kv.put(notebookKey(scope), {
    [asKeyword('game.analysis/variations')]: {
      [scope]: lines.map((line) => ({ index: 0, before: 'start', ...line })),
    },
  });
  const view = mount(kv);
  await untilText('Saved lines (' + lines.length + ')');
  return view;
}

function previews() {
  return screen
    .getAllByTestId('companion-line-restore')
    .map((row) => row.textContent);
}

test('without device storage sharing stays available and saved line controls stay hidden', () => {
  mount();
  expect(button('share')).toBeEnabled();
  expect(screen.queryByTestId('companion-line-save')).toBeNull();
  expect(screen.queryByTestId('companion-line-saved')).toBeNull();
  expect(document.body.textContent).not.toContain('Couldn’t read saved lines');
});

test('the notebook keeps due and search filters while the board stays on the selected move', async () => {
  const { line } = await mountSaved([
    { actions: ['a'], practice: { white: review(0) } },
    { actions: ['a', 'b'], practice: { black: review(0) } },
    { actions: ['b'] },
  ]);
  expect(button('saved')).toHaveAttribute('aria-haspopup', 'dialog');
  expect(screen.queryByTestId('companion-line-search')).toBeNull();
  expect(screen.queryByTestId('companion-note-edit')).toBeNull();
  press(button('saved'));
  const dialog = screen.getByRole('dialog', { name: 'Notebook' });
  expect(dialog).toContainElement(button('due'));
  expect(dialog).toContainElement(screen.getByTestId('companion-note-edit'));
  press(button('due'));
  fireEvent.input(screen.getByLabelText('Search saved lines'), {
    target: { value: 'B' },
  });
  flush();
  expect(previews()).toEqual(['A · B']);
  fireEvent.keyDown(dialog, { key: 'Escape' });
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(line.path().map((move) => move.action)).toEqual(['b']);
  press(button('saved'));
  expect(button('due')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('Search saved lines')).toHaveValue('B');
  expect(previews()).toEqual(['A · B']);
  press(button('restore'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(line.path().map((move) => move.action)).toEqual(['a', 'b']);
});

test('Due now counts lines once across seats and keeps saved order at the next deadline', async () => {
  const { clock, close } = await mountSaved([
    {
      actions: ['a', 'b'],
      practice: { white: review(150), black: review(50) },
    },
    { actions: ['b', 'b'], practice: { white: review(0), black: review(0) } },
    { actions: ['a'] },
    { actions: ['a', 'a'], practice: { white: review(0) } },
  ]);
  press(button('saved'));
  expect(button('due').textContent).toBe('Due now (2)');
  press(button('due'));
  expect(button('due').getAttribute('aria-pressed')).toBe('true');
  expect(previews()).toEqual(['B · B', 'A · A']);
  expect(document.body.textContent).toContain('white · Review now');
  expect(document.body.textContent).toContain('black · Review now');
  clock.advance(49);
  flush();
  expect(button('due').textContent).toBe('Due now (2)');
  clock.advance(1);
  flush();
  expect(button('due').textContent).toBe('Due now (3)');
  expect(previews()).toEqual(['A · B', 'B · B', 'A · A']);
  press(button('due'));
  expect(button('due').getAttribute('aria-pressed')).toBe('false');
  expect(previews()).toEqual(['A · B', 'B · B', 'A', 'A · A']);
  close();
  expect(clock.pendingOneShotCount()).toBe(0);
});

test('removing the only due line returns to all lines without reapplying the filter later', async () => {
  const { line, clock } = await mountSaved([
    { actions: ['a'] },
    { actions: ['a', 'b'], practice: { black: review(0) } },
    { actions: ['b', 'a'], practice: { white: review(200) } },
  ]);
  press(button('saved'));
  press(button('due'));
  press(button('restore'));
  expect(line.variation().map((move) => move.action)).toEqual(['a', 'b']);
  press(button('saved'));
  press(button('remove'));
  press(button('confirm'));
  await untilText('Saved lines (2)');
  expect(button('due').textContent).toBe('Due now (0)');
  expect(button('due')).toBeDisabled();
  expect(button('due').getAttribute('aria-pressed')).toBe('false');
  expect(previews()).toEqual(['A', 'B · A']);
  clock.advance(200);
  flush();
  expect(button('due').textContent).toBe('Due now (1)');
  expect(previews()).toEqual(['A', 'B · A']);
  press(button('due'));
  expect(previews()).toEqual(['B · A']);
});

test('cancelling a failed removal leaves the saved line intact and no retry can delete it', async () => {
  const kv = new KvImplInMemory();
  const view = await save(kv);
  press(button('saved'));
  press(button('remove'));
  kv.armFault(new Error('Storage busy'));
  press(button('confirm'));
  await untilText('Couldn’t update saved lines');
  expect(button('confirm').textContent).toContain('Remove from this device');
  press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByTestId('companion-line-confirm')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  expect(button('restore').textContent).toBe('B');
  view.close();
  mount(kv);
  await untilText('Saved lines (1)');
  press(button('saved'));
  expect(button('restore').textContent).toBe('B');
  press(button('remove'));
  press(button('confirm'));
  await untilText('Save line on this device');
  expect(screen.queryByTestId('companion-line-saved')).toBeNull();
});

test('retrying a failed read loads the saved line before enabling edits', async () => {
  const kv = new KvImplInMemory();
  (await save(kv)).close();
  kv.armFault(new Error('Read failed'));
  mount(kv);
  await untilText('Couldn’t read saved lines');
  expect(screen.queryByTestId('companion-line-save')).toBeNull();
  press(screen.getByRole('button', { name: 'Try again' }));
  await untilText('Saved lines (1)');
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  press(button('saved'));
  expect(button('restore').textContent).toBe('B');
});

test('after a failed save a fresh save uses the current variation', async () => {
  const kv = new KvImplInMemory();
  const { line } = mount(kv);
  await untilText('Save line on this device');
  kv.armFault(new Error('Storage full'));
  press(button('save'));
  await untilText('Couldn’t update saved lines');
  expect(screen.queryByTestId('companion-line-saved')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  line.reset();
  flush();
  expect(line.play('a')).toBe(true);
  flush();
  press(button('save'));
  await untilText('Saved lines (1)');
  press(button('saved'));
  expect(button('restore').textContent).toBe('A');
});

test('saved lines with identical previews expand independently before choosing a continuation', async () => {
  const { line } = mount(new KvImplInMemory());
  const opening = ['a', 'b', 'a', 'b', 'a', 'b'];
  const preview = 'A · B · A · B · A · B';
  await untilText('Save line on this device');
  for (const [index, extra] of [[], ['a'], ['b']].entries()) {
    expect(line.restore([...opening, ...extra])).toBe(true);
    flush();
    press(button('save'));
    await untilText('Saved lines (' + (index + 1) + ')');
  }
  press(button('saved'));
  const rows = screen.getAllByTestId('companion-line-restore');
  expect(rows.map((row) => row.textContent)).toEqual([
    preview,
    preview + ' …',
    preview + ' …',
  ]);
  const toggles = screen.getAllByRole('button', { name: 'Show all moves' });
  expect(toggles).toHaveLength(2);
  expect(screen.queryByTestId('companion-line-moves')).toBeNull();
  for (const [index, toggle] of toggles.entries()) {
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    press(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const target = toggle.getAttribute('aria-controls');
    if (!target) throw new Error('Missing full line target');
    expect(document.getElementById(target)?.textContent).toBe(
      preview + (index === 0 ? ' · A' : ' · B')
    );
  }
  expect(screen.getAllByRole('button', { name: 'Hide moves' })).toHaveLength(2);
  const second = toggles[1];
  const choose = rows[1];
  if (!second || !choose) throw new Error('Missing saved line controls');
  press(second);
  expect(second.getAttribute('aria-expanded')).toBe('false');
  expect(button('moves').textContent).toBe(preview + ' · A');
  expect(line.position()).toBe('b');
  press(choose);
  expect(line.variation().map((move) => move.action)).toEqual([
    ...opening,
    'a',
  ]);
});
