import { expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createSignal, Loading } from 'solid-js';
import { defenseBank } from '../src/connect-four-defenses';
import { connectFourLesson } from '../src/connect-four-lesson';
import { renderOnDevice, settled } from './render';

async function mountChallenge(id: string) {
  const step = connectFourLesson.find((s) => s.id === id);
  if (!step) throw new Error('Missing challenge ' + id);
  const [position, setPosition] = createSignal(step.initial());
  const [count, setCount] = createSignal(0);
  const [syncKey, setSyncKey] = createSignal(0);
  const [guide, setGuide] = createSignal(false);
  const [readOnly, setReadOnly] = createSignal(false);
  const complete = () => step.reachedGoal?.(position(), count()) ?? false;
  let prompt: string | null | undefined;
  const play = (action: string) => {
    const next = step.play(position(), action, count());
    if (!next) {
      prompt = step.mistakePrompt?.(action, position(), count());
      setSyncKey((key) => key + 1);
      return;
    }
    prompt = step.nextPrompt?.(next, count() + 1);
    setPosition(next);
    setCount((n) => n + 1);
  };
  const view = renderOnDevice({}, () => (
    <Loading fallback={null}>
      <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
        <step.Board
          position={position()}
          moveCount={count()}
          syncKey={syncKey()}
          complete={complete()}
          readOnly={readOnly()}
          showGuide={guide()}
          onAction={play}
          onGuide={() => {}}
          onLeave={() => {}}
        />
      </TaskContext>
    </Loading>
  ));
  await view.findByTestId('practice-board');
  const tap = async (control: string) => {
    view.getByTestId('practice-board-' + control).click();
    await settled();
  };
  const drop = (column: number) => tap('column-' + column);
  return {
    view,
    step,
    complete,
    drop,
    tap,
    setGuide,
    setReadOnly,
    syncKey,
    prompt: () => prompt,
  };
}

test('crossing lines explains the defense, lets Red retry and confirms the alternative finish', async () => {
  const { view, step, complete, drop, prompt } =
    await mountChallenge('crossing-lines');
  try {
    await drop(5);
    expect(prompt()).toContain('Yellow can play column 6');
    await drop(6);
    expect(prompt()).toContain('Yellow played column 5');
    await drop(2);
    expect(prompt()).toContain('Column 6 completes four red discs');
    expect(complete()).toBe(false);
    await drop(6);
    expect(complete()).toBe(true);
    expect(step.success()).toContain('left the diagonal open');
  } finally {
    view.unmount();
  }
});

test('Connect Five explains why a fourth disc loses, then guides a block on the wider board', async () => {
  const { view, drop, prompt, complete, setGuide } =
    await mountChallenge('connect-five-gap');
  try {
    expect(view.queryByTestId('practice-board-pop')).toBeNull();
    await drop(9);
    expect(prompt()).toContain('four red discs, but you need five');
    expect(complete()).toBe(false);
    setGuide(true);
    await settled();
    expect(view.getByTestId('practice-board-column-4')).toHaveAccessibleName(
      /Suggested move.*Drop in column 4/
    );
    await drop(4);
    expect(complete()).toBe(true);
    expect(view.getByTestId('practice-board-cell-3')).toHaveAttribute(
      'data-disc',
      '1'
    );
  } finally {
    view.unmount();
  }
});

for (const column of [1, 2])
  test(`Pop Out lets Red retry and lower Yellow’s disc in column ${column}`, async () => {
    const { view, prompt, complete, tap, setGuide } =
      await mountChallenge('pop-out-defense');
    try {
      await tap('column-1');
      expect(prompt()).toContain('Yellow can pop column 4');
      setGuide(true);
      await settled();
      const first = () => view.getByTestId('practice-board-column-1');
      expect(first()).not.toHaveAccessibleName(/Suggested move/);
      await tap('pop');
      expect(first()).toHaveAccessibleName(
        /Suggested move.*Pop bottom disc from column 1/
      );
      await tap('column-6');
      expect(complete()).toBe(false);
      expect(prompt()).toContain('leaves all three yellow discs');
      await tap('column-' + column);
      expect(complete()).toBe(true);
      expect(
        view.getByTestId('practice-board-cell-' + (column - 1))
      ).toHaveAttribute('data-disc', '2');
      expect(
        view.getByTestId('practice-board-cell-' + (column + 6))
      ).toHaveAttribute('data-disc', '0');
    } finally {
      view.unmount();
    }
  });

