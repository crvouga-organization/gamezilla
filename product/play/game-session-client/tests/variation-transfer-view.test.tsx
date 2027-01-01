import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ClipboardProvider } from '@platform/device-client/solid';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PRODUCT_NAME } from '@product/product-identity-shared/product-identity';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { createAnalysisLine } from '../src/companion-analysis';
import { VariationTransfer } from '../src/variation-transfer-view';

afterEach(cleanup);

function field(name: string) {
  return screen.getByTestId('companion-line-' + name);
}

function press(name: string) {
  fireEvent.click(field(name));
  flush();
}

function edit(value: string) {
  fireEvent.input(field('input'), { target: { value } });
  flush();
}

function code(...actions: string[]) {
  return PRODUCT_NAME + '/1 ' + JSON.stringify(['trail', 0, 'start', actions]);
}

function mount(
  writeText: (text: string) => Promise<void> = () => Promise.resolve()
) {
  const { clock, timers } = createHarnessClock();
  const restored: number[] = [];
  const played: string[] = [];
  const line = createAnalysisLine(
    {
      viewer: 'white',
      suggest: () => null,
      game: {
        id: 'trail',
        Board: () => null,
        canFlip: false,
        sideLabel: (side) => side,
        endingDescription: (reason) => reason,
      },
      moves: [{ before: 'start', after: 'a', action: 'a', label: 'A' }],
      rules: {
        initial: () => 'start',
        legal: () => ['a', 'b'],
        play: (_, action) => {
          played.push(action);
          if (action !== 'a' && action !== 'b') return null;
          return {
            position: action,
            history: '',
            label: action.toUpperCase(),
            turn: 'black',
            winner: null,
            reason: null,
          };
        },
      },
    },
    0,
    () => null
  );
  if (!line || !line.restore(['a', 'b'])) throw new Error('Missing variation');
  flush();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="task" viewport={{ width: 320, height: 454 }}>
        <ClipboardProvider value={{ writeText }}>
          <VariationTransfer
            line={line}
            restore={(entry) => {
              restored.push(entry.index);
              return line.restore(entry);
            }}
          />
        </ClipboardProvider>
      </TaskContext>
    </ClockProvider>
  ));
  expect(screen.queryByTestId('companion-line-code')).toBeNull();
  press('share');
  played.length = 0;
  return { line, restored, played };
}

function copyStatus(status: string) {
  return waitFor(() => {
    flush();
    expect(field('copy').textContent).toBe(status);
  });
}

test('copy failure keeps the code available and retry confirms only the selected line', async () => {
  const first = Promise.withResolvers<void>();
  const writes: string[] = [];
  const { line } = mount((text) => {
    writes.push(text);
    return writes.length === 1 ? first.promise : Promise.resolve();
  });
  const original = code('a', 'b');
  expect(field('code').textContent).toBe(original);
  expect(field('copy').textContent).toBe('Copy line');
  press('copy');
  expect(field('copy').hasAttribute('disabled')).toBe(true);
  first.reject(new Error('Clipboard unavailable'));
  await copyStatus('Copy failed. Retry');
  expect(field('code').textContent).toBe(original);
  press('copy');
  await copyStatus('Line copied');
  expect(writes).toEqual([original, original]);

  line.back();
  flush();
  expect(line.play('a')).toBe(true);
  flush();
  expect(field('copy').textContent).toBe('Copy line');
  expect(field('code').textContent).toBe(code('a', 'a'));
  press('copy');
  await copyStatus('Line copied');
  expect(writes).toEqual([original, original, code('a', 'a')]);
});

test('a late clipboard result never marks a replacement line as copied', async () => {
  const pending = Promise.withResolvers<void>();
  const { line } = mount(() => pending.promise);
  press('copy');
  expect(line.restore(['b'])).toBe(true);
  flush();
  pending.resolve();
  await pending.promise;
  flush();
  expect(field('code').textContent).toBe(code('b'));
  expect(field('copy').textContent).toBe('Copy line');
  expect(field('copy').hasAttribute('disabled')).toBe(false);
});

test('closing transfer keeps a rejected code and the current branch until the player corrects it', () => {
  const { line, restored } = mount();
  const draft = code('b', 'invalid');
  edit(draft);
  press('open');
  const dialog = screen.getByRole('dialog', { name: 'Share or open a line' });
  expect(dialog).toContainElement(field('invalid'));
  fireEvent.keyDown(dialog, { key: 'Escape' });
  flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(restored).toEqual([]);
  expect(line.path().map((move) => move.action)).toEqual(['a', 'b']);
  press('share');
  expect(field('input')).toHaveValue(draft);
  expect(field('invalid')).toBeVisible();
  edit(code('b'));
  press('open');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(line.path().map((move) => move.action)).toEqual(['b']);
  press('share');
  expect(field('input')).toHaveValue('');
  expect(screen.queryByTestId('companion-line-invalid')).toBeNull();
  press('share-close');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('an invalid continuation leaves the selection alone until a corrected code opens', () => {
  const { restored } = mount();
  expect(field('open').hasAttribute('disabled')).toBe(true);
  edit(code('a', 'illegal'));
  press('open');
  expect(field('invalid').textContent).toContain('Your line hasn’t changed.');
  expect(restored).toEqual([]);
  expect(field('code').textContent).toBe(code('a', 'b'));
  edit(code('b', 'a'));
  expect(screen.queryByTestId('companion-line-invalid')).toBeNull();
  press('open');
  expect(restored).toEqual([0]);
  press('share');
  expect(field('code').textContent).toBe(code('b', 'a'));
});

test('opening a shared line plays each action once through the updated share preview', () => {
  const { line, played } = mount();
  const actions = Array.from({ length: 128 }, (_, i) => (i % 2 ? 'a' : 'b'));
  edit(code(...actions));
  press('open');
  expect(played).toHaveLength(actions.length);
  expect(played).toEqual(actions);
  expect(line.path().map((move) => move.action)).toEqual(actions);
  press('share');
  expect(field('code').textContent).toBe(code(...actions));
});
