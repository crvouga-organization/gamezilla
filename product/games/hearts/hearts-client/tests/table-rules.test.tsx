import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { GameFrameOptions } from '@product/game-session-client/game-frame-table.example';
import { heartsFrame } from '@product/hearts-client/hearts-frame';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderBoard } from './render';

afterEach(cleanup);

const setup = present(heartsRules.configuration, 'Hearts table options');

function renderRules({
  editable = true,
  width = 390,
  initial = heartsRules.initial(),
  split = false,
} = {}) {
  const [position, setPosition] = createSignal(initial);
  const sent: string[] = [];
  const apply = async (choice: string) => {
    sent.push(choice);
    setPosition(present(setup.apply(position(), choice), 'valid table rule'));
  };
  const fields = (options: typeof heartsFrame.options) => (
    <GameFrameOptions
      options={options}
      position={position()}
      editable={editable}
      apply={apply}
    />
  );
  const groups = heartsFrame.options;
  renderBoard(
    () => split ? <>{fields(groups.slice(0, 1))}{fields(groups.slice(1))}</> : fields(groups),
    { width, height: 844 }
  );
  return { position, setPosition, sent };
}

function option(id: string) {
  return screen.getByTestId(`game-session-option-${id}`);
}

function customize() {
  return screen.getByRole('button', { name: /Customize rules/ });
}

for (const width of [320, 390, 1440]) {
  test(`at ${width}px Classic needs no edits and all formats are available before customization`, () => {
    const table = renderRules({ width });
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(option('format-classic').getAttribute('aria-checked')).toBe('true');
    expect(customize().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(table.sent).toEqual([]);
    expect(table.position()).toBe(heartsRules.initial());
    fireEvent.click(option('format-quick'));
    expect(table.sent).toEqual(['quick']);
    expect(heartsFrame.target?.(table.position())).toBe('Quick · Play to 50');
    expect(customize().getAttribute('aria-expanded')).toBe('false');
  });
}

test('a friend table keeps edits visible when collapsed and restores the current preset', async () => {
  const table = renderRules({ split: true });
  fireEvent.click(option('format-quick'));
  fireEvent.click(customize());
  expect(screen.getByRole('heading', { name: 'Scoring' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Passing and play' })).toBeTruthy();
  fireEvent.click(option('jack-on'));
  fireEvent.click(option('target-increase'));
  fireEvent.click(customize());
  expect(option('format-quick').textContent).not.toContain('50');
  const summary = screen.getByTestId('game-session-rule-changes');
  expect(summary.textContent).toContain('Jack of diamonds −10');
  expect(summary.textContent).toContain('Play to 51');
  expect(table.sent).toEqual(['quick', 'jd:on', 'g51']);
  fireEvent.click(screen.getByRole('button', { name: 'Restore preset' }));
  await screen.findByText('Quick · 50');
  expect(table.position()).toBe(setup.apply(heartsRules.initial(), 'quick'));
  expect(screen.queryByTestId('game-session-rule-changes')).toBeNull();
});

test('a single deal has no target and turning off passing hides the saved pass count', async () => {
  const table = renderRules();
  fireEvent.click(customize());
  fireEvent.click(option('pass-count-decrease'));
  fireEvent.click(option('passing-none'));
  fireEvent.click(option('format-single'));
  expect(screen.queryByRole('spinbutton')).toBeNull();
  const summary = () => screen.getByTestId('game-session-rule-changes').textContent;
  expect(summary()).toBe('No passing');
  await Promise.resolve();
  fireEvent.click(option('passing-cycle'));
  fireEvent.click(option('format-spot'));
  expect(option('pass-count-value').getAttribute('aria-valuenow')).toBe('2');
  expect(option('target-value').getAttribute('aria-valuenow')).toBe('500');
  expect(summary()).toBe('Pass 2 cards');
  expect(table.sent).toEqual(['p2', 'pass:none', 'single', 'pass:cycle', 'spot']);
});

test('guests can inspect every applicable rule and follow changes without editing', () => {
  const table = renderRules({ editable: false });
  table.setPosition('hearts:1:play:0,0,0,0:0::-:spot.g72.p1.jd.msub.sun.np.rot.open');
  flush();
  const summary = screen.getByTestId('game-session-rule-changes');
  expect(summary.textContent).toContain('Play to 72');
  expect(summary.textContent).toContain('No passing');
  expect(summary.textContent).not.toContain('Pass one card');
  expect(screen.queryByText(/500/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /View rules/ }));
  expect(screen.getByText('Omnibus · −10')).toBeTruthy();
  expect(screen.getByText('Rotate each deal')).toBeTruthy();
  expect(screen.queryByText('Cards per pass')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('spinbutton')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Restore preset' })).toBeNull();
  expect(table.sent).toEqual([]);
});
