import { expect, test } from 'bun:test';
import { createSignal } from 'solid-js';
import { connectFourLesson } from '../src/connect-four-lesson';
import { renderOnDevice, settled } from './render';

test('crossing lines explains the defense, lets Red retry and confirms the alternative finish', async () => {
  const step = connectFourLesson.find((s) => s.id === 'crossing-lines');
  if (!step) throw new Error('Missing crossing lines challenge');
  const [position, setPosition] = createSignal(step.initial());
  const [count, setCount] = createSignal(0);
  const [syncKey, setSyncKey] = createSignal(0);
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
    <step.Board
      position={position()}
      moveCount={count()}
      syncKey={syncKey()}
      complete={complete()}
      readOnly={false}
      showGuide={false}
      onAction={play}
      onGuide={() => {}}
      onLeave={() => {}}
    />
  ));
  try {
    await settled();
    const drop = async (column: number) => {
      view.getByTestId('practice-board-column-' + column).click();
      await settled();
    };
    await drop(5);
    expect(prompt).toContain('Yellow can play column 6');
    await drop(6);
    expect(prompt).toContain('Yellow played column 5');
    await drop(2);
    expect(prompt).toContain('Column 6 completes four red discs');
    expect(complete()).toBe(false);
    await drop(6);
    expect(complete()).toBe(true);
    expect(step.success()).toContain('left the diagonal open');
  } finally {
    view.unmount();
  }
});