test('an extra match decider allows hints and retries without recording any course move', async () => {
  const { view, tap, syncKey, complete, setReadOnly } =
    await mountChallenge('pop-out-defense');
  const press = async (id: string) => {
    view.getByTestId(id).click();
    await settled();
  };
  const prompt = () => view.getByTestId('series-prompt').textContent;
  try {
    setReadOnly(true);
    await settled();
    expect(view.queryByTestId('practice-series')).toBeNull();
    setReadOnly(false);
    await settled();
    await press('practice-series');
    expect(view.getByRole('dialog').textContent).toContain('Tied 1–1');
    await press('series-board-column-4');
    expect(prompt()).toContain('drop in column 8');
    await press('series-board-pop');
    await press('series-board-column-8');
    expect(prompt()).toContain('drop in column 4');
    await press('series-help');
    expect(view.getByTestId('series-board-column-6')).toHaveAccessibleName(
      /Suggested move.*Pop bottom disc from column 6/
    );
    await press('series-board-column-6');
    expect(prompt()).toContain('stopped both winning drops');
    expect(view.getByTestId('series-board-cell-5')).toHaveAttribute(
      'data-disc',
      '2'
    );
    expect(view.getByTestId('series-board-cell-13')).toHaveAttribute(
      'data-disc',
      '0'
    );
    await press('series-help');
    expect(prompt()).toContain('Stop both threats');
    expect(view.getByTestId('series-board-cell-5')).toHaveAttribute(
      'data-disc',
      '1'
    );
    await press('series-close');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(complete()).toBe(false);
    expect(syncKey()).toBe(0);
    await tap('pop');
    await tap('column-1');
    expect(complete()).toBe(true);
    expect(view.queryByTestId('practice-series')).toBeNull();
  } finally {
    view.unmount();
  }
});

test('switching defenses clears the hint, feedback and answer without changing course progress', async () => {
  const { view, syncKey, complete } = await mountChallenge('connect-five-gap');
  const press = async (id: string) => {
    view.getByTestId(id).click();
    await settled();
  };
  const prompt = () => view.getByTestId('series-prompt').textContent;
  const dialog = () => view.getByRole('dialog').textContent;
  try {
    await press('practice-series');
    await press('series-help');
    const next = view.getByTestId('series-next');
    const previous = view.getByTestId('series-previous');
    next.focus();
    await press('series-next');
    expect(next).toHaveFocus();
    expect(dialog()).toContain('Classic · 8×7');
    expect(view.queryByTestId('series-board-pop')).toBeNull();
    expect(prompt()).toContain('Red to play');
    await press('series-board-column-8');
    expect(prompt()).toContain('drop in column 7');
    await press('series-help');
    expect(view.getByTestId('series-board-column-7')).toHaveAccessibleName(
      /Suggested move.*Drop in column 7/
    );
    await press('series-board-column-7');
    expect(prompt()).toContain('broke the diagonal');
    await press('series-next');
    expect(dialog()).toContain('Pop Out · 9×7');
    expect(dialog()).toContain('Best of five · Round 5 · Red 2–2 Yellow');
    expect(prompt()).toContain('connecting five');
    await press('series-board-column-1');
    expect(prompt()).toContain('drop in column 8');
    expect(prompt()).toContain('pop column 7');
    await press('series-board-column-8');
    expect(prompt()).not.toContain('drop in column 8');
    expect(prompt()).toContain('pop column 7');
    await press('series-board-pop');
    await press('series-board-column-9');
    expect(prompt()).toContain('stopped the diagonal drop');
    await press('series-help');
    await press('series-board-pop');
    await press('series-board-column-6');
    expect(prompt()).toContain('stopped the diagonal drop');
    await press('series-previous');
    expect(prompt()).toContain('Red to play');
    next.focus();
    for (const _ of defenseBank.slice(2)) await press('series-next');
    expect(next).toBeDisabled();
    expect(previous).toHaveFocus();
    for (const _ of defenseBank.slice(1)) await press('series-previous');
    expect(previous).toBeDisabled();
    expect(next).toHaveFocus();
    await press('series-close');
    expect(complete()).toBe(false);
    expect(syncKey()).toBe(0);
  } finally {
    view.unmount();
  }
});
